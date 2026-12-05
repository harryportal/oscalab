/** Post-trace educational CPU model. Architectural trace is real; timings, caches and scheduling are simulated. */
export type TraceFrame = {
  step: number;
  rip: string;
  instruction: string;
  registers: Record<string, string>;
};
export type CoreState = {
  id: number;
  thread: string;
  pc: number;
  retired: number;
  rob: InFlight[];
  l1: string[];
  stalls: number;
  sliceUsed: number;
  switches: number;
};
export type InFlight = {
  id: number;
  text: string;
  unit: string;
  stage: "queued" | "executing" | "completed";
  remaining: number;
  dest: string | null;
  dependencies: number[];
  address: number | null;
  addressStatus: MemoryOperand["kind"];
  addressNote: string | null;
  cache: "L1" | "L2" | "L3" | "DRAM" | null;
};
export type MemoryOperand =
  { kind: "none" } | { kind: "resolved"; address: number } | { kind: "unknown"; reason: string };
export type UnifiedFrame = {
  cycle: number;
  cores: CoreState[];
  l2: string[];
  l3: string[];
  dramRequests: number;
  events: string[];
  memoryEvents: { core: number; address: number; level: string; kind: string }[];
  retiredTotal: number;
};
export type Config = {
  cores: number;
  threads: number;
  issueWidth: number;
  robSize: number;
  quantum: number;
  maxCycles: number;
};
export const defaultConfig: Config = {
  cores: 2,
  threads: 2,
  issueWidth: 2,
  robSize: 12,
  quantum: 12,
  maxCycles: 600,
};
const regs = [
  "rax",
  "eax",
  "ax",
  "al",
  "rbx",
  "ebx",
  "rcx",
  "ecx",
  "rdx",
  "edx",
  "rdi",
  "edi",
  "rsi",
  "esi",
  "rsp",
  "rbp",
  "r8",
  "r9",
  "r10",
  "r11",
  "r12",
  "r13",
  "r14",
  "r15",
];
function canonical(r: string) {
  const map: Record<string, string> = {
    eax: "rax",
    ax: "rax",
    al: "rax",
    ebx: "rbx",
    ecx: "rcx",
    edx: "rdx",
    edi: "rdi",
    esi: "rsi",
  };
  return map[r] || r;
}
function classify(ins: string) {
  const mnemonic = ins.trim().split(/\s+/)[0].toLowerCase();
  if (/^(mul|imul|div|idiv)/.test(mnemonic)) return ["MUL", 3] as const;
  if (/^(j|call|ret)/.test(mnemonic)) return ["BR", 2] as const;
  if (/^(mov|lea|push|pop)/.test(mnemonic)) return ["LSU", 1] as const;
  return ["ALU", 1] as const;
}
function registersIn(text: string) {
  return [
    ...new Set(
      (
        text
          .toLowerCase()
          .match(
            /\b(?:r(?:1[0-5]|[0-9])|e(?:ax|bx|cx|dx|di|si)|(?:rax|rbx|rcx|rdx|rdi|rsi|rsp|rbp|eax|ebx|ecx|edx|edi|esi|ax|al))\b/g,
          ) || []
      )
        .filter((x) => regs.includes(x))
        .map(canonical),
    ),
  ];
}
/** Parses an optionally signed hex (0x..) or decimal integer; BigInt() rejects signed hex such as "-0xc". */
export function parseSignedInt(text: string): bigint | null {
  const m = /^\s*([+-]?)(?:0x([0-9a-f]+)|(\d+))\s*$/i.exec(text);
  if (!m) return null;
  const magnitude = m[2] !== undefined ? BigInt("0x" + m[2]) : BigInt(m[3]);
  return m[1] === "-" ? -magnitude : magnitude;
}
const addressRegs = new Set([
  "rax",
  "rbx",
  "rcx",
  "rdx",
  "rdi",
  "rsi",
  "rsp",
  "rbp",
  "r8",
  "r9",
  "r10",
  "r11",
  "r12",
  "r13",
  "r14",
  "r15",
]);
/** Resolves only [base + index*scale ± disp] with 64-bit GPRs whose values are in the frame; anything else is reported as unknown. */
export function resolveMemoryOperand(frame: TraceFrame): MemoryOperand {
  const instruction = typeof frame?.instruction === "string" ? frame.instruction : "";
  const m = instruction.match(/(\b[a-z]{2}:)?\[([^\]]*)\]/i);
  if (!m) return { kind: "none" };
  const unknown = (reason: string): MemoryOperand => ({ kind: "unknown", reason });
  if (m[1] && /^(fs|gs):$/i.test(m[1]))
    return unknown(`${m[1].slice(0, 2)} segment base is not in the trace`);
  const expression = m[2].toLowerCase().replace(/\s/g, "");
  if (!expression) return unknown("empty memory operand");
  if (!/^[+-]?[a-z0-9*]+(?:[+-][a-z0-9*]+)*$/.test(expression))
    return unknown(`unsupported operand [${m[2]}]`);
  const registers = frame.registers && typeof frame.registers === "object" ? frame.registers : {};
  let address = 0n;
  for (const [, sign, body] of expression.matchAll(/([+-]?)([a-z0-9*]+)/g)) {
    const factor = sign === "-" ? -1n : 1n;
    const r = body.match(/^(?:([a-z][a-z0-9]*)(?:\*([1248]))?|([1248])\*([a-z][a-z0-9]*))$/);
    if (r) {
      const name = r[1] ?? r[4];
      if (name === "rip") return unknown("RIP-relative address needs the next instruction address");
      if (!addressRegs.has(name)) return unknown(`unsupported address register ${name}`);
      const raw = registers[name];
      const value = typeof raw === "string" ? parseSignedInt(raw) : null;
      if (value === null) return unknown(`value of ${name} not available in trace`);
      address += factor * value * BigInt(r[2] ?? r[3] ?? 1);
      continue;
    }
    const value = parseSignedInt(body);
    if (value === null) return unknown(`unsupported term ${sign}${body}`);
    address += factor * value;
  }
  // x86-64 effective addresses wrap modulo 2^64.
  const wrapped = BigInt.asUintN(64, address);
  return wrapped <= BigInt(Number.MAX_SAFE_INTEGER)
    ? { kind: "resolved", address: Number(wrapped) }
    : unknown("address exceeds display precision");
}
function copyCore(c: CoreState): CoreState {
  return { ...c, rob: c.rob.map((e) => ({ ...e, dependencies: [...e.dependencies] })), l1: [...c.l1] };
}
export function simulateTrace(trace: TraceFrame[], options: Partial<Config> = {}): UnifiedFrame[] {
  const cfg = { ...defaultConfig, ...options };
  if (
    cfg.cores < 1 ||
    cfg.cores > 8 ||
    cfg.threads < 1 ||
    cfg.threads > 16 ||
    cfg.issueWidth < 1 ||
    cfg.issueWidth > 4 ||
    cfg.robSize < 2 ||
    cfg.robSize > 64 ||
    cfg.quantum < 1
  )
    throw Error("Invalid simulation configuration");
  const instructions = (Array.isArray(trace) ? trace : [])
    .filter(
      (f) =>
        f &&
        typeof f.instruction === "string" &&
        f.instruction.trim() !== "" &&
        !f.instruction.startsWith("["),
    )
    .slice(0, 500);
  if (!instructions.length)
    return [
      {
        cycle: 0,
        cores: [],
        l2: [],
        l3: [],
        dramRequests: 0,
        events: ["No executable instructions in trace."],
        memoryEvents: [],
        retiredTotal: 0,
      },
    ];
  // Replicas are independent simulated copies of one captured trace, not observed native threads.
  const threadPC = Array(cfg.threads).fill(0),
    threadRetired = Array(cfg.threads).fill(0),
    threadROB = Array.from({ length: cfg.threads }, () => [] as InFlight[]);
  const threadLastWrite = Array.from({ length: cfg.threads }, () => new Map<string, number>());
  const cores: CoreState[] = Array.from({ length: cfg.cores }, (_, id) => ({
    id,
    thread: "idle",
    pc: 0,
    retired: 0,
    rob: [],
    l1: [],
    stalls: 0,
    sliceUsed: 0,
    switches: 0,
  }));
  const l2: string[] = [],
    l3: string[] = [];
  let dramRequests = 0,
    retiredTotal = 0;
  const snapshots: UnifiedFrame[] = [];
  const save = (cycle: number, events: string[], memoryEvents: UnifiedFrame["memoryEvents"]) =>
    snapshots.push({
      cycle,
      cores: cores.map(copyCore),
      l2: [...l2],
      l3: [...l3],
      dramRequests,
      events,
      memoryEvents: [...memoryEvents],
      retiredTotal,
    });
  save(0, ["Captured instruction trace loaded. Core and cache timing are simulated."], []);
  for (let cycle = 1; cycle <= cfg.maxCycles; cycle++) {
    const events: string[] = [],
      memoryEvents: UnifiedFrame["memoryEvents"] = [];
    const eligible = threadPC
      .map((pc, t) => ({ t, pc }))
      .filter((x) => x.pc < instructions.length || threadROB[x.t].length > 0);
    for (const core of cores) {
      // A thread keeps its in-flight instructions on its assigned core until ROB drains.
      let t = Number(core.thread.slice(1));
      const assigned =
        core.thread.startsWith("T") &&
        eligible.some((e) => e.t === t) &&
        !(core.sliceUsed >= cfg.quantum && threadROB[t].length === 0);
      if (!assigned) {
        const busy = new Set(
          cores
            .filter((c) => c.id !== core.id && c.thread.startsWith("T"))
            .map((c) => Number(c.thread.slice(1))),
        );
        const candidates = eligible.filter((e) => !busy.has(e.t));
        const next = candidates.find((e) => e.t !== t) ?? candidates[0];
        t = next?.t ?? -1;
        if (core.thread !== (t < 0 ? "idle" : `T${t}`) && core.thread !== "idle") core.switches++;
        core.sliceUsed = 0;
        core.thread = t < 0 ? "idle" : `T${t}`;
      }
      if (t < 0) {
        core.rob = [];
        continue;
      }
      const rob = threadROB[t];
      core.rob = rob;
      core.pc = threadPC[t];
      core.retired = threadRetired[t];
      core.sliceUsed++;
      for (const e of rob) {
        if (e.stage === "executing") {
          e.remaining--;
          if (e.remaining <= 0) {
            e.stage = "completed";
            events.push(`Core ${core.id} completed u${e.id} (${e.unit})`);
          }
        }
      }
      let retired = 0;
      while (rob.length && rob[0].stage === "completed" && retired < cfg.issueWidth) {
        const e = rob.shift()!;
        threadRetired[t]++;
        retiredTotal++;
        retired++;
        events.push(`Core ${core.id} retired u${e.id} in order`);
      }
      const issuedUnits = new Set<string>();
      let issued = 0;
      for (const e of rob) {
        if (e.stage !== "queued" || issued >= cfg.issueWidth || issuedUnits.has(e.unit)) continue;
        if (
          e.dependencies.some((dep) => rob.some((other) => other.id === dep && other.stage !== "completed"))
        )
          continue;
        e.stage = "executing";
        issuedUnits.add(e.unit);
        issued++;
        if (e.address !== null) {
          const line = String(Math.floor(e.address / 64));
          let level: "L1" | "L2" | "L3" | "DRAM";
          if (core.l1.includes(line)) level = "L1";
          else if (l2.includes(line)) level = "L2";
          else if (l3.includes(line)) level = "L3";
          else level = "DRAM";
          e.cache = level;
          e.remaining += { L1: 1, L2: 4, L3: 12, DRAM: 35 }[level];
          if (level === "DRAM") dramRequests++;
          for (const cache of [core.l1, l2, l3]) {
            if (!cache.includes(line)) {
              cache.unshift(line);
              if (cache.length > (cache === core.l1 ? 4 : cache === l2 ? 12 : 32)) cache.pop();
            }
          }
          memoryEvents.push({ core: core.id, address: e.address, level, kind: "inferred access" });
          events.push(`Core ${core.id}: inferred ${level} access to line ${line}`);
        } else if (e.addressStatus === "unknown")
          events.push(
            `Core ${core.id}: u${e.id} memory address unknown (${e.addressNote}), not modelled in caches`,
          );
      }
      let dispatched = 0;
      while (
        core.sliceUsed <= cfg.quantum &&
        threadPC[t] < instructions.length &&
        rob.length < cfg.robSize &&
        dispatched < cfg.issueWidth
      ) {
        const f = instructions[threadPC[t]],
          id = threadPC[t];
        const [unit, latency] = classify(f.instruction);
        const names = registersIn(f.instruction);
        const dest = names[0] || null;
        const dependencies = [
          ...new Set(names.map((n) => threadLastWrite[t].get(n)).filter((n): n is number => n !== undefined)),
        ];
        const operand = resolveMemoryOperand(f);
        const entry: InFlight = {
          id,
          text: f.instruction,
          unit,
          stage: "queued",
          remaining: latency,
          dest,
          dependencies,
          address: operand.kind === "resolved" ? operand.address : null,
          addressStatus: operand.kind,
          addressNote: operand.kind === "unknown" ? operand.reason : null,
          cache: null,
        };
        rob.push(entry);
        if (dest) threadLastWrite[t].set(dest, id);
        threadPC[t]++;
        dispatched++;
      }
      if (rob.length >= cfg.robSize) core.stalls++;
      core.pc = threadPC[t];
      core.retired = threadRetired[t];
    }
    save(
      cycle,
      events.length ? events : ["Pipeline progressing / waiting for operands or memory."],
      memoryEvents,
    );
    if (retiredTotal >= instructions.length * cfg.threads) break;
  }
  return snapshots;
}
