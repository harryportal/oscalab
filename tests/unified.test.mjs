import { test } from "node:test";
import assert from "node:assert/strict";
import { simulateTrace, parseSignedInt, resolveMemoryOperand } from "../src/unified-engine.ts";
const trace = [
  { step: 0, rip: "0x100", instruction: "mov eax, 1", registers: { rax: "0x0" } },
  { step: 1, rip: "0x103", instruction: "add eax, 2", registers: { rax: "0x1" } },
  { step: 2, rip: "0x106", instruction: "imul eax, 3", registers: { rax: "0x3" } },
  { step: 3, rip: "0x109", instruction: "ret", registers: { rax: "0x9" } },
  { step: 4, rip: "0x300", instruction: "[after final step]", registers: { rax: "0x9" } },
];
test("single-core execution retires all traced instructions", () => {
  const s = simulateTrace(trace, { cores: 1, threads: 1 });
  assert.equal(s.at(-1).retiredTotal, 4);
  assert.equal(s.at(-1).cores[0].retired, 4);
});
test("multicore replicas progress in same simulation cycle", () => {
  const s = simulateTrace(trace, { cores: 2, threads: 2 });
  assert.equal(s.at(-1).retiredTotal, 8);
  assert.equal(s.at(-1).cores[0].retired, 4);
  assert.equal(s.at(-1).cores[1].retired, 4);
});
test("bounded ROB and deterministic replay", () => {
  const a = simulateTrace(trace, { robSize: 2, threads: 1 });
  const b = simulateTrace(trace, { robSize: 2, threads: 1 });
  assert.deepEqual(a, b);
  assert(a.every((s) => s.cores.every((c) => c.rob.length <= 2)));
});
test("empty trace gives an explanatory state", () => {
  const s = simulateTrace([]);
  assert.match(s[0].events[0], /No executable/);
});
test("cache access inferred from bracketed operand", () => {
  const t = [
    { step: 0, rip: "0x1", instruction: "mov eax, dword ptr [rdi]", registers: { rdi: "0x1000" } },
    { step: 1, rip: "0x2", instruction: "ret", registers: { rdi: "0x1000" } },
  ];
  const s = simulateTrace(t, { cores: 1, threads: 1 });
  assert(s.some((f) => f.memoryEvents.some((e) => e.level === "DRAM")));
});
test("parseSignedInt handles signed hex and decimal", () => {
  for (const [input, expected] of [
    ["0xc", 12n],
    ["-0xc", -12n],
    ["+0xc", 12n],
    ["0x10", 16n],
    ["-12", -12n],
    ["12", 12n],
    ["0XFF", 255n],
    ["0xffffffffffffffff", 18446744073709551615n],
  ])
    assert.equal(parseSignedInt(input), expected, input);
  for (const bad of ["", "-", "0x", "--0xc", "0xg", "1.5", "1e3", "rbp", " - 0xc"])
    assert.equal(parseSignedInt(bad), null, bad);
});
const at = (instruction, registers) => resolveMemoryOperand({ step: 0, rip: "0x1", instruction, registers });
test("memory operands: negative, positive, register-relative and scaled", () => {
  assert.deepEqual(at("mov dword ptr [rbp - 0xc], eax", { rbp: "0x7ffc1000" }), {
    kind: "resolved",
    address: 0x7ffc1000 - 12,
  });
  assert.deepEqual(at("mov eax, dword ptr [rbp + 0x10]", { rbp: "0x1000" }), {
    kind: "resolved",
    address: 0x1010,
  });
  assert.deepEqual(at("mov eax, dword ptr [rdi]", { rdi: "0x2000" }), { kind: "resolved", address: 0x2000 });
  assert.deepEqual(at("mov eax, dword ptr [rdi + rsi*4 - 8]", { rdi: "0x2000", rsi: "0x3" }), {
    kind: "resolved",
    address: 0x2000 + 12 - 8,
  });
  assert.deepEqual(at("mov eax, dword ptr [4*rsi + rdi]", { rdi: "0x2000", rsi: "0x3" }), {
    kind: "resolved",
    address: 0x200c,
  });
  assert.deepEqual(at("mov eax, dword ptr [0x601040]", {}), { kind: "resolved", address: 0x601040 });
  assert.deepEqual(at("mov eax, 1", {}), { kind: "none" });
});
test("memory operands that cannot be resolved are reported as unknown, never as zero", () => {
  for (const [ins, regs] of [
    ["mov eax, dword ptr [rip + 0x2f5e]", { rip: "0x1000" }],
    ["mov rax, qword ptr fs:[0x28]", {}],
    ["mov eax, dword ptr [rbp - 0xc]", {}],
    ["mov eax, dword ptr [rbp - 0xc]", { rbp: "garbage" }],
    ["mov eax, dword ptr [rdi + rsi*3]", { rdi: "0x1", rsi: "0x1" }],
    ["mov eax, dword ptr [eax]", { rax: "0x10" }],
    ["mov eax, dword ptr [rbp -- 0xc]", { rbp: "0x10" }],
    ["mov eax, dword ptr []", {}],
    ["mov eax, dword ptr [xmm0]", {}],
  ]) {
    const r = at(ins, regs);
    assert.equal(r.kind, "unknown", ins);
    assert.equal(typeof r.reason, "string");
  }
});
test("effective addresses wrap modulo 2^64", () => {
  assert.deepEqual(at("mov eax, [rax - 0x10]", { rax: "0x8" }).kind, "unknown");
  assert.deepEqual(at("mov eax, [rax + 0x10]", { rax: "0xfffffffffffffff8" }), {
    kind: "resolved",
    address: 8,
  });
});
test("regression: clang -O0 prologue with [rbp-0xc] simulates without throwing", () => {
  const regs = (o = {}) => ({
    rax: "0x0",
    rbx: "0x0",
    rcx: "0x0",
    rdx: "0x5",
    rdi: "0x3",
    rsi: "0x7",
    rsp: "0x7ffff000",
    rbp: "0x7ffff000",
    rip: "0x1000",
    eflags: "0x202",
    ...o,
  });
  const t = [
    { step: 0, rip: "0x1000", instruction: "push rbp", registers: regs({ rsp: "0x7ffff008" }) },
    { step: 1, rip: "0x1001", instruction: "mov rbp, rsp", registers: regs() },
    { step: 2, rip: "0x1004", instruction: "mov dword ptr [rbp - 4], edi", registers: regs() },
    { step: 3, rip: "0x1007", instruction: "mov dword ptr [rbp - 8], esi", registers: regs() },
    { step: 4, rip: "0x100a", instruction: "mov dword ptr [rbp - 0xc], edx", registers: regs() },
    { step: 5, rip: "0x100d", instruction: "mov eax, dword ptr [rbp - 0xc]", registers: regs() },
    { step: 6, rip: "0x1010", instruction: "pop rbp", registers: regs() },
    { step: 7, rip: "0x1011", instruction: "ret", registers: regs() },
    { step: 8, rip: "0x0", instruction: "[after final step]", registers: regs() },
  ];
  const s = simulateTrace(t, { cores: 1, threads: 1 });
  assert.equal(s.at(-1).retiredTotal, 8);
  const addresses = new Set(s.flatMap((f) => f.memoryEvents.map((e) => e.address)));
  assert(addresses.has(0x7ffff000 - 0xc), "expected access at rbp-0xc");
  assert(s.flatMap((f) => f.memoryEvents).every((e) => e.address > 0));
});
test("malformed trace data does not crash the simulator", () => {
  const bad = [
    null,
    undefined,
    {},
    { step: 1 },
    { instruction: 42 },
    { instruction: "mov eax, [rbp-0xc]" },
    { instruction: "mov eax, [rbp-0xc]", registers: null },
    { instruction: "mov eax, [rbp-0xc]", registers: { rbp: "-0xzz" } },
    { instruction: "mov eax, [rbx+rcx*9]", registers: { rbx: "0x1", rcx: "0x1" } },
    { instruction: "add eax, 1", registers: {} },
  ];
  const s = simulateTrace(bad, { cores: 1, threads: 1 });
  assert.equal(s.at(-1).retiredTotal, 5);
  assert(s.some((f) => f.events.some((e) => /address unknown/.test(e))));
  assert(s.every((f) => f.memoryEvents.length === 0));
  assert.match(simulateTrace(null)[0].events[0], /No executable/);
});
test("a lone thread longer than one quantum gets a fresh slice and finishes", () => {
  const t = Array.from({ length: 30 }, (_, i) => ({
    step: i,
    rip: `0x${i}`,
    instruction: "add ecx, 1",
    registers: { rcx: "0x0" },
  }));
  const s = simulateTrace(t, { cores: 1, threads: 1, quantum: 4 });
  assert.equal(s.at(-1).retiredTotal, 30);
  assert(s.length < 600);
});
test("round-robin timeslicing eventually runs more threads than cores", () => {
  const s = simulateTrace(trace, { cores: 1, threads: 3, quantum: 2 });
  assert.equal(s.at(-1).retiredTotal, 12);
  assert(s.some((f) => f.cores[0].switches > 0));
});
