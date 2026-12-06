/** Projects a real captured x86-64 trace onto the illustrative die model used by the "Inside the CPU" explorer. */
import { resolveMemoryOperand, type TraceFrame } from "./unified-engine.ts";

export type Unit =
  | "fetch"
  | "predict"
  | "decode"
  | "rename"
  | "scheduler"
  | "alu"
  | "vector"
  | "loadstore"
  | "prefetch"
  | "l1"
  | "l2"
  | "llc"
  | "tlb"
  | "memory"
  | "retire"
  | "interrupt"
  | "interconnect";
export type CpuEvent = {
  name: string;
  unit: Unit;
  description: string;
  path: string;
  instruction: string;
  rip: number;
  rax: number;
  rbx: number;
  mode: "User" | "Kernel";
  thread: string;
  queue: string[];
  cache: string;
  /** Overrides the default register snapshot cells. */
  snapshot?: [string, string][];
  /** Highlighted line in program.code. */
  line?: number;
  /** Index of the originating frame in the captured trace. */
  group?: number;
};
export type CpuProgram = {
  title: string;
  subtitle: string;
  code: string[];
  codeLabel?: string;
  events: CpuEvent[];
};

export function componentActivity(event: CpuEvent | null, selected: Unit):
  | { kind: "not-started" }
  | { kind: "other"; unit: Unit; name: string }
  | { kind: "active"; description: string; instruction: string } {
  if (!event) return { kind: "not-started" };
  if (event.unit !== selected) return { kind: "other", unit: event.unit, name: event.name };
  return { kind: "active", description: event.description, instruction: event.instruction };
}

const GPRS = [
  "rax",
  "rbx",
  "rcx",
  "rdx",
  "rsi",
  "rdi",
  "rbp",
  "rsp",
  "r8",
  "r9",
  "r10",
  "r11",
  "r12",
  "r13",
  "r14",
  "r15",
];
const ALIASES: Record<string, string> = {
  eax: "rax",
  ax: "rax",
  al: "rax",
  ebx: "rbx",
  bx: "rbx",
  bl: "rbx",
  ecx: "rcx",
  cx: "rcx",
  cl: "rcx",
  edx: "rdx",
  dx: "rdx",
  dl: "rdx",
  esi: "rsi",
  sil: "rsi",
  edi: "rdi",
  dil: "rdi",
  ebp: "rbp",
  esp: "rsp",
};
const canonical = (r: string) => ALIASES[r] ?? r.replace(/^(r(?:[89]|1[0-5]))[dwb]$/, "$1");
const MAX_INSTRUCTIONS = 120;

function operands(text: string): string[] {
  const rest = text.trim().replace(/^\S+\s*/, "");
  return rest ? rest.split(",").map((x) => x.trim()) : [];
}
function registersOf(operand: string): string[] {
  const found = operand.toLowerCase().match(/\b[a-z][a-z0-9]{1,3}\b/g) ?? [];
  return [...new Set(found.map(canonical).filter((r) => GPRS.includes(r)))];
}
const hex = (n: number) => "0x" + n.toString(16);

type Kind = "branch" | "call" | "ret" | "vector" | "muldiv" | "nop" | "alu";
export function kindOf(mnemonic: string, text: string): Kind {
  if (/^call/.test(mnemonic)) return "call";
  if (/^ret/.test(mnemonic)) return "ret";
  if (/^(j|loop)/.test(mnemonic)) return "branch";
  if (/^(nop|endbr)/.test(mnemonic)) return "nop";
  if (
    /[xyz]mm\d/.test(text) ||
    /^(v|cvt|p(xor|add|sub|and|or|mul))/.test(mnemonic) ||
    /^\w+(ss|sd|ps|pd)$/.test(mnemonic)
  )
    return "vector";
  if (/^(i?mul|i?div)/.test(mnemonic)) return "muldiv";
  return "alu";
}

export type Access = { type: "load" | "store" | "rmw"; address: string; known: boolean; implicit?: string };
function memoryAccess(frame: TraceFrame, mnemonic: string, ops: string[]): Access | null {
  const rsp = frame.registers?.rsp;
  const stack = (type: "load" | "store", delta: bigint, implicit: string): Access => {
    try {
      return { type, address: hex(Number(BigInt(rsp) + delta)), known: true, implicit };
    } catch {
      return { type, address: "unknown", known: false, implicit };
    }
  };
  if (/^(push|call)/.test(mnemonic))
    return stack("store", -8n, mnemonic === "push" ? "push" : "return address");
  if (/^(pop|ret)/.test(mnemonic)) return stack("load", 0n, mnemonic === "pop" ? "pop" : "return address");
  if (/^(lea|nop)/.test(mnemonic)) return null;
  const operand = resolveMemoryOperand(frame);
  if (operand.kind === "none") return null;
  const destIsMemory = ops[0]?.includes("[");
  const readsDest = !/^(mov|stos|set)/.test(mnemonic);
  const type = !destIsMemory || /^(cmp|test)/.test(mnemonic) ? "load" : readsDest ? "rmw" : "store";
  return operand.kind === "resolved"
    ? { type, address: hex(operand.address), known: true }
    : { type, address: `unknown (${operand.reason})`, known: false };
}

export type InstructionInfo = {
  index: number;
  text: string;
  mnemonic: string;
  kind: Kind;
  ops: string[];
  dest?: string;
  sources: string[];
  access: Access | null;
  /** GPRs whose value actually differs after this instruction (from the trace). */
  changed: string[];
  before: Record<string, string>;
  after: Record<string, string>;
};

/** Reads, writes and memory access of trace[index], using the registers captured before and after it. */
export function analyzeInstruction(trace: TraceFrame[], index: number): InstructionInfo {
  const frame = trace[index];
  const text = frame.instruction.trim();
  const mnemonic = text.split(/\s+/)[0].toLowerCase();
  const ops = operands(text);
  const kind = kindOf(mnemonic, text);
  const before = frame.registers ?? {};
  const after = trace[index + 1]?.registers ?? {};
  const dest =
    ops[0] &&
    !ops[0].includes("[") &&
    !["branch", "call", "ret", "nop"].includes(kind) &&
    !/^(cmp|test|push)/.test(mnemonic)
      ? registersOf(ops[0])[0]
      : undefined;
  // x86 reads the destination of two-operand ALU ops, and memory operands read their address registers.
  const sources = [
    ...new Set(
      ops
        .slice(dest ? 1 : 0)
        .flatMap(registersOf)
        .concat(/^(add|sub|and|or|xor|imul|shl|shr|sar|adc|sbb)/.test(mnemonic) && dest ? [dest] : [])
        .concat(/^(push|pop|call|ret)/.test(mnemonic) ? ["rsp"] : []),
    ),
  ];
  const changed = GPRS.filter((r) => r in before && r in after && before[r] !== after[r]);
  return {
    index,
    text,
    mnemonic,
    kind,
    ops,
    dest,
    sources,
    access: memoryAccess(frame, mnemonic, ops),
    changed,
    before,
    after,
  };
}

const isInstruction = (f: TraceFrame | undefined) =>
  !!f && typeof f.instruction === "string" && !f.instruction.startsWith("[");

/** Read-after-write register dependencies: for each instruction, which earlier instruction produced each source. */
export function dependencyGraph(trace: TraceFrame[]): { from: number; to: number; reg: string }[] {
  const edges: { from: number; to: number; reg: string }[] = [];
  const lastWriter = new Map<string, number>();
  (Array.isArray(trace) ? trace : []).forEach((frame, index) => {
    if (!isInstruction(frame)) return;
    const info = analyzeInstruction(trace, index);
    for (const reg of info.sources) {
      const from = lastWriter.get(reg);
      if (from !== undefined) edges.push({ from, to: index, reg });
    }
    for (const reg of new Set([...(info.dest ? [info.dest] : []), ...info.changed]))
      lastWriter.set(reg, index);
  });
  return edges;
}

/** Builds pipeline events for each traced instruction using the real registers before and after it. */
export function traceToCpuProgram(trace: TraceFrame[]): CpuProgram {
  const frames = (Array.isArray(trace) ? trace : [])
    .map((frame, index) => ({ frame, index }))
    .filter(({ frame }) => isInstruction(frame));
  const shown = frames.slice(0, MAX_INSTRUCTIONS);
  const code = shown.map(({ frame }) => `${frame.rip}  ${frame.instruction}`);
  const events: CpuEvent[] = [];
  shown.forEach(({ frame, index }, line) => {
    const { text, mnemonic, ops, kind, before, after, access, dest, sources, changed } = analyzeInstruction(
      trace,
      index,
    );
    const rip = Number.parseInt(frame.rip, 16) || 0;
    const nextRip = trace[index + 1]?.rip;
    const watched = [...new Set([...(dest ? [dest] : []), ...changed, ...sources])]
      .filter((r) => r in before)
      .slice(0, 3);
    const step = `${line + 1}/${shown.length}`;
    const snapshot = (useAfter: boolean, cache: string): [string, string][] => [
      ["STEP", step],
      ["RIP", frame.rip],
      ...watched.map((r): [string, string] => [r.toUpperCase(), (useAfter ? after[r] : before[r]) ?? "—"]),
      ["MEMORY", cache],
    ];
    const memCell = access ? `${access.type} ${access.address.split(" ")[0]}` : "none";
    const emit = (
      name: string,
      unit: Unit,
      description: string,
      path: string,
      queue: string[] = [text],
      useAfter = false,
    ) =>
      events.push({
        name: `${mnemonic} · ${name}`,
        unit,
        description,
        path,
        instruction: text,
        rip,
        rax: 0,
        rbx: 0,
        mode: "User",
        thread: "T1",
        queue,
        cache: memCell,
        snapshot: snapshot(useAfter, memCell),
        line,
        group: index,
      });

    emit(
      "Fetch",
      "fetch",
      `The bytes of \`${text}\` are fetched from the L1 instruction cache at RIP ${frame.rip}.`,
      "L1I → Fetch buffer",
    );
    if (kind === "branch" || kind === "call" || kind === "ret")
      emit(
        "Predict",
        "predict",
        `The branch predictor guesses where execution goes after this ${kind === "branch" ? "jump" : mnemonic} so fetching can continue before it resolves.`,
        "Branch predictor → Fetch",
      );
    emit(
      "Decode",
      "decode",
      access?.type === "rmw"
        ? "Decoded into separate load, operate and store micro-operations."
        : access
          ? `Decoded into micro-operations, including a ${access.type}.`
          : "Decoded into a single micro-operation.",
      "Decoders → µop queue",
    );
    if (dest)
      emit(
        "Rename",
        "rename",
        `Destination ${dest.toUpperCase()} is mapped to a fresh physical register and the µop is allocated a reorder-buffer entry.`,
        "Rename → Reorder buffer",
      );
    else
      emit(
        "Allocate",
        "rename",
        "The µop is allocated a reorder-buffer entry so it can retire in program order.",
        "Rename → Reorder buffer",
      );
    emit(
      "Wait for operands",
      "scheduler",
      sources.length
        ? `Waits in the issue queue until ${sources.map((s) => s.toUpperCase()).join(", ")} ${sources.length > 1 ? "are" : "is"} ready.`
        : "Has no register inputs, so it can issue as soon as a unit is free.",
      "Issue queue → Execution port",
    );
    if (access) {
      const what = access.implicit
        ? `the ${access.implicit} on the stack`
        : `[${text.match(/\[([^\]]*)\]/)?.[1] ?? ""}]`;
      emit(
        "Address generation",
        "loadstore",
        access.known
          ? `The load/store unit computes the address of ${what} from the traced registers: ${access.address}.`
          : `The load/store unit computes the address of ${what}; this view cannot resolve it: ${access.address}.`,
        "AGU → Load/store buffer",
      );
      emit(
        "Translate address",
        "tlb",
        "The data TLB translates the virtual address to a physical one. The translation itself is not observable in this trace.",
        "Load/store → DTLB",
      );
      emit(
        access.type === "load"
          ? "Read L1D"
          : access.type === "store"
            ? "Write via store buffer"
            : "Read-modify-write L1D",
        "l1",
        access.type === "store"
          ? "The store waits in the store buffer and is written to the L1 data cache after it retires. Hit or miss is not measured."
          : "The load reads its cache line from the L1 data cache. Stack data is usually cached, but hit or miss is not measured.",
        "DTLB → L1D",
      );
    }
    if (kind === "vector")
      emit(
        "Execute",
        "vector",
        `The vector/floating-point unit executes \`${mnemonic}\`.`,
        "Scheduler → Vector unit",
      );
    else if (kind === "muldiv")
      emit(
        "Execute",
        "alu",
        `The integer multiply/divide unit executes \`${mnemonic}\`; this takes several cycles.`,
        "Scheduler → Multiplier",
      );
    else if (kind === "branch" || kind === "call" || kind === "ret") {
      const target = ops[0]?.match(/0x[0-9a-f]+/i)?.[0];
      const outcome =
        kind === "branch" && /^j(?!mp)/.test(mnemonic) && target && nextRip
          ? Number.parseInt(nextRip, 16) === Number.parseInt(target, 16)
            ? "taken"
            : "not taken"
          : "taken";
      emit(
        "Resolve branch",
        "alu",
        `The branch resolves as ${outcome}${nextRip ? `; the trace shows the next RIP is ${nextRip}` : ""}. A wrong prediction would flush younger µops.`,
        "Branch unit → Fetch redirect",
      );
    } else if (kind !== "nop" && !(mnemonic === "mov" && access) && !/^(push|pop)$/.test(mnemonic))
      emit("Execute", "alu", `An integer ALU executes \`${mnemonic}\`.`, "Scheduler → ALU");
    emit(
      "Retire",
      "retire",
      changed.length
        ? `Retires in program order. Real register changes: ${changed.map((r) => `${r.toUpperCase()} ${before[r]} → ${after[r]}`).join(", ")}.`
        : "Retires in program order. No general-purpose register changed.",
      "ROB → Architectural state",
      [],
      true,
    );
  });
  return {
    title: "Your compiled program",
    subtitle: `${shown.length} real instruction${shown.length === 1 ? "" : "s"} projected onto the illustrative pipeline${frames.length > shown.length ? ` (first ${MAX_INSTRUCTIONS} shown)` : ""}.`,
    code,
    codeLabel: "REAL TRACED INSTRUCTIONS",
    events,
  };
}
