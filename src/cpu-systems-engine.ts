/** Deterministic teaching models, NOT measured CPU timing or a physical ISA. */
export type CacheLine = { tag: number; state: "M" | "E" | "S" | "I"; value: number };
export type Core = {
  id: number;
  pc: number;
  registers: { r0: number; r1: number };
  l1: CacheLine[];
  retired: number;
  stalls: number;
};
export type Event = { cycle: number; core: number; kind: string; detail: string; path: string[] };
export type Frame = {
  cycle: number;
  cores: Core[];
  memory: Record<number, number>;
  events: Event[];
  busTransactions: number;
  hits: number;
  misses: number;
};
export type Action = {
  core: number;
  op: "READ" | "WRITE" | "ADD" | "FENCE";
  address?: number;
  value?: number;
};

export type PrefetchStep = {
  address: number;
  line: number;
  hit: boolean;
  useful: boolean;
  prefetched: number | null;
  reason: "issued" | "disabled" | "resident" | "page-boundary";
  cache: number[];
};
export type PrefetchResult = {
  steps: PrefetchStep[];
  hits: number;
  misses: number;
  issued: number;
  useful: number;
  unusedEvictions: number;
};

export function simulateNextLinePrefetch(addresses: number[], enabled: boolean): PrefetchResult {
  if (!Array.isArray(addresses) || addresses.length < 1 || addresses.length > 64 ||
      addresses.some((address) => !Number.isSafeInteger(address) || address < 0 || address > Number.MAX_SAFE_INTEGER - 64)) {
    throw new Error("Enter 1–64 non-negative addresses within safe integer range.");
  }
  const cache: number[] = [];
  const pending = new Set<number>();
  const result: PrefetchResult = { steps: [], hits: 0, misses: 0, issued: 0, useful: 0, unusedEvictions: 0 };
  const insert = (line: number, speculative: boolean) => {
    const index = cache.indexOf(line);
    if (index >= 0) cache.splice(index, 1);
    cache.unshift(line);
    if (speculative) pending.add(line);
    if (cache.length > 4) {
      const evicted = cache.pop()!;
      if (pending.delete(evicted)) result.unusedEvictions++;
    }
  };
  for (const address of addresses) {
    const line = Math.floor(address / 64) * 64;
    const hit = cache.includes(line);
    const useful = hit && pending.delete(line);
    if (hit) result.hits++; else result.misses++;
    if (useful) result.useful++;
    insert(line, false);
    const next = line + 64;
    const reason = !enabled ? "disabled" : Math.floor(line / 4096) !== Math.floor(next / 4096) ? "page-boundary" : cache.includes(next) ? "resident" : "issued";
    if (reason === "issued") { insert(next, true); result.issued++; }
    result.steps.push({ address, line, hit, useful, prefetched: reason === "issued" ? next : null, reason, cache: [...cache] });
  }
  return result;
}
export const EXAMPLES: { name: string; description: string; program: string }[] = [
  {
    name: "Shared cache line",
    description: "Core 0 reads, Core 1 reads, then Core 0 writes: see E → S → M and invalidations.",
    program: "0 READ 64\n1 READ 64\n0 WRITE 64 9\n1 READ 64",
  },
  {
    name: "False sharing",
    description:
      "Two independent integers occupy the same 64-byte line. Writes still invalidate other cores.",
    program: "0 WRITE 64 10\n1 WRITE 68 20\n0 READ 64\n1 READ 68",
  },
  {
    name: "Private data",
    description: "Independent cache lines do not require cross-core invalidations.",
    program: "0 WRITE 64 10\n1 WRITE 128 20\n0 READ 64\n1 READ 128",
  },
  {
    name: "Read-modify-write (unsafe)",
    description:
      "Both cores load the same value before either stores it. Both may write the same incremented value.",
    program: "0 READ 64\n1 READ 64\n0 ADD 1\n1 ADD 1\n0 WRITE 64 r0\n1 WRITE 64 r0",
  },
];
export function parseActions(source: string): Action[] {
  const result: Action[] = [];
  for (const [i, raw] of source.split("\n").entries()) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const m = /^([01])\s+(READ|WRITE|ADD|FENCE)(?:\s+(\d+))?(?:\s+(r0|-?\d+))?$/i.exec(line);
    if (!m)
      throw Error(
        `Line ${i + 1}: expected CORE READ address | CORE WRITE address value | CORE ADD value | CORE FENCE`,
      );
    const core = Number(m[1]),
      op = m[2].toUpperCase() as Action["op"];
    if ((op === "READ" || op === "WRITE") && !m[3]) throw Error(`Line ${i + 1}: missing address`);
    if (op === "WRITE" && !m[4]) throw Error(`Line ${i + 1}: missing value`);
    if (op === "ADD" && (!m[3] || m[4])) throw Error(`Line ${i + 1}: ADD expects an integer`);
    if (op === "FENCE" && (m[3] || m[4])) throw Error(`Line ${i + 1}: FENCE takes no operands`);
    result.push({
      core,
      op,
      address: op === "ADD" ? Number(m[3]) : m[3] ? Number(m[3]) : undefined,
      value: op === "ADD" ? Number(m[3]) : m[4] === "r0" ? NaN : m[4] ? Number(m[4]) : undefined,
    });
    if (op === "WRITE" && m[4]?.toLowerCase() === "r0") result[result.length - 1].value = NaN;
  }
  if (!result.length || result.length > 80) throw Error("Enter 1–80 operations.");
  return result;
}
export function simulateCoherence(source: string): Frame[] {
  const actions = parseActions(source),
    cores: Core[] = [0, 1].map((id) => ({
      id,
      pc: 0,
      registers: { r0: 0, r1: 0 },
      l1: [],
      retired: 0,
      stalls: 0,
    }));
  const memory: Record<number, number> = { 64: 1, 68: 2, 128: 3 };
  let hits = 0,
    misses = 0,
    busTransactions = 0;
  const frames: Frame[] = [];
  const clone = (cycle: number, events: Event[]) =>
    frames.push({
      cycle,
      cores: cores.map((c) => ({ ...c, registers: { ...c.registers }, l1: c.l1.map((l) => ({ ...l })) })),
      memory: { ...memory },
      events,
      busTransactions,
      hits,
      misses,
    });
  clone(0, [
    {
      cycle: 0,
      core: 0,
      kind: "RESET",
      detail: "Two cores, private L1 caches, coherent 64-byte lines.",
      path: [],
    },
  ]);
  actions.forEach((a, index) => {
    const cycle = index + 1,
      c = cores[a.core],
      other = cores[1 - a.core],
      events: Event[] = [];
    const emit = (kind: string, detail: string, path: string[] = []) =>
      events.push({ cycle, core: c.id, kind, detail, path });
    c.pc++;
    c.retired++;
    if (a.op === "FENCE") {
      emit(
        "FENCE",
        "Teaching barrier: all preceding model operations are already complete. Real fences enforce architecture-specific ordering.",
        ["core"],
      );
    } else if (a.op === "ADD") {
      c.registers.r0 += a.address!;
      emit("ALU", `r0 = ${c.registers.r0}`, ["registers", "alu"]);
    } else {
      const address = a.address!,
        tag = Math.floor(address / 64),
        line = c.l1.find((l) => l.tag === tag && l.state !== "I"),
        peer = other.l1.find((l) => l.tag === tag && l.state !== "I");
      if (line) {
        hits++;
        emit("L1 HIT", `Core ${c.id} L1 hit for line ${tag} (address ${address}).`, ["l1"]);
      } else {
        misses++;
        busTransactions++;
        emit("L1 MISS", `Core ${c.id} requests cache line ${tag}.`, ["l1", "fabric", "memory"]);
        if (peer) {
          if (peer.state === "M") {
            emit(
              "WRITEBACK",
              `Core ${other.id} supplies modified line ${tag}; memory is updated in this simplified model.`,
              ["fabric", "memory"],
            );
            peer.state = "S";
          } else if (peer.state === "E") peer.state = "S";
        }
        c.l1.push({ tag, state: peer ? "S" : "E", value: memory[address] ?? 0 });
      }
      const mine = c.l1.find((l) => l.tag === tag && l.state !== "I")!;
      if (a.op === "READ") {
        c.registers.r0 = memory[address] ?? 0;
        emit("LOAD", `r0 ← memory[${address}] = ${c.registers.r0}.`, ["l1", "registers"]);
      } else {
        if (peer && peer.state !== "I") {
          peer.state = "I";
          busTransactions++;
          emit("INVALIDATE", `Core ${other.id}'s copy of line ${tag} becomes Invalid.`, [
            "fabric",
            "peer-l1",
          ]);
        }
        mine.state = "M";
        const value = Number.isNaN(a.value) ? c.registers.r0 : a.value!;
        memory[address] = value;
        mine.value = value;
        emit("STORE", `memory[${address}] ← ${value}; Core ${c.id} owns line ${tag} in Modified state.`, [
          "registers",
          "l1",
        ]);
      }
    }
    clone(cycle, events);
  });
  return frames;
}
export type BranchFrame = {
  cycle: number;
  pc: number;
  predictTaken: boolean;
  actualTaken: boolean;
  counter: number;
  speculative: number[];
  retired: number[];
  events: string[];
  mispredictions: number;
};
export function simulateBranches(outcomes: boolean[], initialCounter = 1): BranchFrame[] {
  let counter = initialCounter,
    misses = 0;
  const frames: BranchFrame[] = [
    {
      cycle: 0,
      pc: 0,
      predictTaken: counter >= 2,
      actualTaken: false,
      counter,
      speculative: [],
      retired: [],
      events: ["2-bit saturating predictor initialised."],
      mispredictions: 0,
    },
  ];
  outcomes.forEach((actual, i) => {
    const predicted = counter >= 2,
      events = [
        `Branch ${i}: predicted ${predicted ? "taken" : "not taken"}, actual ${actual ? "taken" : "not taken"}.`,
      ];
    if (predicted !== actual) {
      misses++;
      events.push("Misprediction: younger speculative work is squashed and fetch is redirected.");
    } else events.push("Correct prediction: speculative path can retire when eligible.");
    counter = Math.max(0, Math.min(3, counter + (actual ? 1 : -1)));
    frames.push({
      cycle: i + 1,
      pc: i + 1,
      predictTaken: predicted,
      actualTaken: actual,
      counter,
      speculative: predicted !== actual ? [i * 2 + 1, i * 2 + 2] : [],
      retired: [i],
      events,
      mispredictions: misses,
    });
  });
  return frames;
}
