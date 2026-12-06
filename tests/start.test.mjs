import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, copyFileSync, symlinkSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const available = existsSync(join(root, ".venv/bin/python")) && existsSync(join(root, "node_modules/.bin/vite"));

function descendants(parent) {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" })
    .trim().split("\n").map((row) => row.trim().split(/\s+/).map(Number));
  const found = [];
  function visit(pid) {
    for (const [child, ppid] of rows) if (ppid === pid) { found.push(child); visit(child); }
  }
  visit(parent);
  return found;
}

function listen() {
  return new Promise((resolveListen, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolveListen(server));
  });
}

test("Ctrl+C stops the backend, frontend and detached workload", { skip: !available, timeout: 45000 }, async () => {
  const temp = mkdtempSync(join(tmpdir(), "oslab-start-test-"));
  const backendReservation = await listen();
  const port = backendReservation.address().port;
  await new Promise((resolveClose) => backendReservation.close(resolveClose));
  const readyServer = await listen();
  const readyPort = readyServer.address().port;
  let launcher;
  try {
    copyFileSync(join(root, "start.sh"), join(temp, "start.sh"));
    for (const name of [".venv", "node_modules", "backend", "package.json", "index.html"]) {
      symlinkSync(join(root, name), join(temp, name));
    }
    launcher = spawn("bash", ["start.sh"], { cwd: temp, env: { ...process.env, OSLAB_PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    const exited = new Promise((resolveExit) => launcher.once("exit", (code, signal) => resolveExit({ code, signal })));
    await new Promise((resolveReady, reject) => {
      launcher.stdout.on("data", (chunk) => {
        output += chunk;
        if (output.includes("Press Ctrl+C")) resolveReady();
      });
      launcher.stderr.on("data", (chunk) => { output += chunk; });
      launcher.once("exit", () => reject(new Error(`Launcher exited before startup: ${output}`)));
    });
    const connected = new Promise((resolveConnect) => readyServer.once("connection", (socket) => { socket.destroy(); resolveConnect(); }));
    const source = `#include <arpa/inet.h>\n#include <sys/socket.h>\n#include <unistd.h>\nint main() { int s = socket(AF_INET, SOCK_STREAM, 0); sockaddr_in a{}; a.sin_family = AF_INET; a.sin_port = htons(${readyPort}); a.sin_addr.s_addr = htonl(INADDR_LOOPBACK); if (connect(s, (sockaddr*)&a, sizeof(a)) != 0) return 1; for (;;) pause(); }`;
    const request = fetch(`http://127.0.0.1:${port}/api/ostep`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chapter: 4, count: 1, source }),
    }).catch(() => undefined);
    await connected;
    const children = descendants(launcher.pid);
    assert.ok(children.length >= 3, `Expected backend, frontend and workload, found ${children.length}`);
    launcher.kill("SIGINT");
    const result = await exited;
    assert.equal(result.code, 130);
    assert.match(output, /Stopping OS Lab servers/);
    const surviving = children.filter((pid) => {
      try { process.kill(pid, 0); return true; } catch { return false; }
    });
    assert.deepEqual(surviving, []);
    await request;
  } finally {
    if (launcher && launcher.exitCode === null && launcher.signalCode === null) launcher.kill("SIGTERM");
    await new Promise((resolveClose) => readyServer.close(resolveClose));
    rmSync(temp, { recursive: true, force: true });
  }
});