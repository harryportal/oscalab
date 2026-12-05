import React, { useMemo, useState } from "react";
import { Cpu, Play, SkipForward, RotateCcw, MemoryStick, Activity, Info } from "lucide-react";
import "./cpu-lab.css";
type Op = {
  phase: string;
  thread: string;
  mode: "user" | "kernel";
  pc: number;
  ax: number;
  bx: number;
  sp: number;
  cache: string;
  ram: string;
  bus: string;
  note: string;
  highlight: string;
  event: string;
};
const mk = (
  phase: string,
  thread: string,
  mode: "user" | "kernel",
  pc: number,
  ax: number,
  bx: number,
  sp: number,
  cache: string,
  ram: string,
  bus: string,
  note: string,
  highlight: string,
  event: string,
): Op => ({ phase, thread, mode, pc, ax, bx, sp, cache, ram, bus, note, highlight, event });
const programs: { [key: string]: { name: string; desc: string; steps: Op[] } } = {
  memory: {
    name: "Load from memory",
    desc: "Instruction fetch → decode → cache lookup → RAM → register writeback.",
    steps: [
      mk(
        "Fetch",
        "T1",
        "user",
        0x1000,
        0,
        0,
        0x7ff0,
        "L1 I-cache hit",
        "0x2000 = 42",
        "Instruction bytes → decoder",
        "The instruction pointer selects LOAD RAX, [0x2000]. The instruction is fetched from the instruction cache.",
        "fetch",
        "FETCH",
      ),
      mk(
        "Decode",
        "T1",
        "user",
        0x1000,
        0,
        0,
        0x7ff0,
        "L1 I-cache hit",
        "0x2000 = 42",
        "Decoder → load unit",
        "The decoder identifies a load and its effective address. This toy model skips address translation details.",
        "decode",
        "DECODE",
      ),
      mk(
        "L1 lookup",
        "T1",
        "user",
        0x1000,
        0,
        0,
        0x7ff0,
        "L1 D-cache miss",
        "0x2000 = 42",
        "Core → L1 D-cache",
        "The load probes L1 data cache. The requested cache line is not present.",
        "l1",
        "CACHE MISS",
      ),
      mk(
        "L2 lookup",
        "T1",
        "user",
        0x1000,
        0,
        0,
        0x7ff0,
        "L2 miss",
        "0x2000 = 42",
        "L1 → L2",
        "L2 also misses. A real CPU may probe additional cache levels and coordinate coherence.",
        "l2",
        "CACHE MISS",
      ),
      mk(
        "Memory request",
        "T1",
        "user",
        0x1000,
        0,
        0,
        0x7ff0,
        "Miss outstanding",
        "0x2000 = 42",
        "Memory controller → DRAM",
        "The memory controller requests the relevant DRAM cache line. The core may execute independent instructions while waiting.",
        "ram",
        "DRAM READ",
      ),
      mk(
        "Fill caches",
        "T1",
        "user",
        0x1000,
        0,
        0,
        0x7ff0,
        "L2 + L1 filled",
        "0x2000 = 42",
        "DRAM → cache hierarchy",
        "The returned line fills caches in this simplified inclusive teaching model.",
        "l1",
        "CACHE FILL",
      ),
      mk(
        "Retire load",
        "T1",
        "user",
        0x1004,
        42,
        0,
        0x7ff0,
        "L1 D-cache hit",
        "0x2000 = 42",
        "Load unit → RAX",
        "The load writes 42 to RAX and the instruction retires. Real CPUs can execute out of order.",
        "registers",
        "RETIRE",
      ),
    ],
  },
  switch: {
    name: "Timer interrupt & context switch",
    desc: "Hardware timer → interrupt entry → kernel saves state → scheduler → restore.",
    steps: [
      mk(
        "Execute",
        "T1",
        "user",
        0x1000,
        7,
        2,
        0x7ff0,
        "Warm",
        "T1 stack active",
        "Execution unit",
        "T1 is executing in user mode. Registers hold its live architectural state.",
        "core",
        "USER CODE",
      ),
      mk(
        "Timer fires",
        "T1",
        "user",
        0x1004,
        7,
        2,
        0x7ff0,
        "Warm",
        "Interrupt pending",
        "Timer → interrupt controller",
        "A timer interrupt becomes pending. Exact delivery depends on architecture and interrupt masking.",
        "interrupt",
        "IRQ",
      ),
      mk(
        "Interrupt entry",
        "T1",
        "kernel",
        0x8000,
        7,
        2,
        0x9ff0,
        "Warm",
        "Kernel stack active",
        "Interrupt vector → kernel handler",
        "The CPU enters privileged mode and transfers control to an interrupt handler. Hardware saves architecture-specific return state.",
        "kernel",
        "TRAP",
      ),
      mk(
        "Save context",
        "T1",
        "kernel",
        0x8010,
        7,
        2,
        0x9fe0,
        "Warm",
        "T1 saved: PC=0x1004, AX=7",
        "Registers → T1 kernel stack",
        "The kernel saves the additional registers needed to resume T1 later.",
        "registers",
        "SAVE",
      ),
      mk(
        "Schedule",
        "T1",
        "kernel",
        0x8020,
        7,
        2,
        0x9fe0,
        "Warm",
        "T1 READY, T2 RUNNING",
        "Run queue → scheduler",
        "The scheduler selects T2 from the ready queue. A scheduling decision is separate from the hardware interrupt.",
        "scheduler",
        "SCHEDULE",
      ),
      mk(
        "Switch address space",
        "T2",
        "kernel",
        0x8030,
        3,
        9,
        0xafe0,
        "TLB state may change",
        "T2 address space active",
        "MMU / page-table root",
        "The kernel switches the relevant process context. Depending on architecture, TLB entries may be retained or invalidated.",
        "mmu",
        "SWITCH",
      ),
      mk(
        "Restore context",
        "T2",
        "kernel",
        0x8040,
        3,
        9,
        0xafe0,
        "Warm",
        "T2 saved state restored",
        "T2 kernel stack → registers",
        "Saved T2 registers and return state are restored.",
        "registers",
        "RESTORE",
      ),
      mk(
        "Return to user",
        "T2",
        "user",
        0x2000,
        3,
        9,
        0x6ff0,
        "Warm",
        "T2 user stack active",
        "Interrupt return → user code",
        "An interrupt-return instruction resumes T2 in user mode at its saved instruction pointer.",
        "core",
        "RESUME",
      ),
    ],
  },
  pipeline: {
    name: "Instruction pipeline",
    desc: "Follow an arithmetic instruction through conceptual CPU stages.",
    steps: [
      mk(
        "Fetch",
        "T1",
        "user",
        0x1000,
        5,
        3,
        0x7ff0,
        "I-cache hit",
        "—",
        "I-cache → fetch",
        "Fetch ADD RAX, RBX at the current instruction pointer.",
        "fetch",
        "FETCH",
      ),
      mk(
        "Decode",
        "T1",
        "user",
        0x1000,
        5,
        3,
        0x7ff0,
        "I-cache hit",
        "—",
        "Decoder → µops",
        "Decode the instruction and identify source and destination registers.",
        "decode",
        "DECODE",
      ),
      mk(
        "Read operands",
        "T1",
        "user",
        0x1000,
        5,
        3,
        0x7ff0,
        "I-cache hit",
        "—",
        "Register file → execution unit",
        "Read architectural operands: RAX=5 and RBX=3.",
        "registers",
        "OPERANDS",
      ),
      mk(
        "Execute",
        "T1",
        "user",
        0x1000,
        5,
        3,
        0x7ff0,
        "I-cache hit",
        "—",
        "ALU computes 5 + 3 = 8",
        "The arithmetic logic unit computes the sum.",
        "alu",
        "EXECUTE",
      ),
      mk(
        "Retire",
        "T1",
        "user",
        0x1004,
        8,
        3,
        0x7ff0,
        "I-cache hit",
        "—",
        "Result → RAX",
        "Commit the result and advance the instruction pointer.",
        "registers",
        "RETIRE",
      ),
    ],
  },
};
const blocks = [
  { id: "fetch", name: "Instruction Fetch", sub: "PC + I-cache" },
  { id: "decode", name: "Decode / µops", sub: "Instruction decoder" },
  { id: "registers", name: "Register File", sub: "RAX · RBX · RIP · RSP" },
  { id: "alu", name: "Execution / ALU", sub: "Integer arithmetic" },
  { id: "l1", name: "L1 Data Cache", sub: "Small · low latency" },
  { id: "l2", name: "L2 / LLC", sub: "Larger · higher latency" },
  { id: "mmu", name: "MMU / TLB", sub: "Address translation" },
  { id: "interrupt", name: "Interrupt Control", sub: "IRQ / vector delivery" },
];
export default function CpuLab({
  onMachineEvent,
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
} = {}) {
  const [scenario, setScenario] = useState("switch");
  const [step, setStep] = useState(0);
  const [detail, setDetail] = useState<string | null>(null);
  const program = programs[scenario];
  const complete = step >= program.steps.length;
  const shown = step === 0 ? null : program.steps[step - 1];
  const focus = shown?.highlight ?? "core";
  React.useEffect(() => {
    onMachineEvent?.({
      scenario,
      step,
      phase: shown?.phase ?? "Ready",
      focus,
      thread: shown?.thread ?? "T1",
      mode: shown?.mode ?? "user",
      bus: shown?.bus ?? "Idle",
    });
  }, [scenario, step, onMachineEvent]);
  const advance = () => setStep((s) => Math.min(program.steps.length, s + 1));
  const reset = () => setStep(0);
  const progress = (step / program.steps.length) * 100;
  const code = useMemo(
    () =>
      scenario === "switch"
        ? [
            "T1: mov rax, 7",
            "T1: add rax, rbx",
            "; timer interrupt",
            "; kernel saves T1",
            "; scheduler selects T2",
            "T2: resume at 0x2000",
          ]
        : scenario === "memory"
          ? ["mov rax, [0x2000]", "; load misses L1 and L2", "; DRAM supplies cache line", "; rax = 42"]
          : ["mov rax, 5", "mov rbx, 3", "add rax, rbx", "; rax = 8"],
    [scenario],
  );
  return (
    <div className="cpu-lab">
      <div className="eyebrow">MICROARCHITECTURE / INTERACTIVE CPU EXPLORER</div>
      <h1>Inside the processor.</h1>
      <p className="cpu-lead">
        Step through execution from the CPU's perspective. Inspect registers, caches, memory traffic,
        interrupts and privileged execution.
      </p>
      <div className="cpu-toolbar">
        <label>
          EXPERIMENT{" "}
          <select
            value={scenario}
            onChange={(e) => {
              setScenario(e.target.value);
              setStep(0);
              setDetail(null);
            }}
          >
            {Object.entries(programs).map(([key, p]) => (
              <option value={key} key={key}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <div className="cpu-progress">
          <span>
            {step} / {program.steps.length} events
          </span>
          <div>
            <i style={{ width: `${progress}%` }} />
          </div>
        </div>
        <button className="cpu-primary" onClick={advance} disabled={complete}>
          <SkipForward size={15} /> Step
        </button>
        <button onClick={() => setStep(program.steps.length)} disabled={complete}>
          <Play size={15} /> Finish
        </button>
        <button onClick={reset} aria-label="Reset">
          <RotateCcw size={15} />
        </button>
      </div>
      <div className="cpu-grid">
        <section className="cpu-silicon">
          <div className="cpu-section-head">
            <span>
              <Cpu size={16} /> PROCESSOR DIE / CONCEPTUAL FLOORPLAN
            </span>
            <span className="cpu-live">{complete ? "FINISHED" : "PAUSED"}</span>
          </div>
          <div className="cpu-die">
            <div className="cpu-die-head">
              <span>
                CORE 0 <small>SIMULATED</small>
              </span>
              <span className={shown?.mode === "kernel" ? "cpu-kernel" : "cpu-user"}>
                {shown?.mode === "kernel" ? "RING 0 · KERNEL" : "RING 3 · USER"}
              </span>
            </div>
            <div className="cpu-core-grid">
              {blocks.map((b) => (
                <button
                  key={b.id}
                  onClick={() => setDetail(detail === b.id ? null : b.id)}
                  className={
                    "cpu-block " + (focus === b.id ? "lit" : "") + (detail === b.id ? " selected" : "")
                  }
                >
                  <strong>{b.name}</strong>
                  <small>{b.sub}</small>
                  {focus === b.id && <span className="cpu-blink" />}
                </button>
              ))}
            </div>
            <div className="cpu-interconnect">
              <span>ON-DIE INTERCONNECT</span>
              <div className={step > 0 ? "cpu-traffic" : ""} />
            </div>
            <div className="cpu-bottom">
              <div className={focus === "scheduler" ? "lit" : ""}>
                OS SCHEDULER <small>software / kernel</small>
              </div>
              <div className={focus === "kernel" ? "lit" : ""}>
                PRIVILEGE CONTROL <small>hardware + OS</small>
              </div>
            </div>
          </div>
          <div className="cpu-external">
            <div className={focus === "ram" ? "lit" : ""}>
              <MemoryStick size={21} />
              <strong>DRAM</strong>
              <small>System memory</small>
            </div>
            <div>
              <Activity size={21} />
              <strong>Memory Controller</strong>
              <small>On CPU package in many systems</small>
            </div>
          </div>
          <div className="cpu-model-note">
            <Info size={15} /> Educational block diagram, not an actual die photograph or cycle-accurate x86
            simulator. Components and timing vary by processor.
          </div>
        </section>
        <aside className="cpu-inspect">
          <div className="cpu-section-head">
            LIVE STATE <span>{shown?.thread ?? "T1"}</span>
          </div>
          <div className="cpu-state-grid">
            {[
              ["RIP", shown?.pc ?? program.steps[0].pc],
              ["RAX", shown?.ax ?? program.steps[0].ax],
              ["RBX", shown?.bx ?? program.steps[0].bx],
              ["RSP", shown?.sp ?? program.steps[0].sp],
            ].map(([name, val]) => (
              <div key={name}>
                <small>{name}</small>
                <strong>
                  {name === "RIP" || name === "RSP" ? "0x" + Number(val).toString(16).toUpperCase() : val}
                </strong>
              </div>
            ))}
          </div>
          <div className="cpu-state-row">
            <span>Running thread</span>
            <strong>{shown?.thread ?? "T1"}</strong>
          </div>
          <div className="cpu-state-row">
            <span>Privilege</span>
            <strong>{shown?.mode ?? "user"}</strong>
          </div>
          <div className="cpu-state-row">
            <span>Cache</span>
            <strong>{shown?.cache ?? "—"}</strong>
          </div>
          <div className="cpu-state-row">
            <span>Memory</span>
            <strong>{shown?.ram ?? "—"}</strong>
          </div>
          <div className="cpu-inspect-title">PROGRAM / PSEUDOCODE</div>
          <pre>
            {code.map((line, i) => (
              <div key={i}>
                {String(i + 1).padStart(2, "0")} {line}
              </div>
            ))}
          </pre>
          <div className="cpu-inspect-title">EVENT TRACE</div>
          <div className="cpu-trace">
            {program.steps.map((s, i) => (
              <button
                key={i}
                className={i === step - 1 ? "current" : i < step ? "past" : ""}
                onClick={() => setStep(i + 1)}
              >
                <span>{String(i + 1).padStart(2, "0")}</span>
                <b>{s.event}</b>
                <small>{s.phase}</small>
              </button>
            ))}
          </div>
        </aside>
      </div>
      <div className="cpu-explain">
        <div>
          <span>WHAT'S HAPPENING?</span>
          <h2>{shown ? shown.phase : "Ready to execute"}</h2>
          <p>
            {shown ? shown.note : `${program.desc} Press Step to advance one conceptual event at a time.`}
          </p>
          {shown && (
            <div className="cpu-bus">
              <b>Data / control path</b>
              <span>{shown.bus}</span>
            </div>
          )}
        </div>
        <div className="cpu-lesson">
          <strong>{detail ? blocks.find((b) => b.id === detail)?.name : "Explore the die"}</strong>
          <p>
            {detail
              ? (
                  {
                    fetch:
                      "Fetch retrieves instruction bytes using the instruction pointer; real CPUs use prediction and buffering.",
                    decode:
                      "The decoder translates machine instructions into operations the execution engine can process.",
                    registers:
                      "Architectural registers hold a thread’s current machine state; the OS preserves them across context switches.",
                    alu: "Arithmetic execution units perform operations on register values.",
                    l1: "L1 data cache keeps frequently used cache lines close to execution units.",
                    l2: "Lower cache levels reduce the need to access much slower DRAM.",
                    mmu: "The memory management unit translates virtual addresses, often using a translation lookaside buffer.",
                    interrupt:
                      "Interrupt delivery redirects execution to a handler, typically in privileged kernel code.",
                  } as Record<string, string>
                )[detail]
              : "Click a functional block on the CPU to learn what it does. Use the event trace to jump to any execution step."}
          </p>
        </div>
      </div>
    </div>
  );
}
