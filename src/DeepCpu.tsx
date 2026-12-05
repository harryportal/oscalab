import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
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
import type { CpuEvent as Event, CpuProgram, Unit } from "./trace-to-cpu";

export const unitInfo: Record<Unit, { name: string; description: string; category: string }> = {
  fetch: {
    name: "Instruction fetch / L1I",
    category: "Front end",
    description:
      "Fetches instruction bytes using the next predicted instruction address. An L1 instruction cache and instruction TLB help avoid expensive memory accesses.",
  },
  predict: {
    name: "Branch predictor",
    category: "Front end",
    description:
      "Predicts branch direction and targets to keep the pipeline fed. Incorrect predictions flush speculative work and redirect fetching.",
  },
  decode: {
    name: "Decoders / µop cache",
    category: "Front end",
    description:
      "Converts ISA instructions into internal micro-operations. Some modern processors cache decoded operations to bypass repeated decoding.",
  },
  rename: {
    name: "Register rename / ROB",
    category: "Out-of-order engine",
    description:
      "Maps architectural registers onto physical registers, avoiding false dependencies. The reorder buffer tracks in-flight operations for precise retirement.",
  },
  scheduler: {
    name: "Issue queues / scheduler",
    category: "Out-of-order engine",
    description:
      "Tracks operand readiness and dispatches ready micro-operations to suitable execution units, potentially out of original program order.",
  },
  alu: {
    name: "Integer ALUs",
    category: "Execution",
    description:
      "Execute integer arithmetic, logic, comparisons, shifts, and address-related operations. Multiple ALUs may work simultaneously.",
  },
  vector: {
    name: "Vector / floating-point units",
    category: "Execution",
    description:
      "Operate on floating-point and SIMD/vector data. Width, throughput, and instruction support vary substantially by CPU.",
  },
  loadstore: {
    name: "Load/store units & buffers",
    category: "Memory subsystem",
    description:
      "Generate addresses and manage in-flight loads and stores. Store buffers and ordering rules allow memory operations to proceed efficiently while preserving required semantics.",
  },
  l1: {
    name: "L1 data cache",
    category: "Cache hierarchy",
    description:
      "A very small, fast cache close to the core. A hit avoids accessing larger, slower caches. Data is stored in cache lines.",
  },
  l2: {
    name: "L2 cache",
    category: "Cache hierarchy",
    description:
      "A larger cache usually private to a core, or shared by a small cluster. Access generally takes longer than L1.",
  },
  llc: {
    name: "Last-level cache / L3",
    category: "Cache hierarchy",
    description:
      "A larger shared cache, often distributed across slices on a modern chip. Helps reduce traffic to external DRAM.",
  },
  tlb: {
    name: "TLB / address translation",
    category: "Memory subsystem",
    description:
      "Caches virtual-to-physical address translations. A miss may require a hardware page-table walk; invalid mappings can cause a page fault.",
  },
  memory: {
    name: "Memory controller / DRAM",
    category: "Off-core / package",
    description:
      "The integrated memory controller communicates with external DRAM. DRAM is not physically on this illustrative CPU die.",
  },
  retire: {
    name: "Retirement / commit",
    category: "Out-of-order engine",
    description:
      "Commits completed instructions in program order, making architectural state precise. Speculative results become visible only when safe to retire.",
  },
  interrupt: {
    name: "Interrupt / privilege control",
    category: "System control",
    description:
      "Receives interrupts and exceptions, transfers control to the appropriate handler, and supports privilege transitions. The OS handles scheduling and saving additional thread state.",
  },
  interconnect: {
    name: "On-die fabric / mesh",
    category: "Uncore",
    description:
      "Connects cores, shared caches, memory controllers, and I/O interfaces. Real implementations use rings, meshes, or other proprietary fabrics.",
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
    subtitle: "Follow ADD and LOAD through a modern speculative pipeline.",
    code: ["MOV RAX, 5", "MOV RBX, 3", "ADD RAX, RBX", "MOV RCX, [0x2000]"],
    events: [
      e(
        "Predict next PC",
        "predict",
        "The predictor supplies the next fetch address. The sequential path is predicted.",
        "Branch predictor → Fetch",
        "ADD RAX, RBX",
        0x1000,
        5,
        3,
      ),
      e(
        "Fetch instruction",
        "fetch",
        "Instruction bytes are fetched from L1I at the predicted RIP.",
        "L1I → Fetch buffer",
        "ADD RAX, RBX",
        0x1000,
        5,
        3,
      ),
      e(
        "Decode to µops",
        "decode",
        "The instruction decoder produces an integer-add micro-operation.",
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
        "The destination RAX is assigned a new physical register. Older mappings remain until retirement.",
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
        "The add waits until both source operands are ready. It then becomes eligible for issue.",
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
        "An integer ALU computes 5 + 3 = 8 into the speculative physical destination register.",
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
        "The reorder buffer retires the completed ADD in order. Architectural RAX becomes 8.",
        "ROB → Architectural state",
        "ADD RAX, RBX",
        0x1004,
        8,
        3,
      ),
      e(
        "Translate load address",
        "tlb",
        "A load of [0x2000] checks the data TLB for the physical address translation.",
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
        "The load probes the L1 data cache. In this example, the requested line is absent.",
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
        "The request checks the next cache level; this example also misses L2.",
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
        "The last-level cache finds the line and returns it toward the requesting core.",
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
        "The load completes and retires after its required dependencies and ordering constraints are satisfied.",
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
    subtitle: "See translation, cache hierarchy and an off-chip memory fetch.",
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
        "The requested translation is absent from the TLB; a page-table walk is needed.",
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
        "Hardware reads page-table entries to find a valid mapping and fills the TLB.",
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
        "The physical address is known, but the requested cache line is not in L1D.",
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
        "L2 does not contain the cache line.",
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
        "The last-level cache also misses. The request must travel to external DRAM.",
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
        "The request crosses the CPU interconnect to reach the memory controller.",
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
        "External DRAM supplies the cache line containing value 42. Real timings vary with memory configuration and contention.",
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
        "The returning line is installed in the relevant cache levels, according to the processor’s cache policy.",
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
        "The load becomes architecturally visible; RAX now holds 42.",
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
    subtitle: "Watch speculation, a wrong-path flush, and recovery.",
    code: ["CMP RAX, 0", "JNE target", "MOV RBX, 99 ; wrong path", "target: ADD RBX, 1"],
    events: [
      e(
        "Predict taken",
        "predict",
        "The predictor guesses the conditional branch will be taken. This is a hypothetical prediction.",
        "Predictor → Fetch",
        "JNE target",
        0x3000,
        0,
        3,
      ),
      e(
        "Speculative fetch",
        "fetch",
        "The front end fetches instructions from the predicted target before the branch is resolved.",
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
        "Speculative target instructions enter the pipeline. Their results are not yet committed.",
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
        "The comparison finds RAX=0, so JNE is not taken. The earlier prediction was wrong.",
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
        "Wrong-path micro-operations are discarded. Their speculative results never retire.",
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
        "Fetching restarts at the fall-through instruction.",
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
        "The instruction writes 99 to a speculative destination register.",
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
        "The correct-path instruction retires, updating architectural RBX to 99.",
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
    subtitle: "See the CPU/OS boundary and how T2 resumes.",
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
        "T1 runs in user mode. Its current architectural state belongs to T1.",
        "ALU → RAX",
        "T1: ADD RAX, 1",
        0x4000,
        7,
        2,
      ),
      e(
        "Timer interrupt arrives",
        "interrupt",
        "A timer interrupt becomes pending and is delivered when architecture and interrupt state permit.",
        "Timer → Interrupt controller",
        "IRQ",
        0x4004,
        7,
        2,
      ),
      e(
        "Enter kernel",
        "interrupt",
        "The CPU transfers control to an interrupt handler in privileged mode and saves architecture-specific return state.",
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
        "The OS saves additional T1 registers and context needed to resume it later. This is kernel software, not register renaming hardware.",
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
        "The OS scheduler selects T2. This is a software scheduling decision, not an instruction-issue queue operation.",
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
        "The OS switches to T2’s saved state and, if needed, its address-space context.",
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
        "An interrupt-return path restores T2’s user execution context. T2 resumes at its saved instruction pointer.",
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
const regions: { id: Unit; x: number; y: number; w: number; h: number }[] = [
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
  { id: "l2", x: 8, y: 63, w: 39, h: 14 },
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
  return (
    <div className={"deepcpu" + (embedded ? " deepcpu-embedded" : "")}>
      {!embedded && (
        <>
          <div className="dc-head">
            <div>
              <div className="eyebrow">SILICON EXPLORER / MODERN CPU MICROARCHITECTURE</div>
              <h1>
                Inside a modern processor<span>.</span>
              </h1>
              <p>
                Explore the silicon, then step through the execution engine. Select any component to learn
                what it does and watch the active data path illuminate.
              </p>
            </div>
            <div className="dc-tag">
              <span className="dc-dot" /> INTERACTIVE ARCHITECTURE MODEL
            </div>
          </div>
          <div className="dc-stats">
            <div>
              <small>CORE MODEL</small>
              <strong>Superscalar · Out-of-order</strong>
            </div>
            <div>
              <small>EXECUTION</small>
              <strong>Speculative + in-order retirement</strong>
            </div>
            <div>
              <small>MEMORY</small>
              <strong>L1 → L2 → LLC → DRAM</strong>
            </div>
            <div>
              <small>MODEL TYPE</small>
              <strong>Educational · Not cycle accurate</strong>
            </div>
          </div>
        </>
      )}
      <div className="dc-controls">
        {!embedded && (
          <>
            <label>
              EXPERIMENT{" "}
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
          className="dc-primary"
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
          SPEED{" "}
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
              <Cpu size={16} /> CPU DIE EXPLORER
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
                    <span>{labels ? unitInfo[r.id].name : ""}</span>
                    {r.id === active && step > 0 && <i />}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="dc-stage-footer">
            <span>
              <span className="dc-dot" />{" "}
              {event ? `ACTIVE: ${unitInfo[active].name.toUpperCase()}` : "SELECT A REGION TO EXPLORE"}
            </span>
            <span>ZOOM {Math.round(zoom * 100)}% · ILLUSTRATIVE DIE</span>
          </div>
          <div className="dc-path">
            <span>ACTIVE DATA / CONTROL PATH</span>
            <strong>{event?.path ?? "Press Play or Step to begin execution"}</strong>
            <div className="dc-flow-track">
              <i style={{ width: `${(step / program.events.length) * 100}%` }} />
            </div>
          </div>
        </section>
        <aside className="dc-inspector">
          <div className="dc-section-title">
            <span>
              <Info size={16} /> COMPONENT INSPECTOR
            </span>
            <small>{selectedInfo.category.toUpperCase()}</small>
          </div>
          <div className="dc-inspector-body">
            <div className="dc-icon-big">
              <Cpu size={25} />
            </div>
            <h2>{selectedInfo.name}</h2>
            <p>{selectedInfo.description}</p>
            <div className="dc-divider" />
            <div className="dc-small-title">EXECUTION SNAPSHOT</div>
            <div className="dc-registers">
              {(
                event?.snapshot ?? [
                  ["THREAD", event?.thread ?? "T1"],
                  ["MODE", event?.mode ?? "User"],
                  ["RIP", "0x" + (event?.rip ?? 0x1000).toString(16).toUpperCase()],
                  ["RAX", String(event?.rax ?? 5)],
                  ["RBX", String(event?.rbx ?? 3)],
                  ["CACHE", event?.cache ?? "—"],
                ]
              ).map(([k, v]) => (
                <div key={k}>
                  <small>{k}</small>
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
            <div className="dc-divider" />
            <div className="dc-small-title">IN-FLIGHT MICRO-OPERATIONS</div>
            <div className="dc-queue">
              {event?.queue.length ? (
                event.queue.map((q, i) => (
                  <div key={i}>
                    <Activity size={13} />
                    <code>{q}</code>
                  </div>
                ))
              ) : (
                <span>No µops displayed at this event.</span>
              )}
            </div>
            <div className="dc-note">
              <Info size={15} /> This is a generic conceptual model. Real AMD, Intel and Arm processors differ
              in die layout, pipeline structure, caches and execution units.
            </div>
          </div>
        </aside>
      </div>
      <div className="dc-lower">
        <section className="dc-events">
          <div className="dc-section-title">
            <span>
              <Layers size={16} /> EXECUTION TIMELINE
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
              <BrainCircuit size={16} /> UNDERSTAND THIS STEP
            </span>
            <span>{event ? "EVENT " + step : "READY"}</span>
          </div>
          <div className="dc-explain-content">
            <span className="dc-eyebrow">
              {event ? unitInfo[event.unit].category : "SELECT AN EXPERIMENT"}
            </span>
            <h2>{event?.name ?? program.title}</h2>
            <p>
              {event?.description ??
                program.subtitle + " Press Play or Step to follow the microarchitecture one event at a time."}
            </p>
            <div className="dc-code" ref={codeList}>
              <div>
                INSTRUCTION STREAM <span>{program.codeLabel ?? "ILLUSTRATIVE ASSEMBLY"}</span>
              </div>
              {program.code.map((line, i) => (
                <code key={i} className={event?.line === i ? "current" : undefined}>
                  <span>{String(i + 1).padStart(2, "0")}</span>
                  {line}
                </code>
              ))}
            </div>
            <div className="dc-explain-tip">
              <ArrowRight size={16} /> Click any timeline event to jump to its state, or select a region on
              the silicon image to inspect its role.
            </div>
          </div>
        </section>
      </div>
      {!embedded && (
        <div className="dc-disclaimer">
          The photorealistic die image is AI-generated and does not represent a real product or a physically
          accurate floorplan. The overlay maps functional blocks conceptually. Timing, memory behavior,
          execution paths and instruction states are teaching examples, not measurements of actual hardware.
        </div>
      )}
    </div>
  );
}
