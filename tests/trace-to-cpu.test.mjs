import { test } from "node:test";
import assert from "node:assert/strict";
import { componentActivity, traceToCpuProgram } from "../src/trace-to-cpu.ts";

const regs = (o = {}) => ({
  rax: "0x0",
  rbx: "0x0",
  rcx: "0x0",
  rdx: "0x5",
  rdi: "0x3",
  rsi: "0x7",
  rsp: "0x7ff0",
  rbp: "0x7ff0",
  rip: "0x1000",
  ...o,
});
const trace = [
  { step: 0, rip: "0x1000", instruction: "push rbp", registers: regs({ rsp: "0x7ff8" }) },
  { step: 1, rip: "0x1001", instruction: "mov dword ptr [rbp - 0xc], edx", registers: regs() },
  { step: 2, rip: "0x1004", instruction: "mov eax, dword ptr [rbp - 0xc]", registers: regs() },
  { step: 3, rip: "0x1007", instruction: "add eax, 0xa", registers: regs({ rax: "0x5" }) },
  { step: 4, rip: "0x100a", instruction: "jle 0x1000", registers: regs({ rax: "0xf" }) },
  { step: 5, rip: "0x100c", instruction: "ret", registers: regs({ rax: "0xf" }) },
  { step: 6, rip: "0x0", instruction: "[after final step]", registers: regs({ rax: "0xf" }) },
];
const byGroup = (p, g) => p.events.filter((e) => e.group === g);

test("component activity follows the current event and selected unit", () => {
  const event = traceToCpuProgram(trace).events[0];
  assert.deepEqual(componentActivity(null, "fetch"), { kind: "not-started" });
  assert.deepEqual(componentActivity(event, event.unit), {
    kind: "active", description: event.description, instruction: event.instruction,
  });
  assert.deepEqual(componentActivity(event, "alu"), { kind: "other", unit: event.unit, name: event.name });
});

test("every real instruction becomes a fetch→retire sequence tied to its trace index", () => {
  const p = traceToCpuProgram(trace);
  assert.equal(p.code.length, 6);
  for (let g = 0; g < 6; g++) {
    const events = byGroup(p, g);
    assert.equal(events[0].unit, "fetch");
    assert.equal(events.at(-1).unit, "retire");
    assert(events.every((e) => e.line === g && e.instruction === trace[g].instruction));
  }
  assert.equal(byGroup(p, 6).length, 0);
});

test("memory operands use the real computed address, including negative displacements", () => {
  const p = traceToCpuProgram(trace);
  const store = byGroup(p, 1);
  assert(store.some((e) => e.unit === "loadstore" && e.description.includes("0x7fe4")));
  assert(store.some((e) => e.unit === "l1" && /store buffer/.test(e.description)));
  assert(!store.some((e) => e.unit === "alu"), "a plain store does not use the ALU");
  assert(
    byGroup(p, 0).some((e) => e.unit === "loadstore" && e.description.includes("0x7ff0")),
    "push writes at rsp-8",
  );
  assert(!byGroup(p, 3).some((e) => e.unit === "loadstore"), "register-only add has no memory stage");
});

test("retire reports real register changes and branches report the observed outcome", () => {
  const p = traceToCpuProgram(trace);
  assert.match(byGroup(p, 3).at(-1).description, /RAX 0x5 → 0xf/);
  assert(byGroup(p, 4).some((e) => e.unit === "predict"));
  assert.match(byGroup(p, 4).find((e) => e.name.includes("Resolve")).description, /not taken.*0x100c/);
});

test("malformed traces do not throw", () => {
  assert.equal(traceToCpuProgram(null).events.length, 0);
  const p = traceToCpuProgram([
    null,
    {},
    { instruction: "mov eax, [rbx+rcx*9]" },
    { instruction: "push rbp", registers: null },
  ]);
  assert(p.events.length > 0);
  assert(p.events.some((e) => /unknown/.test(e.description)));
});
