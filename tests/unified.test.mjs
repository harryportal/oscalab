import { test } from "node:test";
import assert from "node:assert/strict";
import { simulateTrace, parseSignedInt, resolveMemoryOperand, vectorInfo, vectorTraceValues } from "../src/unified-engine.ts";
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
test("SMT replicas share one core and its bounded issue resources", () => {
  const frames = simulateTrace(trace, { cores: 1, threads: 2, hardwareThreads: 2, issueWidth: 2, robSize: 4 });
  assert(frames.some((frame) => frame.cores[0].threads.length === 2));
  assert(frames.some((frame) => new Set(frame.cores[0].rob.map((entry) => entry.thread)).size === 2));
  assert(frames.some((frame) => frame.cores[0].replicas.length === 2));
  assert(frames.every((frame) => frame.cores[0].rob.length <= 4));
  assert(frames.every((frame) => frame.events.filter((event) => /issued u\d+ to/.test(event)).length <= 2));
  assert.equal(frames.at(-1).retiredTotal, 8);
  assert.equal(frames.at(-1).cores[0].retired, 8);
  assert.equal(frames.at(-1).cores[0].thread, "idle");
  assert.throws(() => simulateTrace(trace, { hardwareThreads: 3 }));
});
test("SMT rotates replicas fairly with constrained queues and issue width", () => {
  const program = [
    { step: 0, rip: "0x100", instruction: "mov dword ptr [rdi], eax", registers: { rdi: "0x1000", rax: "0x7" } },
    { step: 1, rip: "0x104", instruction: "mov ebx, dword ptr [rdi]", registers: { rdi: "0x1000" } },
    { step: 2, rip: "0x108", instruction: "vaddps ymm2, ymm0, ymm3", registers: {} },
  ];
  for (const hardwareThreads of [1, 2]) for (const issueWidth of [1, 2, 3]) {
    const frames = simulateTrace(program, { cores: 1, threads: 4, hardwareThreads, issueWidth, quantum: 4, robSize: 4, loadQueueSize: 1, storeQueueSize: 1 });
    assert.equal(frames.at(-1).retiredTotal, 12, `SMT=${hardwareThreads}, width=${issueWidth}`);
    assert(frames.every((frame) => frame.cores[0].rob.length <= 4 && frame.cores[0].loadQueue <= 1 && frame.cores[0].storeQueue <= 1));
  }
});
test("SMT combines branch recovery, SIMD and memory queues without losing work", () => {
  const program = [
    { step: 0, rip: "0x100", instruction: "cmp eax, 0", registers: { rax: "0x0" } },
    { step: 1, rip: "0x102", instruction: "je 0x200", registers: { rax: "0x0" } },
    { step: 2, rip: "0x200", instruction: "vaddps ymm2, ymm0, ymm3", registers: {} },
    { step: 3, rip: "0x204", instruction: "mov dword ptr [rdi], eax", registers: { rdi: "0x1000" } },
    { step: 4, rip: "0x208", instruction: "mov ebx, dword ptr [rdi]", registers: { rdi: "0x1000" } },
  ];
  const frames = simulateTrace(program, { cores: 1, threads: 2, hardwareThreads: 2, issueWidth: 2 });
  assert.equal(frames.at(-1).retiredTotal, 10);
  assert.equal(frames.at(-1).cores[0].retired, 10);
  assert(frames.at(-1).cores[0].branchMispredictions > 0);
  assert(frames.at(-1).cores[0].vectorIssues >= 2);
  assert(frames.every((frame) => frame.cores[0].loadQueue <= 4 && frame.cores[0].storeQueue <= 4));
});
test("bounded ROB and deterministic replay", () => {
  const a = simulateTrace(trace, { robSize: 2, threads: 1 });
  const b = simulateTrace(trace, { robSize: 2, threads: 1 });
  assert.deepEqual(a, b);
  assert(a.every((s) => s.cores.every((c) => c.rob.length <= 2)));
});
test("SIMD operations use vector resources and track overlapping register aliases", () => {
  const program = [
    { step: 0, rip: "0x100", instruction: "vmovdqa ymm0, ymm1", registers: {} },
    { step: 1, rip: "0x104", instruction: "vaddps xmm2, xmm0, xmm3", registers: {} },
    { step: 2, rip: "0x108", instruction: "vaddps ymm4, ymm5, ymm6", registers: {} },
  ];
  const frames = simulateTrace(program, { cores: 1, threads: 1, issueWidth: 4 });
  const entries = frames.flatMap((frame) => frame.cores[0].rob);
  assert(entries.some((entry) => entry.id === 0 && entry.unit === "SIMD" && entry.dest === "zmm0"));
  assert(entries.some((entry) => entry.id === 1 && entry.unit === "SIMD" && entry.dependencies.includes(0)));
  assert(entries.some((entry) => entry.id === 2 && entry.unit === "SIMD" && !entry.dependencies.includes(0)));
  assert(entries.some((entry) => entry.id === 2 && entry.vector?.width === 256 && entry.vector?.lanes === 8));
  assert.equal(frames.at(-1).retiredTotal, 3);
});
test("SIMD metadata distinguishes packed and scalar lanes without inventing values", () => {
  assert.deepEqual(vectorInfo("vaddps ymm0, ymm1, ymm2"), { width: 256, laneBits: 32, lanes: 8, operation: "vaddps" });
  assert.deepEqual(vectorInfo("vaddsd xmm0, xmm1, xmm2"), { width: 128, laneBits: 64, lanes: 1, operation: "vaddsd" });
  assert.deepEqual(vectorInfo("vpaddd zmm0, zmm1, zmm2"), { width: 512, laneBits: 32, lanes: 16, operation: "vpaddd" });
  assert.equal(vectorInfo("add eax, 1"), null);
});
test("SIMD values come from captured before and after register snapshots", () => {
  const frame = { step: 0, rip: "0x100", instruction: "addss xmm0, xmm0", registers: {}, vectors: { ymm0: "0x40000000" } };
  const next = { step: 1, rip: "0x104", instruction: "ret", registers: {}, vectors: { ymm0: "0x40800000" } };
  const values = vectorTraceValues(frame, next, vectorInfo(frame.instruction));
  assert.equal(values.register, "xmm0");
  assert.deepEqual(values.beforeLanes, ["2"]);
  assert.deepEqual(values.afterLanes, ["4"]);
  const frames = simulateTrace([frame, next], { cores: 1, threads: 1 });
  assert(frames.some((snapshot) => snapshot.cores[0].rob.some((entry) => entry.vectorValues?.afterLanes[0] === "4")));
  assert(frames.some((snapshot) => snapshot.events.some((event) => /emulated xmm0.*lanes 2 → 4/.test(event))));
  assert(frames.some((snapshot) => snapshot.events.some((event) => /issued u0 to SIMD.*emulated values available/.test(event))));
  assert.equal(vectorTraceValues({ ...frame, vectors: undefined }, next, vectorInfo(frame.instruction)), null);
  assert.equal(vectorTraceValues(frame, next, vectorInfo("vaddps zmm0, zmm1, zmm2")), null);
});
test("SIMD comparisons provide flag dependencies to conditional branches", () => {
  const frames = simulateTrace([
    { step: 0, rip: "0x100", instruction: "ucomiss xmm0, xmm1", registers: {} },
    { step: 1, rip: "0x104", instruction: "ja 0x200", registers: {} },
    { step: 2, rip: "0x200", instruction: "ret", registers: {} },
  ], { cores: 1, threads: 1, issueWidth: 3 });
  assert(frames.some((frame) => frame.cores[0].rob.some((entry) => entry.id === 0 && entry.dest === null)));
  assert(frames.some((frame) => frame.cores[0].rob.some((entry) => entry.id === 1 && entry.dependencies.includes(0))));
  assert.equal(frames.at(-1).retiredTotal, 3);
});
test("conditional branch misprediction replays younger trace instructions", () => {
  const program = [
    { step: 0, rip: "0x100", instruction: "cmp eax, 0", registers: { rax: "0x0" } },
    { step: 1, rip: "0x102", instruction: "je 0x200", registers: { rax: "0x0" } },
    { step: 2, rip: "0x200", instruction: "add eax, 1", registers: { rax: "0x0" } },
    { step: 3, rip: "0x203", instruction: "ret", registers: { rax: "0x1" } },
  ];
  const frames = simulateTrace(program, { cores: 1, threads: 1, issueWidth: 4 });
  assert.equal(frames.at(-1).retiredTotal, 4);
  assert.equal(frames.at(-1).cores[0].branchMispredictions, 1);
  assert(frames.some((frame) => frame.cores[0].rob.some((entry) => entry.id === 1 && entry.dependencies.includes(0))));
  assert(frames.some((frame) => frame.events.some((event) => /mispredicted.*replay/.test(event))));
  assert(frames.some((frame) => frame.events.some((event) => /branch recovery/.test(event))));
  const disabled = simulateTrace(program, { cores: 1, threads: 1, branchPrediction: false });
  assert.equal(disabled.at(-1).cores[0].branchPredictions, 0);
  assert(disabled.some((frame) => frame.events.some((event) => /waits for an unresolved branch/.test(event))));
  assert(disabled.every((frame) => {
    const branch = frame.cores[0].rob.find((entry) => entry.conditional && entry.stage !== "completed");
    return !branch || !frame.cores[0].rob.some((entry) => entry.id > branch.id);
  }));
});

test("branches with unresolved targets do not invent outcomes", () => {
  const frames = simulateTrace([
    { step: 0, rip: "0x100", instruction: "je unknown", registers: {} },
    { step: 1, rip: "0x200", instruction: "ret", registers: {} },
  ], { cores: 1, threads: 1 });
  assert.equal(frames.at(-1).cores[0].branchPredictions, 0);
  assert.equal(frames.at(-1).cores[0].branchUnknown, 1);
  assert(frames.some((frame) => frame.events.some((event) => /waits for an unresolved branch/.test(event))));
});
test("load/store queues are bounded and matching loads can forward", () => {
  const program = [
    { step: 0, rip: "0x100", instruction: "mov dword ptr [rdi], eax", registers: { rdi: "0x1000", rax: "0x7" } },
    { step: 1, rip: "0x104", instruction: "mov ebx, dword ptr [rdi]", registers: { rdi: "0x1000", rbx: "0x0" } },
    { step: 2, rip: "0x108", instruction: "mov ecx, dword ptr [rsi]", registers: { rsi: "0x2000", rcx: "0x0" } },
  ];
  const frames = simulateTrace(program, { cores: 1, threads: 1, issueWidth: 4, loadQueueSize: 1, storeQueueSize: 1 });
  assert.equal(frames.at(-1).retiredTotal, 3);
  assert(frames.every((frame) => frame.cores[0].loadQueue <= 1 && frame.cores[0].storeQueue <= 1));
  assert(frames.some((frame) => frame.events.some((event) => /load queue full/.test(event))));
  assert(frames.some((frame) => frame.memoryEvents.some((event) => event.level === "Store buffer" && event.address === 0x1000)));
});

test("loads wait behind older stores with unknown addresses", () => {
  const frames = simulateTrace([
    { step: 0, rip: "0x100", instruction: "mov ecx, dword ptr [rdx]", registers: { rdx: "0x3000" } },
    { step: 1, rip: "0x104", instruction: "mov dword ptr [rdi], eax", registers: { rax: "0x1" } },
    { step: 2, rip: "0x108", instruction: "mov ebx, dword ptr [rsi]", registers: { rsi: "0x2000" } },
  ], { cores: 1, threads: 1, issueWidth: 2 });
  assert(frames.some((frame) => frame.events.some((event) => /load waits for an older store/.test(event))));
  assert.equal(frames.at(-1).retiredTotal, 3);
});
test("partial-overlap loads wait rather than claiming store forwarding", () => {
  const frames = simulateTrace([
    { step: 0, rip: "0x100", instruction: "mov ecx, dword ptr [rdx]", registers: { rdx: "0x3000" } },
    { step: 1, rip: "0x104", instruction: "mov dword ptr [rdi], eax", registers: { rdi: "0x1000", rax: "0x1" } },
    { step: 2, rip: "0x108", instruction: "mov bx, word ptr [rdi]", registers: { rdi: "0x1000" } },
  ], { cores: 1, threads: 1, issueWidth: 3 });
  assert(frames.some((frame) => frame.events.some((event) => /load waits for an older store/.test(event))));
  assert(!frames.some((frame) => frame.memoryEvents.some((event) => event.level === "Store buffer")));
  assert.equal(frames.at(-1).retiredTotal, 3);
});
test("stack instructions occupy memory queues using traced stack addresses", () => {
  const frames = simulateTrace([
    { step: 0, rip: "0x100", instruction: "push rbp", registers: { rsp: "0x1008", rbp: "0x0" } },
    { step: 1, rip: "0x101", instruction: "pop rax", registers: { rsp: "0x1000" } },
  ], { cores: 1, threads: 1, issueWidth: 2 });
  assert(frames.some((frame) => frame.cores[0].rob.some((entry) => entry.id === 0 && entry.memoryKind === "store" && entry.address === 0x1000 && entry.memorySize === 8)));
  assert(frames.some((frame) => frame.cores[0].rob.some((entry) => entry.id === 1 && entry.memoryKind === "load" && entry.address === 0x1000 && entry.dependencies.includes(0))));
  assert.equal(frames.at(-1).retiredTotal, 2);
});
test("vector stores use the store queue and address-only LEA does not access memory", () => {
  const frames = simulateTrace([
    { step: 0, rip: "0x100", instruction: "lea rax, [rdi + 16]", registers: { rdi: "0x1000" } },
    { step: 1, rip: "0x104", instruction: "vmovups ymmword ptr [rdi], ymm0", registers: { rdi: "0x1000" } },
    { step: 2, rip: "0x108", instruction: "vmovups ymm1, ymmword ptr [rdi]", registers: { rdi: "0x1000" } },
  ], { cores: 1, threads: 1, issueWidth: 3 });
  assert(frames.some((frame) => frame.cores[0].rob.some((entry) => entry.id === 0 && entry.memoryKind === null && entry.addressStatus === "none")));
  assert(frames.some((frame) => frame.cores[0].rob.some((entry) => entry.id === 1 && entry.memoryKind === "store" && entry.memorySize === 32)));
  assert(frames.some((frame) => frame.memoryEvents.some((event) => event.level === "Store buffer" && event.address === 0x1000)));
  assert.equal(frames.at(-1).retiredTotal, 3);
});
test("empty trace gives an explanatory state", () => {
  const s = simulateTrace([]);
  assert.match(s[0].events[0], /No executable/);
});
test("cycle-limited simulations report unfinished instructions", () => {
  const frames = simulateTrace(trace, { cores: 1, threads: 1, maxCycles: 1 });
  assert(frames.at(-1).retiredTotal < 4);
  assert(frames.at(-1).events.some((event) => /cycle limit.*remaining/.test(event)));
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
