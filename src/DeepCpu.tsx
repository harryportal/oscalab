import { useEffect, useRef, useState } from "react";
import {
  Activity,
  BrainCircuit,
  ChevronRight,
  Cpu,
  Info,
  Layers,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import "./deep-cpu.css";
import { useLabActive, usePlaybackKeys } from "./ui";
import { applyAction } from "./ui-logic";
import { componentActivity, type CpuEvent as Event, type CpuProgram, type Unit } from "./trace-to-cpu";
import { PageHeader } from "./workspace";

export const unitInfo: Record<Unit, { name: string; description: string; category: string }> = {
  fetch: {
    name: "Instruction fetch / L1I",
    category: "Front end",
    description:
      "Fetches instruction bytes at the predicted next address. The L1 instruction cache and instruction TLB avoid slow memory accesses.",
  },
  predict: {
    name: "Branch predictor",
    category: "Front end",
    description:
      "Predicts branch directions and targets to keep the pipeline fed. A misprediction flushes speculative work and redirects fetch.",
  },
  decode: {
    name: "Decoders / µop cache",
    category: "Front end",
    description:
      "Converts ISA instructions into micro-operations. Some CPUs cache decoded µops to skip repeated decoding.",
  },
  rename: {
    name: "Register rename / ROB",
    category: "Out-of-order engine",
    description:
      "Maps architectural registers to physical registers, removing false dependencies. The reorder buffer tracks in-flight µops for precise retirement.",
  },
  scheduler: {
    name: "Issue queues / scheduler",
    category: "Out-of-order engine",
    description:
      "Tracks operand readiness and sends ready µops to execution units, possibly out of program order.",
  },
  alu: {
    name: "Integer ALUs",
    category: "Execution",
    description:
      "Integer arithmetic, logic, comparisons, shifts and address calculations. Several ALUs can run in parallel.",
  },
  vector: {
    name: "Vector / floating-point units",
    category: "Execution",
    description:
      "Floating-point and SIMD operations. Width, throughput and supported instructions vary by CPU.",
  },
  loadstore: {
    name: "Load/store units & buffers",
    category: "Memory subsystem",
    description:
      "Compute addresses and track in-flight loads and stores. Store buffers let memory operations proceed while preserving ordering rules.",
  },
  prefetch: {
    name: "Data prefetcher",
    category: "Memory subsystem",
    description:
      "Predicts future data accesses and requests cache lines before demand loads. Prefetch policies and placement vary by processor.",
  },
  l1: {
    name: "L1 data cache",
    category: "Cache hierarchy",
    description:
      "Small, fast cache next to the core; data moves in cache lines. A hit avoids the slower levels.",
  },
  l2: {
    name: "L2 cache",
    category: "Cache hierarchy",
    description:
      "Larger and slower than L1; private to a core or shared by a small cluster.",
  },
  llc: {
    name: "Last-level cache / L3",
    category: "Cache hierarchy",
    description:
      "Large shared cache, often split into slices across the chip. Reduces traffic to DRAM.",
  },
  tlb: {
    name: "TLB / address translation",
    category: "Memory subsystem",
    description:
      "Caches virtual-to-physical translations. A miss triggers a page-table walk; an invalid mapping raises a page fault.",
  },
  memory: {
    name: "Memory controller / DRAM",
    category: "Off-core / package",
    description:
      "The integrated memory controller talks to DRAM, which sits off the CPU die.",
  },
  retire: {
    name: "Retirement / commit",
    category: "Out-of-order engine",
    description:
      "Commits completed instructions in program order so architectural state stays precise. Speculative results become visible only at retirement.",
  },
  interrupt: {
    name: "Interrupt / privilege control",
    category: "System control",
    description:
      "Delivers interrupts and exceptions to their handlers and manages privilege changes. The OS saves remaining thread state and schedules.",
  },
  interconnect: {
    name: "On-die fabric / mesh",
    category: "Uncore",
    description:
      "Connects cores, shared caches, memory controllers and I/O. Real chips use rings, meshes or proprietary fabrics.",
  },
};
const e = (
  name: string,
  unit: Unit,
  description: string,
  path: string,
  instruction: string,
  rip: number,
  rax: number,
  rbx: number,
  queue: string[] = [],
  cache = "—",
  mode: "User" | "Kernel" = "User",
  thread = "T1",
): Event => ({
  name,
  unit,
  description,
  path,
  instruction,
  rip,
  rax,
  rbx,
  queue,
  cache,
  mode,
  thread,
});
const programs: Record<string, CpuProgram> = {
  pipeline: {
    title: "Out-of-order instruction execution",
    subtitle: "ADD and a load through a speculative pipeline.",
    code: ["MOV RAX, 5", "MOV RBX, 3", "ADD RAX, RBX", "MOV RCX, [0x2000]"],
    events: [
      e(
        "Predict next PC",
        "predict",
        "The predictor supplies the next fetch address: the sequential path.",
        "Branch predictor → Fetch",
        "ADD RAX, RBX",
        0x1000,
        5,
        3,
      ),
      e(
        "Fetch instruction",
        "fetch",
        "Fetch reads instruction bytes from L1I at the predicted RIP.",
        "L1I → Fetch buffer",
        "ADD RAX, RBX",
        0x1000,
        5,
        3,
      ),
      e(
        "Decode to µops",
        "decode",
        "The decoder emits one integer-add µop.",
        "Decode → Rename",
        "ADD RAX, RBX",
        0x1000,
        5,
        3,
        ["ADD p17, p11, p12"],
      ),
      e(
        "Rename registers",
        "rename",
        "RAX gets a new physical register. The old mapping stays until retirement.",
        "Rename → Reorder buffer",
        "ADD RAX, RBX",
        0x1000,
        5,
        3,
        ["ADD p17, p11, p12"],
      ),
      e(
        "Wait for operands",
        "scheduler",
        "The add can issue once both source operands are ready.",
        "Issue queue → ALU",
        "ADD RAX, RBX",
        0x1000,
        5,
        3,
        ["ADD p17, p11, p12"],
      ),
      e(
        "Execute integer add",
        "alu",
        "An ALU computes 5 + 3 = 8 into the speculative physical register.",
        "ALU → Physical register file",
        "ADD RAX, RBX",
        0x1000,
        5,
        3,
        ["ADD ✓"],
      ),
      e(
        "Retire ADD",
        "retire",
        "The ROB retires ADD in order. Architectural RAX becomes 8.",
        "ROB → Architectural state",
        "ADD RAX, RBX",
        0x1004,
        8,
        3,
      ),
      e(
        "Translate load address",
        "tlb",
        "The load of [0x2000] looks up its physical address in the data TLB.",
        "Load/store → DTLB",
        "MOV RCX, [0x2000]",
        0x1004,
        8,
        3,
        ["LOAD 0x2000"],
        "TLB hit",
      ),
      e(
        "Probe L1 data cache",
        "l1",
        "The line is not in the L1 data cache.",
        "DTLB → L1D",
        "MOV RCX, [0x2000]",
        0x1004,
        8,
        3,
        ["LOAD 0x2000"],
        "L1 miss",
      ),
      e(
        "Probe L2 cache",
        "l2",
        "L2 also misses.",
        "L1D → L2",
        "MOV RCX, [0x2000]",
        0x1004,
        8,
        3,
        ["LOAD 0x2000"],
        "L2 miss",
      ),
      e(
        "Probe shared LLC",
        "llc",
        "The last-level cache hits and returns the line to the core.",
        "LLC → L2 → L1D",
        "MOV RCX, [0x2000]",
        0x1004,
        8,
        3,
        ["LOAD ready"],
        "L3 hit",
      ),
      e(
        "Retire load",
        "retire",
        "The load completes and retires once its dependencies and ordering rules are satisfied.",
        "Load buffer → ROB",
        "MOV RCX, [0x2000]",
        0x1008,
        8,
        3,
        [],
        "L1 filled",
      ),
    ],
  },
  memory: {
    title: "Cache miss all the way to DRAM",
    subtitle: "Address translation, the cache hierarchy and an off-chip DRAM fetch.",
    code: ["MOV RAX, [0x4000]", "; assume TLB miss", "; assume all caches miss", "; DRAM returns value 42"],
    events: [
      e(
        "Load address generation",
        "loadstore",
        "The load/store unit computes virtual address 0x4000.",
        "AGU → DTLB",
        "MOV RAX, [0x4000]",
        0x2000,
        0,
        0,
        ["LOAD 0x4000"],
      ),
      e(
        "DTLB miss",
        "tlb",
        "The translation is not in the TLB; a page-table walk is needed.",
        "DTLB → Page walker",
        "MOV RAX, [0x4000]",
        0x2000,
        0,
        0,
        ["LOAD 0x4000"],
        "TLB miss",
      ),
      e(
        "Page-table walk",
        "tlb",
        "Hardware reads page-table entries, finds a valid mapping and fills the TLB.",
        "Page walker → TLB",
        "MOV RAX, [0x4000]",
        0x2000,
        0,
        0,
        ["LOAD 0x4000"],
        "TLB fill",
      ),
      e(
        "L1D miss",
        "l1",
        "The physical address is known, but the line is not in L1D.",
        "L1D → L2",
        "MOV RAX, [0x4000]",
        0x2000,
        0,
        0,
        ["LOAD 0x4000"],
        "L1 miss",
      ),
      e(
        "L2 miss",
        "l2",
        "L2 does not hold the line.",
        "L2 → LLC",
        "MOV RAX, [0x4000]",
        0x2000,
        0,
        0,
        ["LOAD 0x4000"],
        "L2 miss",
      ),
      e(
        "LLC miss",
        "llc",
        "The LLC also misses, so the request goes to DRAM.",
        "LLC → Memory controller",
        "MOV RAX, [0x4000]",
        0x2000,
        0,
        0,
        ["LOAD 0x4000"],
        "L3 miss",
      ),
      e(
        "On-die fabric request",
        "interconnect",
        "The request crosses the on-die fabric to the memory controller.",
        "Fabric → Memory controller",
        "MOV RAX, [0x4000]",
        0x2000,
        0,
        0,
        ["LOAD 0x4000"],
        "DRAM pending",
      ),
      e(
        "DRAM responds",
        "memory",
        "DRAM returns the line containing 42. Real latency depends on memory configuration and contention.",
        "DRAM → Memory controller",
        "MOV RAX, [0x4000]",
        0x2000,
        0,
        0,
        ["LOAD 0x4000"],
        "DRAM return",
      ),
      e(
        "Fill caches",
        "l1",
        "The line is installed in the cache levels the cache policy dictates.",
        "Memory controller → LLC/L2/L1D",
        "MOV RAX, [0x4000]",
        0x2000,
        0,
        0,
        ["LOAD ready"],
        "L1 fill",
      ),
      e(
        "Retire load",
        "retire",
        "The load retires; RAX now holds 42.",
        "ROB → RAX",
        "MOV RAX, [0x4000]",
        0x2004,
        42,
        0,
        [],
        "Warm",
      ),
    ],
  },
  branch: {
    title: "Branch prediction and misprediction",
    subtitle: "Speculation, a wrong-path flush and recovery.",
    code: ["CMP RAX, 0", "JNE target", "MOV RBX, 99 ; wrong path", "target: ADD RBX, 1"],
    events: [
      e(
        "Predict taken",
        "predict",
        "The predictor guesses the branch is taken.",
        "Predictor → Fetch",
        "JNE target",
        0x3000,
        0,
        3,
      ),
      e(
        "Speculative fetch",
        "fetch",
        "Fetch continues at the predicted target before the branch resolves.",
        "Predictor → L1I",
        "JNE target",
        0x3000,
        0,
        3,
        ["target: ADD RBX, 1"],
      ),
      e(
        "Decode wrong path",
        "decode",
        "Target-path instructions enter the pipeline speculatively; nothing is committed yet.",
        "Decode → ROB",
        "JNE target",
        0x3000,
        0,
        3,
        ["target: ADD RBX, 1"],
      ),
      e(
        "Resolve branch",
        "alu",
        "RAX = 0, so JNE is not taken: the prediction was wrong.",
        "ALU → Branch recovery",
        "JNE target",
        0x3000,
        0,
        3,
        ["branch resolved: not taken"],
      ),
      e(
        "Flush speculative work",
        "rename",
        "Wrong-path µops are discarded and never retire.",
        "ROB flush → Fetch redirect",
        "JNE target",
        0x3000,
        0,
        3,
        [],
        "Pipeline flush",
      ),
      e(
        "Fetch correct path",
        "fetch",
        "Fetch restarts at the fall-through instruction.",
        "Redirect → L1I",
        "MOV RBX, 99",
        0x3004,
        0,
        3,
        ["MOV RBX, 99"],
      ),
      e(
        "Execute correct path",
        "alu",
        "MOV writes 99 to a speculative physical register.",
        "ALU → Physical register",
        "MOV RBX, 99",
        0x3004,
        0,
        3,
        ["MOV RBX, 99 ✓"],
      ),
      e(
        "Retire correct path",
        "retire",
        "MOV retires; architectural RBX becomes 99.",
        "ROB → RBX",
        "MOV RBX, 99",
        0x3008,
        0,
        99,
      ),
    ],
  },
  interrupt: {
    title: "Timer interrupt and context switch",
    subtitle: "The CPU/OS boundary and how T2 resumes.",
    code: [
      "T1: ADD RAX, 1",
      "; timer interrupt",
      "; kernel saves T1",
      "; scheduler chooses T2",
      "T2: resume",
    ],
    events: [
      e(
        "Execute T1",
        "alu",
        "T1 runs in user mode; the architectural state is T1’s.",
        "ALU → RAX",
        "T1: ADD RAX, 1",
        0x4000,
        7,
        2,
      ),
      e(
        "Timer interrupt arrives",
        "interrupt",
        "A timer interrupt becomes pending and is delivered when interrupts are enabled.",
        "Timer → Interrupt controller",
        "IRQ",
        0x4004,
        7,
        2,
      ),
      e(
        "Enter kernel",
        "interrupt",
        "The CPU saves return state and jumps to the kernel handler in privileged mode.",
        "Interrupt vector → Kernel",
        "IRQ handler",
        0x8000,
        7,
        2,
        [],
        "—",
        "Kernel",
      ),
      e(
        "Save T1 context",
        "rename",
        "Kernel code saves the rest of T1’s context so it can resume later. This is software, not rename hardware.",
        "Registers → T1 kernel stack",
        "save_context(T1)",
        0x8010,
        7,
        2,
        [],
        "—",
        "Kernel",
      ),
      e(
        "Choose T2",
        "scheduler",
        "The OS scheduler picks T2. This is a software decision, not the hardware issue queue.",
        "Kernel run queue → T2",
        "schedule()",
        0x8020,
        7,
        2,
        [],
        "—",
        "Kernel",
      ),
      e(
        "Restore T2",
        "interrupt",
        "The OS loads T2’s saved state and, if needed, its address space.",
        "T2 kernel stack → Registers",
        "restore_context(T2)",
        0x8030,
        3,
        9,
        [],
        "TLB context may change",
        "Kernel",
        "T2",
      ),
      e(
        "Return to user mode",
        "retire",
        "An interrupt return restores T2’s user context; T2 resumes at its saved RIP.",
        "Kernel → T2 user code",
        "T2: resume",
        0x5000,
        3,
        9,
        [],
        "—",
        "User",
        "T2",
      ),
    ],
  },
};
export const regions: { id: Unit; x: number; y: number; w: number; h: number }[] = [
  { id: "fetch", x: 8, y: 8, w: 14, h: 12 },
  { id: "predict", x: 23, y: 8, w: 14, h: 12 },
  { id: "decode", x: 38, y: 8, w: 14, h: 12 },
  { id: "rename", x: 53, y: 8, w: 18, h: 12 },
  { id: "retire", x: 72, y: 8, w: 20, h: 12 },
  { id: "scheduler", x: 8, y: 24, w: 25, h: 15 },
  { id: "alu", x: 35, y: 24, w: 20, h: 15 },
  { id: "vector", x: 57, y: 24, w: 35, h: 15 },
  { id: "loadstore", x: 8, y: 43, w: 25, h: 16 },
  { id: "tlb", x: 35, y: 43, w: 20, h: 16 },
  { id: "l1", x: 57, y: 43, w: 35, h: 16 },
  { id: "l2", x: 8, y: 63, w: 23, h: 14 },
  { id: "prefetch", x: 33, y: 63, w: 14, h: 14 },
  { id: "llc", x: 49, y: 63, w: 43, h: 14 },
  { id: "interconnect", x: 8, y: 81, w: 45, h: 12 },
  { id: "memory", x: 55, y: 81, w: 20, h: 12 },
  { id: "interrupt", x: 77, y: 81, w: 15, h: 12 },
];
export default function DeepCpu({
  onMachineEvent,
  program: external,
  syncGroup,
  onGroupChange,
}: {
  onMachineEvent?: (event: {
    scenario: string;
    step: number;
    phase: string;
    focus: string;
    thread: string;
    mode: string;
    bus: string;
  }) => void;
  /** Drive the explorer with an external program (embedded mode hides the page chrome). */
  program?: CpuProgram;
  syncGroup?: number;
  onGroupChange?: (group: number) => void;
} = {}) {
  const [scenario, setScenario] = useState("pipeline"),
    [step, setStep] = useState(0),
    [selected, setSelected] = useState<Unit>("fetch"),
    [playing, setPlaying] = useState(false),
    [speed, setSpeed] = useState(900),
    [photo, setPhoto] = useState(true),
    [labels, setLabels] = useState(true),
    [zoom, setZoom] = useState(1);
  const embedded = external !== undefined;
  const program = external ?? programs[scenario],
    event = step ? program.events[step - 1] : null,
    active = event?.unit ?? "fetch",
    finished = step === program.events.length;
  const eventList = useRef<HTMLDivElement>(null),
    codeList = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setStep(0);
    setPlaying(false);
  }, [external]);
  useEffect(() => {
    if (syncGroup === undefined || event?.group === syncGroup || (step === 0 && syncGroup === 0)) return;
    const index = program.events.findIndex((x) => x.group === syncGroup);
    setStep(index >= 0 ? index + 1 : program.events.length);
  }, [syncGroup]);
  useEffect(() => {
    if (event?.group !== undefined && event.group !== syncGroup) onGroupChange?.(event.group);
  }, [event?.group]);
  useEffect(() => {
    for (const [list, selector] of [
      [eventList.current, "button.current"],
      [codeList.current, "code.current"],
    ] as const) {
      const current = list?.querySelector<HTMLElement>(selector);
      if (list && current) list.scrollTop = current.offsetTop - list.clientHeight / 2;
    }
  }, [step]);
  useEffect(() => {
    setSelected(active);
  }, [active]);
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => setStep((s) => Math.min(s + 1, program.events.length)), speed);
    return () => window.clearInterval(id);
  }, [playing, speed, program.events.length]);
  useEffect(() => {
    if (finished) setPlaying(false);
  }, [finished]);
  const labActive = useLabActive();
  useEffect(() => {
    if (!labActive) setPlaying(false);
  }, [labActive]);
  usePlaybackKeys((action) => {
    if (action === "toggle") {
      if (finished) setStep(0);
      setPlaying((v) => !v);
      return;
    }
    setPlaying(false);
    setStep(applyAction(step, program.events.length, action));
  });
  useEffect(() => {
    onMachineEvent?.({
      scenario,
      step,
      phase: event?.name ?? "Ready",
      focus: active === "memory" ? "ram" : active,
      thread: event?.thread ?? "T1",
      mode: (event?.mode ?? "User").toLowerCase(),
      bus: event?.path ?? "Idle",
    });
  }, [scenario, step, onMachineEvent]);
  const selectedInfo = unitInfo[selected];
  const activity = componentActivity(event, selected);
  return (
    <div className={"deepcpu" + (embedded ? " deepcpu-embedded" : "")}>
      {!embedded && (
        <>
          <PageHeader
            eyebrow="CPU Architecture"
            title="CPU Deep Dive"
            description="Guided scenarios on an illustrative die. Select a component to see what it does."
            fidelity={["illustrative"]}
          />
          <div className="dc-stats">
            <div>
              <small>Core model</small>
              <strong>Superscalar · Out-of-order</strong>
            </div>
            <div>
              <small>Execution</small>
              <strong>Speculative + in-order retirement</strong>
            </div>
            <div>
              <small>Memory</small>
              <strong>L1 → L2 → LLC → DRAM</strong>
            </div>
            <div>
              <small>Model</small>
              <strong>Not cycle accurate</strong>
            </div>
          </div>
        </>
      )}
      <div className="dc-controls">
        {!embedded && (
          <>
            <label>
              Scenario{" "}
              <select
                value={scenario}
                onChange={(x) => {
                  setScenario(x.target.value);
                  setStep(0);
                  setPlaying(false);
                }}
              >
                {Object.entries(programs).map(([key, p]) => (
                  <option key={key} value={key}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
            <span className="dc-separator" />
          </>
        )}
        <button
          className="dc-icon"
          title="Previous event"
          onClick={() => {
            setPlaying(false);
            setStep((s) => Math.max(0, s - 1));
          }}
          disabled={step === 0}
        >
          <SkipBack size={17} />
        </button>
        <button
          className={embedded ? undefined : "dc-primary"}
          onClick={() => {
            if (finished) setStep(0);
            setPlaying((v) => !v);
          }}
        >
          {playing ? <Pause size={16} /> : <Play size={16} />}{" "}
          {playing ? "Pause" : finished ? "Replay" : "Play"}
        </button>
        <button
          className="dc-icon"
          title="Next event"
          onClick={() => {
            setPlaying(false);
            setStep((s) => Math.min(program.events.length, s + 1));
          }}
          disabled={finished}
        >
          <SkipForward size={17} />
        </button>
        <button
          className="dc-icon"
          title="Reset"
          onClick={() => {
            setStep(0);
            setPlaying(false);
          }}
        >
          <RotateCcw size={16} />
        </button>
        <label className="dc-speed">
          Speed{" "}
          <select value={speed} onChange={(x) => setSpeed(Number(x.target.value))}>
            <option value={1500}>0.5×</option>
            <option value={900}>1×</option>
            <option value={400}>2×</option>
          </select>
        </label>
        <span className="dc-count">
          {String(step).padStart(2, "0")} / {String(program.events.length).padStart(2, "0")}
        </span>
      </div>
      <div className="dc-workspace">
        <section className="dc-stage">
          <div className="dc-section-title">
            <span>
              <Cpu size={16} /> CPU die
            </span>
            <div>
              <button className={photo ? "chosen" : ""} onClick={() => setPhoto(true)}>
                Silicon view
              </button>
              <button className={!photo ? "chosen" : ""} onClick={() => setPhoto(false)}>
                Schematic
              </button>
              <button className={labels ? "chosen" : ""} onClick={() => setLabels((v) => !v)}>
                Labels
              </button>
              <button title="Zoom out" onClick={() => setZoom((v) => Math.max(0.8, v - 0.1))}>
                <ZoomOut size={15} />
              </button>
              <button title="Zoom in" onClick={() => setZoom((v) => Math.min(1.3, v + 0.1))}>
                <ZoomIn size={15} />
              </button>
            </div>
          </div>
          <div className="dc-stage-canvas">
            <div className={"dc-die " + (!photo ? "schematic" : "")} style={{ transform: `scale(${zoom})` }}>
              {photo && (
                <img
                  src="/cpu-die-photo.png"
                  alt="AI-generated illustrative photomicrograph-style CPU die with repeated core blocks and cache arrays"
                />
              )}
              <div className="dc-overlay">
                {regions.map((r) => (
                  <button
                    key={r.id}
                    className={
                      "dc-region " +
                      (r.id === active && step ? "active" : "") +
                      (selected === r.id ? " selected" : "")
                    }
                    style={{ left: r.x + "%", top: r.y + "%", width: r.w + "%", height: r.h + "%" }}
                    title={unitInfo[r.id].name}
                    onClick={() => setSelected(r.id)}
                  >
                    <span>{labels ? r.id === "prefetch" ? "Prefetch" : unitInfo[r.id].name : ""}</span>
                    {r.id === active && step > 0 && <i />}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="dc-stage-footer">
            <span>
              <span className="dc-dot" />{" "}
              {event ? `Active: ${unitInfo[active].name}` : "Select a region to explore"}
            </span>
            <span>Zoom {Math.round(zoom * 100)}%</span>
          </div>
          <div className="dc-path">
            <span>Active data / control path</span>
            <strong>{event?.path ?? "Press Play or step to begin."}</strong>
            <div className="dc-flow-track">
              <i style={{ width: `${(step / program.events.length) * 100}%` }} />
            </div>
          </div>
        </section>
        <aside className="dc-inspector">
          <div className="dc-section-title">
            <span>
              <Info size={16} /> Component
            </span>
            <small>{selectedInfo.category}</small>
          </div>
          <div className="dc-inspector-body">
            <div className="dc-icon-big">
              <Cpu size={25} />
            </div>
            <h2>{selectedInfo.name}</h2>
            <div className="dc-small-title">Current activity · model</div>
            <p>
              {activity.kind === "not-started"
                ? "No execution event yet."
                : activity.kind === "other"
                  ? `Not shown in the current model step. ${unitInfo[activity.unit].name}: ${activity.name}.`
                  : activity.description}
            </p>
            {activity.kind === "active" && activity.instruction && (
              <div className="dc-queue"><code>{activity.instruction}</code></div>
            )}
            <div className="dc-divider" />
            <div className="dc-small-title">Execution snapshot</div>
            {event ? (
              <div className="dc-registers">
                {(event.snapshot ?? [
                  ["Thread", event.thread],
                  ["Mode", event.mode],
                  ["RIP", "0x" + event.rip.toString(16).toUpperCase()],
                  ["RAX", String(event.rax)],
                  ["RBX", String(event.rbx)],
                  ["Cache", event.cache],
                ]).map(([k, v]) => (
                  <div key={k}>
                    <small>{k}</small>
                    <strong>{v}</strong>
                  </div>
                ))}
              </div>
            ) : <p>No execution snapshot yet.</p>}
            <div className="dc-divider" />
            <div className="dc-small-title">In-flight µops</div>
            <div className="dc-queue">
              {event?.queue.length ? (
                event.queue.map((q, i) => (
                  <div key={i}>
                    <Activity size={13} />
                    <code>{q}</code>
                  </div>
                ))
              ) : (
                <span>None at this event.</span>
              )}
            </div>
            <div className="dc-note">
              <Info size={15} /> Pipeline activity is illustrative, not a hardware measurement.
            </div>
          </div>
        </aside>
      </div>
      <div className="dc-lower">
        <section className="dc-events">
          <div className="dc-section-title">
            <span>
              <Layers size={16} /> Timeline
            </span>
            <span>{program.subtitle}</span>
          </div>
          <div className="dc-event-list" ref={eventList}>
            {program.events.map((x, i) => (
              <button
                key={i}
                className={(i === step - 1 ? "current " : "") + (i < step ? "done" : "")}
                onClick={() => {
                  setPlaying(false);
                  setStep(i + 1);
                }}
              >
                <span className="dc-event-num">{String(i + 1).padStart(2, "0")}</span>
                <span className="dc-event-name">
                  {x.name}
                  <small>{unitInfo[x.unit].name}</small>
                </span>
                <ChevronRight size={15} />
              </button>
            ))}
          </div>
        </section>
        <section className="dc-explanation">
          <div className="dc-section-title">
            <span>
              <BrainCircuit size={16} /> This step
            </span>
            <span>{event ? "Event " + step : "Ready"}</span>
          </div>
          <div className="dc-explain-content">
            <span className="dc-eyebrow">{event ? unitInfo[event.unit].category : "Not started"}</span>
            <h2>{event?.name ?? program.title}</h2>
            <p>{event?.description ?? program.subtitle}</p>
            <div className="dc-code" ref={codeList}>
              <div>
                Instruction stream <span>{program.codeLabel ?? "Illustrative assembly"}</span>
              </div>
              {program.code.map((line, i) => (
                <code key={i} className={event?.line === i ? "current" : undefined}>
                  <span>{String(i + 1).padStart(2, "0")}</span>
                  {line}
                </code>
              ))}
            </div>
          </div>
        </section>
      </div>
      {!embedded && (
        <div className="dc-disclaimer">
          The die image is AI-generated and not a real floorplan. Timings and paths are teaching examples.
        </div>
      )}
    </div>
  );
}
