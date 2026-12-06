/** Post-trace educational CPU model. Architectural trace is real; timings, caches and scheduling are simulated. */
export type TraceFrame = {
  step: number;
  rip: string;
  instruction: string;
  registers: Record<string, string>;
  vectors?: Record<string, string>;
};
export type CoreState = {
  id: number;
  thread: string;
  threads: string[];
  replicas: { id: number; pc: number; retired: number }[];
  pc: number;
  retired: number;
  rob: InFlight[];
  l1: string[];
  stalls: number;
  sliceUsed: number;
  switches: number;
  branchPredictions: number;
  branchMispredictions: number;
  branchUnknown: number;
  branchRecovery: number;
  vectorIssues: number;
  loadQueue: number;
  storeQueue: number;
};
export type InFlight = {
  id: number;
  thread: number;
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
  branch: { pc: string; predictedTaken: boolean; actualTaken: boolean | null } | null;
  conditional: boolean;
  memoryKind: "load" | "store" | "rmw" | null;
  memorySize: number | null;
  forwarded: boolean;
  vector: VectorInfo | null;
  vectorValues: VectorValues | null;
  writesFlags: boolean;
  writesStack: boolean;
};
export type VectorInfo = { width: number; laneBits: number | null; lanes: number | null; operation: string };
export type VectorValues = { register: string; before: string; after: string; beforeLanes: string[]; afterLanes: string[] };
export type MemoryOperand =
  { kind: "none" } | { kind: "resolved"; address: number } | { kind: "unknown"; reason: string };
export type UnifiedFrame = {
  cycle: number;
  cores: CoreState[];
  l2: string[];
  l3: string[];
  dramRequests: number;
  events: string[];
  memoryEvents: { core: number; thread: number; address: number; level: string; kind: string }[];
  retiredTotal: number;
};
export type Config = {
  cores: number;
  threads: number;
  issueWidth: number;
  robSize: number;
  quantum: number;
  maxCycles: number;
  branchPrediction: boolean;
  loadQueueSize: number;
  storeQueueSize: number;
  hardwareThreads: number;
};
export const defaultConfig: Config = {
  cores: 2,
  threads: 2,
  issueWidth: 2,
  robSize: 12,
  quantum: 12,
  maxCycles: 600,
  branchPrediction: true,
  loadQueueSize: 4,
  storeQueueSize: 4,
  hardwareThreads: 1,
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
  const vector = r.match(/^[xyz]mm(\d+)$/);
  if (vector) return `zmm${vector[1]}`;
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
export function vectorInfo(ins: string): VectorInfo | null {
  const text = ins.trim().toLowerCase();
  const registers = [...text.matchAll(/\b([xyz])mm\d+\b/g)];
  if (!registers.length) return null;
  const width = Math.max(...registers.map((register) => ({ x: 128, y: 256, z: 512 })[register[1] as "x" | "y" | "z"]));
  const mnemonic = text.split(/\s+/)[0];
  const scalar = /(?:ss|sd)$/.test(mnemonic);
  const floatSuffix = mnemonic.match(/(ps|pd|ss|sd)$/)?.[1];
  const integerSuffix = mnemonic.match(/^v?p(?:add|sub|mul|min|max|avg)\w*([bwdq])$/)?.[1];
  const laneBits = floatSuffix ? (floatSuffix === "ps" || floatSuffix === "ss" ? 32 : 64)
    : integerSuffix ? ({ b: 8, w: 16, d: 32, q: 64 })[integerSuffix as "b" | "w" | "d" | "q"] : null;
  return { width, laneBits, lanes: laneBits ? scalar ? 1 : width / laneBits : null, operation: mnemonic };
}
export function vectorTraceValues(frame: TraceFrame, next: TraceFrame | undefined, info: VectorInfo | null): VectorValues | null {
  if (!info || info.width > 256 || !next) return null;
  const destination = frame.instruction.trim().toLowerCase().match(/^\S+\s+([xy]mm(\d+))\b/);
  if (!destination || destinationRegister(frame.instruction) === null) return null;
  const name = `ymm${destination[2]}`;
  const before = frame.vectors?.[name], after = next.vectors?.[name];
  if (!before || !after || !/^0x[0-9a-f]{1,64}$/i.test(before) || !/^0x[0-9a-f]{1,64}$/i.test(after)) return null;
  const width = destination[1].startsWith("xmm") ? 128 : 256;
  const mask = (1n << BigInt(width)) - 1n;
  const format = (value: string) => `0x${(BigInt(value) & mask).toString(16).padStart(width / 4, "0")}`;
  const lanes = (value: string): string[] => {
    if (!info.lanes || !info.laneBits) return [];
    const data = BigInt(value);
    const floating = /(?:ps|pd|ss|sd)$/.test(info.operation);
    return Array.from({ length: info.lanes }, (_, index) => {
      const bits = BigInt.asUintN(info.laneBits!, data >> BigInt(index * info.laneBits!));
      if (!floating) return BigInt.asIntN(info.laneBits!, bits).toString();
      const buffer = new DataView(new ArrayBuffer(info.laneBits! / 8));
      if (info.laneBits === 32) { buffer.setUint32(0, Number(bits), true); return String(buffer.getFloat32(0, true)); }
      buffer.setBigUint64(0, bits, true);
      return String(buffer.getFloat64(0, true));
    });
  };
  return { register: destination[1], before: format(before), after: format(after), beforeLanes: lanes(before), afterLanes: lanes(after) };
}
function classify(ins: string) {
  const mnemonic = ins.trim().split(/\s+/)[0].toLowerCase();
  if (vectorInfo(ins)) return ["SIMD", /^(v?mov|v?pxor|v?xor)/.test(mnemonic) ? 1 : /div|sqrt/.test(mnemonic) ? 8 : /fmadd|fmsub/.test(mnemonic) ? 4 : 3] as const;
  if (/^(mul|imul|div|idiv)/.test(mnemonic)) return ["MUL", 3] as const;
  if (/^(j|call|ret)/.test(mnemonic)) return ["BR", 2] as const;
  if (/^(mov|lea|push|pop)/.test(mnemonic)) return ["LSU", 1] as const;
  return ["ALU", 1] as const;
}
function conditionalBranchOutcome(frame: TraceFrame, next: TraceFrame | undefined): boolean | null {
  const text = frame.instruction.trim();
  if (!/^(?:j(?!mp\b)\w+|loop\w*)\s/i.test(text)) return null;
  const target = text.match(/^\S+\s+(0x[0-9a-f]+|\d+)\b/i)?.[1];
  if (!target || !next || !/^0x[0-9a-f]+$/i.test(next.rip ?? "")) return null;
  try { return BigInt(target) === BigInt(next.rip); } catch { return null; }
}
function memoryOperation(instruction: string): { kind: "load" | "store" | "rmw"; size: number | null } | null {
  const text = instruction.trim().toLowerCase();
  const mnemonic = text.split(/\s+/)[0];
  if (/^(push|pop|call|ret)$/.test(mnemonic) && !text.includes("[")) {
    const narrow = /\b(?:ax|bx|cx|dx|si|di|bp|sp|r(?:[89]|1[0-5])w)\b/.test(text);
    return { kind: mnemonic === "push" || mnemonic === "call" ? "store" : "load", size: narrow ? 2 : 8 };
  }
  if (!text.includes("[") || /^(lea|nop)/.test(mnemonic)) return null;
  const destination = text.replace(/^\S+\s*/, "").split(",")[0];
  const memoryDestination = destination.includes("[");
  const kind = /^(push|call)$/.test(mnemonic) || !memoryDestination || /^(cmp|test|bt)/.test(mnemonic)
    ? "load" : /^(v?mov|stos|set|pop|fst)/.test(mnemonic) ? "store" : "rmw";
  const sizeName = text.match(/\b(byte|word|dword|qword|xmmword|ymmword|zmmword)\s+ptr\b/)?.[1];
  const sizes: Record<string, number> = { byte: 1, word: 2, dword: 4, qword: 8, xmmword: 16, ymmword: 32, zmmword: 64 };
  return { kind, size: sizeName ? sizes[sizeName] : null };
}
function traceMemoryOperand(frame: TraceFrame): MemoryOperand {
  const explicit = resolveMemoryOperand(frame);
  if (explicit.kind !== "none") return explicit;
  const mnemonic = frame.instruction.trim().split(/\s+/)[0].toLowerCase();
  if (!/^(push|pop|call|ret)$/.test(mnemonic)) return explicit;
  const stack = frame.registers?.rsp;
  const value = typeof stack === "string" ? parseSignedInt(stack) : null;
  if (value === null) return { kind: "unknown", reason: "stack pointer not available in trace" };
  const size = memoryOperation(frame.instruction)?.size ?? 8;
  const address = BigInt.asUintN(64, value - (mnemonic === "push" || mnemonic === "call" ? BigInt(size) : 0n));
  return address <= BigInt(Number.MAX_SAFE_INTEGER)
    ? { kind: "resolved", address: Number(address) }
    : { kind: "unknown", reason: "stack address exceeds display precision" };
}
function destinationRegister(instruction: string): string | null {
  const text = instruction.trim().toLowerCase();
  if (/^(?:j\w+|loop\w*|call|ret|cmp|test|push|nop|v?u?comis[sd]|v?p?test\w*)\b/.test(text)) return null;
  const operand = text.replace(/^\S+\s*/, "").split(",")[0];
  return operand.includes("[") ? null : registersIn(operand)[0] ?? null;
}
function registersIn(text: string) {
  return [
    ...new Set(
      (
        text
          .toLowerCase()
          .match(
            /\b(?:[xyz]mm\d+|r(?:1[0-5]|[0-9])|e(?:ax|bx|cx|dx|di|si)|(?:rax|rbx|rcx|rdx|rdi|rsi|rsp|rbp|eax|ebx|ecx|edx|edi|esi|ax|al))\b/g,
          ) || []
      )
        .filter((x) => regs.includes(x) || /^[xyz]mm\d+$/.test(x))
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
  return { ...c, threads: [...c.threads], replicas: c.replicas.map((replica) => ({ ...replica })), rob: c.rob.map((e) => ({ ...e, dependencies: [...e.dependencies] })), l1: [...c.l1] };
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
    !Number.isInteger(cfg.loadQueueSize) || cfg.loadQueueSize < 1 || cfg.loadQueueSize > 32 ||
    !Number.isInteger(cfg.storeQueueSize) || cfg.storeQueueSize < 1 || cfg.storeQueueSize > 32 ||
    !Number.isInteger(cfg.hardwareThreads) || cfg.hardwareThreads < 1 || cfg.hardwareThreads > 2 ||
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
  const nextFrames = new Map<TraceFrame, TraceFrame | undefined>();
  if (Array.isArray(trace)) trace.forEach((frame, index) => { if (frame) nextFrames.set(frame, trace[index + 1]); });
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
  const predictors = Array.from({ length: cfg.cores }, () => new Map<string, number>());
  const assignments = Array.from({ length: cfg.cores }, () => [] as number[]);
  const cores: CoreState[] = Array.from({ length: cfg.cores }, (_, id) => ({
    id,
    thread: "idle",
    threads: [],
    replicas: [],
    pc: 0,
    retired: 0,
    rob: [],
    l1: [],
    stalls: 0,
    sliceUsed: 0,
    switches: 0,
    branchPredictions: 0,
    branchMispredictions: 0,
    branchUnknown: 0,
    branchRecovery: 0,
    vectorIssues: 0,
    loadQueue: 0,
    storeQueue: 0,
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
      const previous = assignments[core.id];
      let assigned = previous.filter((thread) => eligible.some((item) => item.t === thread));
      const busy = new Set(assignments.flatMap((threads, index) => index === core.id ? [] : threads));
      const waiting = eligible.map((item) => item.t).filter((thread) => !busy.has(thread) && !assigned.includes(thread));
      const rotate = core.sliceUsed >= cfg.quantum && assigned.every((thread) => threadROB[thread].length === 0);
      if (rotate) {
        if (waiting.length) assigned = [];
        core.sliceUsed = 0;
      }
      const candidates = [...waiting, ...previous, ...eligible.map((item) => item.t)];
      for (const thread of candidates) {
        if (assigned.length >= cfg.hardwareThreads) break;
        if (!busy.has(thread) && !assigned.includes(thread) && eligible.some((item) => item.t === thread)) assigned.push(thread);
      }
      if (previous.length && previous.some((thread) => !assigned.includes(thread))) core.switches++;
      assignments[core.id] = assigned;
      core.threads = assigned.map((thread) => `T${thread}`);
      core.thread = core.threads.join(" + ") || "idle";
      if (!assigned.length) {
        core.rob = [];
        core.replicas = [];
        core.loadQueue = 0;
        core.storeQueue = 0;
        continue;
      }
      core.sliceUsed++;
      let recoveryBlocked = core.branchRecovery > 0;
      if (recoveryBlocked) {
        core.branchRecovery--;
        events.push(`Core ${core.id}: branch recovery stalls fetch`);
      }
      const issuedUnits = new Set<string>();
      let issued = 0, retired = 0, dispatched = 0;
      const order = cycle % assigned.length ? [...assigned.slice(1), assigned[0]] : assigned;
      for (const t of order) {
        const rob = threadROB[t];
        core.pc = threadPC[t];
        for (const e of rob) {
          if (e.stage === "executing") {
            e.remaining--;
            if (e.remaining <= 0) {
              e.stage = "completed";
              events.push(`Core ${core.id}: T${t} completed u${e.id} (${e.unit})`);
              if (e.vectorValues) {
                const values = e.vectorValues;
                events.push(`Core ${core.id}: T${t} u${e.id} emulated ${values.register} ${values.before} → ${values.after}${values.afterLanes.length ? ` · lanes ${values.beforeLanes.join(", ")} → ${values.afterLanes.join(", ")}` : ""}`);
              }
              if (e.branch && e.branch.actualTaken !== null) {
                const { pc, predictedTaken, actualTaken } = e.branch;
                const predictor = predictors[core.id];
                const counter = predictor.get(pc) ?? 1;
                predictor.set(pc, Math.max(0, Math.min(3, counter + (actualTaken ? 1 : -1))));
                if (predictedTaken !== actualTaken) {
                  core.branchMispredictions++;
                  core.branchRecovery = 3;
                  recoveryBlocked = true;
                  const younger = rob.filter((entry) => entry.id > e.id);
                  rob.splice(rob.indexOf(e) + 1);
                  threadPC[t] = e.id + 1;
                  threadLastWrite[t].clear();
                  for (const entry of rob) {
                    if (entry.dest) threadLastWrite[t].set(entry.dest, entry.id);
                    if (entry.writesFlags) threadLastWrite[t].set("eflags", entry.id);
                    if (entry.writesStack) threadLastWrite[t].set("rsp", entry.id);
                  }
                  events.push(`Core ${core.id}: branch mispredicted; replay ${younger.length} younger trace instructions after recovery`);
                } else events.push(`Core ${core.id}: branch prediction correct`);
              }
            }
          }
        }
        while (rob.length && rob[0].stage === "completed" && retired < cfg.issueWidth) {
          const e = rob.shift()!;
          threadRetired[t]++;
          core.retired++;
          retiredTotal++;
          retired++;
          events.push(`Core ${core.id}: T${t} retired u${e.id} in order`);
        }
        for (const e of rob) {
          if (e.stage !== "queued" || issued >= cfg.issueWidth || issuedUnits.has(e.unit)) continue;
          if (
            e.dependencies.some((dep) => rob.some((other) => other.id === dep && other.stage !== "completed"))
          )
            continue;
          let forward: InFlight | null = null;
          if (e.memoryKind === "load" || e.memoryKind === "rmw") {
            let blocked = false;
            for (const older of rob.slice(0, rob.indexOf(e))) {
              if (older.memoryKind !== "store" && older.memoryKind !== "rmw") continue;
              if (e.address === null || older.address === null || e.memorySize === null || older.memorySize === null) {
                blocked = true;
                break;
              }
              if (e.address > Number.MAX_SAFE_INTEGER - e.memorySize || older.address > Number.MAX_SAFE_INTEGER - older.memorySize) {
                blocked = true;
                break;
              }
              const overlap = e.address < older.address + older.memorySize && older.address < e.address + e.memorySize;
              if (!overlap) continue;
              if (e.address !== older.address || e.memorySize !== older.memorySize || older.stage === "queued" ||
                (older.memoryKind === "rmw" && older.stage !== "completed")) {
                blocked = true;
                break;
              }
              forward = older;
            }
            if (blocked) {
              events.push(`Core ${core.id}: u${e.id} load waits for an older store`);
              continue;
            }
          }
          e.stage = "executing";
          issuedUnits.add(e.unit);
          issued++;
          if (e.unit === "SIMD") core.vectorIssues++;
          events.push(`Core ${core.id}: T${t} issued u${e.id} to ${e.unit}${e.vector ? ` (${e.vector.width}-bit${e.vector.lanes ? `, ${e.vector.lanes} × ${e.vector.laneBits}-bit lanes` : ""}; ${e.vectorValues ? "emulated values available" : e.dest ? "destination values unavailable" : "no vector destination"})` : ""}`);
          if (forward) {
            e.forwarded = true;
            e.remaining++;
            memoryEvents.push({ core: core.id, thread: t, address: e.address!, level: "Store buffer", kind: "simulated forwarding" });
            events.push(`Core ${core.id}: T${t} u${e.id} forwards from older store u${forward.id} (address model only)`);
          } else if (e.address !== null) {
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
            memoryEvents.push({ core: core.id, thread: t, address: e.address, level, kind: "inferred access" });
            events.push(`Core ${core.id}: T${t} inferred ${level} access to line ${line}`);
          } else if (e.addressStatus === "unknown")
            events.push(
              `Core ${core.id}: u${e.id} memory address unknown (${e.addressNote}), not modelled in caches`,
            );
        }
      }
      while (
        !recoveryBlocked && core.sliceUsed <= cfg.quantum &&
        assigned.reduce((count, thread) => count + threadROB[thread].length, 0) < cfg.robSize &&
        dispatched < cfg.issueWidth
      ) {
        let progress = false;
        for (const t of order) {
          if (dispatched >= cfg.issueWidth || threadPC[t] >= instructions.length ||
            assigned.reduce((count, thread) => count + threadROB[thread].length, 0) >= cfg.robSize) continue;
          const rob = threadROB[t];
          if (rob.some((entry) => entry.conditional && !entry.branch && entry.stage !== "completed")) {
            events.push(`Core ${core.id}: T${t} waits for an unresolved branch`);
            continue;
          }
          const f = instructions[threadPC[t]],
            id = threadPC[t];
          const [unit, latency] = classify(f.instruction);
          const names = registersIn(f.instruction);
          const mnemonic = f.instruction.trim().split(/\s+/)[0].toLowerCase();
          const dest = /^loop\w*$/.test(mnemonic) ? "rcx" : destinationRegister(f.instruction);
          const conditional = /^(?:j(?!mp\b)\w+|loop\w*)$/.test(mnemonic);
          const usesFlags = (conditional && !/^(?:j[er]?cxz|loop)$/.test(mnemonic)) || /^(?:cmov|set)\w+/.test(mnemonic);
          const writesFlags = /^(?:add|sub|and|or|xor|adc|sbb|cmp|test|inc|dec|neg|imul|mul|shl|shr|sar|rol|ror|v?u?comis[sd]|v?p?test\w*)$/.test(mnemonic);
          const writesStack = /^(?:push|pop|call|ret)$/.test(mnemonic);
          if (usesFlags) names.push("eflags");
          if (/^(?:j[er]?cxz|loop\w*)$/.test(mnemonic)) names.push("rcx");
          if (writesStack) names.push("rsp");
          const dependencies = [
            ...new Set(names.map((n) => threadLastWrite[t].get(n)).filter((n): n is number => n !== undefined)),
          ];
          const memory = memoryOperation(f.instruction);
          const operand: MemoryOperand = memory ? traceMemoryOperand(f) : { kind: "none" };
          const sharedEntries = assigned.flatMap((thread) => threadROB[thread]);
          const loads = sharedEntries.filter((entry) => entry.memoryKind === "load" || entry.memoryKind === "rmw").length;
          const stores = sharedEntries.filter((entry) => entry.memoryKind === "store" || entry.memoryKind === "rmw").length;
          if (memory && ((memory.kind !== "store" && loads >= cfg.loadQueueSize) ||
            (memory.kind !== "load" && stores >= cfg.storeQueueSize))) {
            core.stalls++;
            events.push(`Core ${core.id}: T${t} ${memory.kind === "store" ? "store" : memory.kind === "load" ? "load" : "load/store"} queue full`);
            continue;
          }
          const actualTaken = conditional ? conditionalBranchOutcome(f, nextFrames.get(f)) : null;
          const branch = cfg.branchPrediction && conditional && actualTaken !== null
            ? { pc: f.rip, predictedTaken: (predictors[core.id].get(f.rip) ?? 1) >= 2, actualTaken }
            : null;
          if (cfg.branchPrediction && conditional && actualTaken === null) {
            core.branchUnknown++;
            events.push(`Core ${core.id}: T${t} branch outcome unavailable; no prediction assessed`);
          }
          if (branch) {
            core.branchPredictions++;
            events.push(`Core ${core.id}: predict ${branch.predictedTaken ? "taken" : "not taken"} for ${f.rip} (trace outcome inferred)`);
          }
          const entry: InFlight = {
            id,
            thread: t,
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
            branch,
            conditional,
            memoryKind: memory?.kind ?? null,
            memorySize: memory?.size ?? null,
            forwarded: false,
            vector: vectorInfo(f.instruction),
            vectorValues: vectorTraceValues(f, nextFrames.get(f), vectorInfo(f.instruction)),
            writesFlags,
            writesStack,
          };
          rob.push(entry);
          if (dest) threadLastWrite[t].set(dest, id);
          if (writesFlags) threadLastWrite[t].set("eflags", id);
          if (writesStack) threadLastWrite[t].set("rsp", id);
          threadPC[t]++;
          dispatched++;
          progress = true;
        }
        if (!progress) break;
      }
      core.rob = assigned.flatMap((thread) => threadROB[thread]);
      core.replicas = assigned.map((thread) => ({ id: thread, pc: threadPC[thread], retired: threadRetired[thread] }));
      if (core.rob.length >= cfg.robSize) core.stalls++;
      core.pc = threadPC[assigned[0]];
      core.loadQueue = core.rob.filter((entry) => entry.memoryKind === "load" || entry.memoryKind === "rmw").length;
      core.storeQueue = core.rob.filter((entry) => entry.memoryKind === "store" || entry.memoryKind === "rmw").length;
    }
    if (retiredTotal >= instructions.length * cfg.threads) {
      for (const core of cores) {
        core.thread = "idle";
        core.threads = [];
        core.replicas = [];
      }
    } else if (cycle === cfg.maxCycles) {
      events.push(`Simulation reached the ${cfg.maxCycles}-cycle limit with ${instructions.length * cfg.threads - retiredTotal} instructions remaining.`);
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
