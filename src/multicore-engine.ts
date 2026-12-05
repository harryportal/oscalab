// Deterministic, discrete-cycle teaching model. Each core advances on EVERY tick.
export type MESI = "M" | "E" | "S" | "I";
export type Op = "LOAD" | "ADD" | "STORE" | "MUL" | "NOP";
export type Instruction = { id: number; thread: string; op: Op; address?: "X"; latency: number };
export type Slot = {
  inst: Instruction;
  remaining: number;
  stage: "fetch" | "decode" | "execute" | "retire";
  result?: number;
};
export type Thread = {
  id: string;
  program: Instruction[];
  pc: number;
  reg: number;
  finished: boolean;
  core: number | null;
};
export type Core = {
  id: number;
  running: string | null;
  quantumUsed: number;
  stages: (Slot | null)[];
  cache: { state: MESI; value: number };
  retired: number;
  stalled: number;
  switches: number;
};
export type Transfer = { from: string; to: string; kind: string };
export type Machine = {
  cycle: number;
  cores: Core[];
  threads: Thread[];
  queue: string[];
  memory: number;
  llc: number;
  owner: string | null;
  transfers: Transfer[];
  log: string[];
  events: string[];
  coherence: number;
  completed: number;
  scheduler: "RR" | "FIFO";
  quantum: number;
  latency: number;
  busBusy: number;
};
const ops: Op[] = ["LOAD", "ADD", "STORE", "LOAD", "MUL", "STORE", "LOAD", "ADD", "STORE", "NOP"];
function makeThread(id: number): Thread {
  return {
    id: `T${id}`,
    pc: 0,
    reg: 0,
    finished: false,
    core: null,
    program: ops.map((op, i) => ({
      id: i,
      thread: `T${id}`,
      op,
      address: op === "LOAD" || op === "STORE" ? "X" : undefined,
      latency: op === "MUL" ? 3 : 1,
    })),
  };
}
export function createMachine(
  coreCount = 4,
  threadCount = 6,
  quantum = 5,
  scheduler: "RR" | "FIFO" = "RR",
): Machine {
  const threads = Array.from({ length: threadCount }, (_, i) => makeThread(i));
  const cores = Array.from({ length: coreCount }, (_, i): Core => ({
    id: i,
    running: null,
    quantumUsed: 0,
    stages: [null, null, null, null],
    cache: { state: "I", value: 0 },
    retired: 0,
    stalled: 0,
    switches: 0,
  }));
  const m: Machine = {
    cycle: 0,
    cores,
    threads,
    queue: threads.map((t) => t.id),
    memory: 0,
    llc: 0,
    owner: null,
    transfers: [],
    log: [],
    events: [],
    coherence: 0,
    completed: 0,
    scheduler,
    quantum,
    latency: 0,
    busBusy: 0,
  };
  cores.forEach((c) => dispatch(m, c));
  return m;
}
function dispatch(m: Machine, c: Core) {
  const id = m.queue.shift() ?? null;
  c.running = id;
  c.quantumUsed = 0;
  if (id) {
    const t = m.threads.find((t) => t.id === id)!;
    t.core = c.id;
    c.switches++;
    m.events.push(`OS scheduler: dispatch ${id} on Core ${c.id}`);
  }
}
function copy(m: Machine): Machine {
  return {
    ...m,
    cores: m.cores.map((c) => ({
      ...c,
      stages: c.stages.map((s) => (s ? { ...s } : null)),
      cache: { ...c.cache },
    })),
    threads: m.threads.map((t) => ({ ...t })),
    queue: [...m.queue],
    transfers: [],
    events: [],
    log: [...m.log],
  };
}
function access(m: Machine, c: Core, slot: Slot): number {
  const t = m.threads.find((t) => t.id === slot.inst.thread)!;
  if (slot.inst.op === "LOAD") {
    if (c.cache.state === "I") {
      const modified = m.cores.find((other) => other.id !== c.id && other.cache.state === "M");
      if (modified) {
        m.llc = modified.cache.value;
        m.memory = modified.cache.value;
        m.transfers.push({ from: `C${modified.id}`, to: "L3", kind: "writeback" });
        modified.cache.state = "S";
        m.coherence++;
      }
      const others = m.cores.filter((other) => other.id !== c.id && other.cache.state !== "I");
      others.forEach((other) => {
        if (other.cache.state === "E") other.cache.state = "S";
      });
      c.cache.state = others.length ? "S" : "E";
      c.cache.value = m.llc;
      m.transfers.push({ from: "L3", to: `C${c.id}`, kind: "cache fill" });
      m.coherence++;
      slot.remaining += 2;
      m.events.push(`Core ${c.id} L1 miss: fetch X=${m.llc} via coherence fabric`);
    } else m.events.push(`Core ${c.id} L1 hit (${c.cache.state})`);
    return c.cache.value;
  }
  if (slot.inst.op === "STORE") {
    const newValue = t.reg;
    const peers = m.cores.filter((other) => other.id !== c.id && other.cache.state !== "I");
    peers.forEach((other) => {
      other.cache.state = "I";
      m.transfers.push({ from: `C${c.id}`, to: `C${other.id}`, kind: "invalidate" });
    });
    if (c.cache.state !== "M") {
      m.coherence++;
      m.transfers.push({ from: `C${c.id}`, to: "L3", kind: "ownership request" });
      slot.remaining += 1;
    }
    c.cache.state = "M";
    c.cache.value = newValue;
    m.owner = `C${c.id}`;
    m.events.push(
      `Core ${c.id} STORE X=${newValue}; ${peers.length} peer cache(s) invalidated; DRAM can be stale`,
    );
    return newValue;
  }
  return slot.inst.op === "ADD" ? t.reg + 1 : slot.inst.op === "MUL" ? t.reg * 2 : t.reg;
}
export function advanceMachine(previous: Machine): Machine {
  const m = copy(previous);
  m.cycle++;
  const retire: { core: Core; slot: Slot }[] = [];
  // Every core progresses independently within the same simulated clock tick.
  for (const c of m.cores) {
    const s = c.stages;
    if (s[3]) {
      retire.push({ core: c, slot: s[3]! });
      s[3] = null;
    }
    if (s[2]) {
      if (s[2]!.remaining > 0) {
        s[2]!.remaining--;
        c.stalled++;
      } else if (!s[3]) {
        s[3] = { ...s[2]!, stage: "retire" };
        s[2] = null;
      }
    }
    if (s[1] && !s[2]) {
      const item = { ...s[1], stage: "execute" as const, remaining: s[1]!.inst.latency - 1 };
      item.result = access(m, c, item);
      s[2] = item;
      s[1] = null;
    }
    if (s[0] && !s[1]) {
      s[1] = { ...s[0], stage: "decode" };
      s[0] = null;
    }
    if (c.running && !s[0]) {
      const t = m.threads.find((t) => t.id === c.running)!;
      if (t.pc < t.program.length) {
        s[0] = { inst: t.program[t.pc++], stage: "fetch", remaining: 0 };
      }
    }
  }
  for (const { core: c, slot } of retire) {
    const t = m.threads.find((t) => t.id === slot.inst.thread)!;
    if (slot.inst.op === "LOAD" || slot.inst.op === "ADD" || slot.inst.op === "MUL")
      t.reg = slot.result ?? t.reg;
    c.retired++;
    m.completed++;
    m.events.push(`Core ${c.id} retired ${t.id}:${slot.inst.op} (R0=${t.reg})`);
  }
  for (const c of m.cores) {
    if (!c.running) {
      dispatch(m, c);
      continue;
    }
    const t = m.threads.find((t) => t.id === c.running)!;
    c.quantumUsed++;
    const drained = c.stages.every((x) => !x);
    if (t.pc >= t.program.length && drained) {
      t.finished = true;
      t.core = null;
      m.events.push(`${t.id} completed`);
      c.running = null;
      dispatch(m, c);
    } else if (m.scheduler === "RR" && c.quantumUsed >= m.quantum) {
      // Context switches only at a drained pipeline boundary: a deliberate simplification.
      if (drained && m.queue.length) {
        m.queue.push(t.id);
        t.core = null;
        m.events.push(`Timer quantum: preempt ${t.id} on Core ${c.id}`);
        c.running = null;
        dispatch(m, c);
      } else if (drained) c.quantumUsed = 0;
    }
  }
  if (!m.events.length) m.events.push("All active cores advanced one clock tick.");
  m.log = [...m.events.map((e) => `[${m.cycle}] ${e}`), ...m.log].slice(0, 120);
  return m;
}
export function validateMachine(m: Machine): string[] {
  const errors: string[] = [];
  const modified = m.cores.filter((c) => c.cache.state === "M");
  if (modified.length > 1) errors.push("Multiple modified owners");
  if (modified.length && m.cores.some((c) => c.cache.state === "S" || c.cache.state === "E"))
    errors.push("Modified owner coexists with shared/exclusive copy");
  if (m.cores.filter((c) => c.cache.state === "E").length > 1) errors.push("Multiple exclusive owners");
  const running = m.cores.map((c) => c.running).filter(Boolean);
  if (new Set(running).size !== running.length) errors.push("Thread running on multiple cores");
  return errors;
}
