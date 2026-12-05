/** Deterministic educational out-of-order CPU. Not a physical CPU or x86 decoder. */
export type Op = "MOV" | "ADD" | "MUL" | "LOAD";
export type Instruction = { op: Op; dst: string; src1: string; src2?: string; offset?: number };
export type Entry = {
  id: number;
  op: Op;
  text: string;
  dst: string;
  physical: number;
  oldPhysical: number | null;
  deps: number[];
  srcValues: number[];
  stage: "waiting" | "executing" | "done" | "retired";
  remaining: number;
  result: number | null;
  issuedAt: number | null;
  completedAt: number | null;
  retiredAt: number | null;
};
export type Snapshot = {
  cycle: number;
  pc: number;
  entries: Entry[];
  rat: Record<string, number>;
  physical: Record<number, number>;
  ready: number[];
  architectural: Record<string, number>;
  events: string[];
  retired: number;
  memory: Record<number, number>;
};
export const DEFAULT_PROGRAM = `MOV r1, 4
MOV r2, 7
MUL r3, r1, r2
ADD r4, r2, 10
ADD r5, r3, r4
LOAD r6, 100
ADD r7, r6, r5`;
export const latency: Record<Op, number> = { MOV: 1, ADD: 1, MUL: 3, LOAD: 4 };
export const units: Record<Op, string> = { MOV: "ALU", ADD: "ALU", MUL: "MUL", LOAD: "LSU" };
export function parseProgram(source: string): Instruction[] {
  const instructions: Instruction[] = [];
  for (const [i, line] of source.split("\n").entries()) {
    const stripped = line
      .replace(/#.*/, "")
      .replace(/\/\/.*/, "")
      .trim();
    if (!stripped) continue;
    const m = /^(MOV|ADD|MUL|LOAD)\s+(r[0-7])\s*,\s*(r[0-7]|-?\d+)(?:\s*,\s*(r[0-7]|-?\d+))?$/i.exec(
      stripped,
    );
    if (!m) throw Error(`Line ${i + 1}: expected MOV/ADD/MUL/LOAD with r0–r7 operands.`);
    const op = m[1].toUpperCase() as Op;
    if ((op === "ADD" || op === "MUL") !== Boolean(m[4]))
      throw Error(`Line ${i + 1}: ${op} expects ${op === "ADD" || op === "MUL" ? 3 : 2} operands.`);
    if (op === "LOAD" && !/^\d+$/.test(m[3]))
      throw Error(`Line ${i + 1}: LOAD expects a numeric memory address.`);
    instructions.push({ op, dst: m[2].toLowerCase(), src1: m[3].toLowerCase(), src2: m[4]?.toLowerCase() });
  }
  if (!instructions.length || instructions.length > 40) throw Error("Enter 1–40 instructions.");
  return instructions;
}
export function simulate(
  source: string,
  options: { width: number; robSize: number; maxCycles?: number },
): Snapshot[] {
  const program = parseProgram(source),
    width = Math.max(1, Math.min(4, options.width)),
    robSize = Math.max(4, Math.min(32, options.robSize));
  const rat: Record<string, number> = {},
    physical: Record<number, number> = {},
    architectural: Record<string, number> = {};
  for (let i = 0; i < 8; i++) {
    rat[`r${i}`] = i;
    physical[i] = 0;
    architectural[`r${i}`] = 0;
  }
  const memory: Record<number, number> = { 100: 42, 104: 13, 108: 99 };
  let nextPhys = 8,
    pc = 0,
    retired = 0;
  const entries: Entry[] = [],
    snapshots: Snapshot[] = [];
  const snapshot = (cycle: number, events: string[]) =>
    snapshots.push({
      cycle,
      pc,
      entries: entries.map((e) => ({ ...e, deps: [...e.deps], srcValues: [...e.srcValues] })),
      rat: { ...rat },
      physical: { ...physical },
      ready: entries
        .filter((e) => e.stage === "waiting" && e.deps.every((d) => d in physical))
        .map((e) => e.id),
      architectural: { ...architectural },
      events: [...events],
      retired,
      memory: { ...memory },
    });
  snapshot(0, ["CPU reset. Architectural registers r0–r7 = 0."]);
  for (let cycle = 1; cycle <= (options.maxCycles ?? 200); cycle++) {
    const events: string[] = [];
    // Complete executing operations before issuing dependent operations in this cycle.
    for (const e of entries.filter((e) => e.stage === "executing")) {
      e.remaining--;
      if (e.remaining === 0) {
        e.stage = "done";
        e.completedAt = cycle;
        physical[e.physical] = e.result!;
        events.push(`u${e.id} completed: ${e.dst} (p${e.physical}) = ${e.result}`);
      }
    }
    // Commit in program order, at most width per cycle.
    let committed = 0;
    for (const e of entries) {
      if (e.stage === "retired") continue;
      if (committed >= width || e.stage !== "done" || e.id !== retired) break;
      e.stage = "retired";
      e.retiredAt = cycle;
      architectural[e.dst] = physical[e.physical];
      retired++;
      committed++;
      events.push(`u${e.id} retired in order: ${e.dst} = ${architectural[e.dst]}`);
    }
    // Issue ready operations out of order, with one operation per execution unit per cycle.
    const used = new Set<string>();
    let issued = 0;
    for (const e of entries) {
      if (
        e.stage !== "waiting" ||
        issued >= width ||
        used.has(units[e.op]) ||
        !e.deps.every((d) => d in physical)
      )
        continue;
      const values = e.deps.map((d) => physical[d]);
      e.srcValues = values;
      const sources = e.text.split("|").slice(1);
      const resolve = (src: string | undefined) =>
        src === undefined || src === ""
          ? 0
          : /^r[0-7]$/.test(src)
            ? values[sources.slice(0, sources.indexOf(src) + 1).filter((x) => /^r[0-7]$/.test(x)).length - 1]
            : Number(src);
      // Source physical registers are frozen at rename time (not current RAT).
      const a = resolve(sources[0]),
        b = resolve(sources[1]);
      e.result = e.op === "MOV" ? a : e.op === "ADD" ? a + b : e.op === "MUL" ? a * b : (memory[a] ?? 0);
      e.stage = "executing";
      e.issuedAt = cycle;
      e.remaining = latency[e.op];
      used.add(units[e.op]);
      issued++;
      events.push(`u${e.id} issued to ${units[e.op]} (${latency[e.op]} cycle latency)`);
    }
    // Dispatch/rename up to width instructions, subject to ROB capacity.
    let dispatched = 0;
    while (
      pc < program.length &&
      dispatched < width &&
      entries.filter((e) => e.stage !== "retired").length < robSize
    ) {
      const ins = program[pc],
        deps: number[] = [];
      for (const src of [ins.src1, ins.src2]) if (src && /^r[0-7]$/.test(src)) deps.push(rat[src]);
      const oldPhysical = rat[ins.dst],
        physicalId = nextPhys++;
      const e: Entry = {
        id: pc,
        op: ins.op,
        text: `${ins.op} ${ins.dst}, ${ins.src1}${ins.src2 ? ", " + ins.src2 : ""}|${ins.src1}|${ins.src2 ?? ""}`,
        dst: ins.dst,
        physical: physicalId,
        oldPhysical,
        deps,
        srcValues: [],
        stage: "waiting",
        remaining: 0,
        result: null,
        issuedAt: null,
        completedAt: null,
        retiredAt: null,
      };
      entries.push(e);
      rat[ins.dst] = physicalId;
      events.push(
        `u${pc} renamed ${ins.dst} → p${physicalId}; sources ${deps.map((d) => "p" + d).join(", ") || "immediate"}`,
      );
      pc++;
      dispatched++;
    }
    snapshot(cycle, events.length ? events : ["Waiting for execution latency or dependencies."]);
    if (retired === program.length) break;
  }
  return snapshots;
}
