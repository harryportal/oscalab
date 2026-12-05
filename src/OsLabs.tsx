import { useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  Check,
  ChevronDown,
  CircleHelp,
  Code2,
  Cpu,
  Layers,
  MemoryStick,
  Settings2,
  Sparkles,
  Terminal,
} from "lucide-react";
import { LabHeader, Playback } from "./ui";

const processes = [
  { id: "P1", burst: 7, color: "#6e8fff" },
  { id: "P2", burst: 4, color: "#45d5ae" },
  { id: "P3", burst: 5, color: "#f5b65c" },
];
type Slot = { pid: number; remaining: number };
function makeSchedule(algorithm: string, quantum: number): Slot[] {
  const left = processes.map((p) => p.burst),
    out: Slot[] = [];
  if (algorithm === "Round Robin") {
    let i = 0;
    while (left.some((v) => v > 0)) {
      if (left[i] > 0) {
        for (let t = 0; t < Math.min(quantum, left[i]); t++) {
          left[i]--;
          out.push({ pid: i, remaining: left[i] });
        }
      }
      i = (i + 1) % left.length;
    }
  } else {
    const order = algorithm === "Shortest Job First" ? [1, 2, 0] : [0, 1, 2];
    for (const i of order)
      while (left[i] > 0) {
        left[i]--;
        out.push({ pid: i, remaining: left[i] });
      }
  }
  return out;
}
function Scheduling() {
  const [algorithm, setAlgorithm] = useState("Round Robin"),
    [quantum, setQuantum] = useState(2),
    [tick, setTick] = useState(0);
  const schedule = useMemo(() => makeSchedule(algorithm, quantum), [algorithm, quantum]);
  const elapsed = schedule.slice(0, tick);
  const used = processes.map((_, i) => elapsed.filter((s) => s.pid === i).length);
  const active = tick < schedule.length ? schedule[tick].pid : null;
  const switches = elapsed.reduce((n, s, i) => n + (i > 0 && elapsed[i - 1].pid !== s.pid ? 1 : 0), 0);
  return (
    <>
      <LabHeader
        eyebrow={
          <>
            VIRTUALIZATION <span>/</span> CHAPTER 7
          </>
        }
        title="CPU Scheduling"
        description="One CPU. Three processes. Who gets to run, and for how long?"
        status={{ label: "LIVE SIMULATION", tone: "live" }}
      />
      <div className="lab-layout">
        <div className="main-panel">
          <div className="panel-title">
            <span>
              <Cpu size={17} /> CPU EXECUTION
            </span>
            <span className="mono dim">
              {tick} / {schedule.length} ms
            </span>
          </div>
          <div className="cpu-visual">
            <div className="chip">
              <Cpu size={38} />
              <small>CPU CORE 0</small>
            </div>
            <div className="cpu-detail">
              <div className="tiny">CURRENTLY {active === null ? "IDLE" : "RUNNING"}</div>
              <strong style={{ color: active === null ? "#7b8298" : processes[active].color }}>
                {active === null ? "—" : processes[active].id}
              </strong>
              <span>{active === null ? "All processes completed" : "Executing process instructions"}</span>
            </div>
            <div className="pulse-bars">
              {Array.from({ length: 13 }, (_, i) => (
                <i
                  key={i}
                  style={{
                    height: active === null ? 5 : 8 + ((i * 17) % 39),
                    opacity: active === null ? 0.25 : 1,
                  }}
                />
              ))}
            </div>
          </div>
          <div className="section-label">
            EXECUTION TIMELINE <span>Each cell = 1ms</span>
          </div>
          <div className="timeline">
            {processes.map((p, i) => (
              <div className="timeline-row" key={p.id}>
                <span style={{ color: p.color }}>{p.id}</span>
                <div className="cells">
                  {schedule.map((slot, j) => (
                    <div
                      key={j}
                      title={`t=${j} ms: ${processes[slot.pid].id}`}
                      className={"cell " + (j === tick ? "cursor" : "")}
                      style={{
                        background: j < tick && slot.pid === i ? p.color : undefined,
                        opacity: j < tick && slot.pid !== i ? 0.22 : 1,
                      }}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="time-scale">
            <span>0 ms</span>
            <span>{schedule.length} ms</span>
          </div>
          <Playback position={tick} max={schedule.length} onChange={setTick} unit="Millisecond" />
        </div>
        <div className="side-stack">
          <div className="panel">
            <div className="panel-title">
              <span>
                <Settings2 size={16} /> CONFIGURATION
              </span>
            </div>
            <label className="field-label">Scheduling algorithm</label>
            <select
              value={algorithm}
              onChange={(e) => {
                setAlgorithm(e.target.value);
                setTick(0);
              }}
            >
              <option>Round Robin</option>
              <option>First Come First Served</option>
              <option>Shortest Job First</option>
            </select>
            <label className="field-label">
              Time quantum <b>{quantum} ms</b>
            </label>
            <input
              aria-label="Time quantum"
              type="range"
              min="1"
              max="6"
              value={quantum}
              disabled={algorithm !== "Round Robin"}
              onChange={(e) => {
                setQuantum(Number(e.target.value));
                setTick(0);
              }}
            />
            <div className="range-label">
              <span>1ms</span>
              <span>6ms</span>
            </div>
            <div className="divider" />
            <div className="field-label">PROCESS WORKLOAD</div>
            {processes.map((p, i) => (
              <div className="process-row" key={p.id}>
                <span className="proc-dot" style={{ background: p.color }} />
                {p.id}
                <span>
                  {p.burst - used[i]} / {p.burst} ms left
                </span>
              </div>
            ))}
          </div>
          <div className="panel">
            <div className="panel-title">
              <span>
                <Activity size={16} /> METRICS
              </span>
            </div>
            <div className="metric">
              <span>Elapsed time</span>
              <b>{tick} ms</b>
            </div>
            <div className="metric">
              <span>Context switches*</span>
              <b>{switches}</b>
            </div>
            <div className="metric">
              <span>CPU utilization</span>
              <b>{tick === 0 ? "—" : "100%"}</b>
            </div>
            <div className="footnote">*Process-to-process transitions; switch overhead is not modeled.</div>
          </div>
        </div>
      </div>
      <Explainer
        title="What's happening?"
        text={
          tick === 0
            ? "All three processes arrive at t = 0. Step forward to watch the scheduler assign the CPU."
            : tick === schedule.length
              ? "All processes have finished. Change the algorithm or quantum and compare the execution order."
              : `${processes[active!].id} is next to run at t = ${tick} ms. ${algorithm === "Round Robin" ? "Round Robin cycles through ready processes, giving each up to one time quantum." : algorithm === "Shortest Job First" ? "Shortest Job First selects the shortest available job." : "FCFS runs jobs in arrival order until they finish."}`
        }
        takeaway="Try a 1ms quantum, then 6ms. How does the number of context switches change?"
      />
    </>
  );
}
const steps = [
  {
    thread: 0,
    op: "LOAD counter → r1",
    registers: [0, null],
    counter: 0,
    note: "Thread 1 reads the shared value (0) into its own register.",
  },
  {
    thread: 1,
    op: "LOAD counter → r2",
    registers: [0, 0],
    counter: 0,
    note: "The OS switches to Thread 2, which also reads 0.",
  },
  {
    thread: 0,
    op: "ADD r1, 1",
    registers: [1, 0],
    counter: 0,
    note: "Thread 1 increments its private register. Shared memory is unchanged.",
  },
  {
    thread: 1,
    op: "ADD r2, 1",
    registers: [1, 1],
    counter: 0,
    note: "Thread 2 independently increments its own register.",
  },
  {
    thread: 0,
    op: "STORE r1 → counter",
    registers: [1, 1],
    counter: 1,
    note: "Thread 1 stores 1 into shared memory.",
  },
  {
    thread: 1,
    op: "STORE r2 → counter",
    registers: [1, 1],
    counter: 1,
    note: "Thread 2 stores 1 again, overwriting the result. One update is lost!",
  },
];
function Race() {
  const [tick, setTick] = useState(0);
  const state = tick ? steps[tick - 1] : null;
  return (
    <>
      <LabHeader
        eyebrow={
          <>
            CONCURRENCY <span>/</span> CHAPTER 26
          </>
        }
        title="Race Conditions"
        description="Two threads. One shared counter. A surprising result."
        status={{ label: "LIVE SIMULATION", tone: "live" }}
      />
      <div className="lab-layout">
        <div className="main-panel">
          <div className="panel-title">
            <span>
              <Code2 size={17} /> INSTRUCTION INTERLEAVING
            </span>
            <span className="mono dim">STEP {tick} / 6</span>
          </div>
          <div className="thread-grid">
            {[0, 1].map((i) => (
              <div className={"thread-card " + (state?.thread === i ? "thread-active" : "")} key={i}>
                <div className="thread-top">
                  <span className="proc-dot" style={{ background: i ? "#45d5ae" : "#6e8fff" }} /> THREAD{" "}
                  {i + 1} {state?.thread === i && <span className="running">EXECUTING</span>}
                </div>
                <div className="register">
                  r{i + 1} <strong>{state?.registers[i] ?? "—"}</strong>
                </div>
                <code>counter++;</code>
              </div>
            ))}
          </div>
          <div className="shared-box">
            <div className="tiny">SHARED MEMORY</div>
            <div>
              counter <strong>{state?.counter ?? 0}</strong>
            </div>
            <small>
              Expected after both increments: <b>2</b>
            </small>
          </div>
          <div className="section-label">
            INSTRUCTION TRACE <span>Step or press →</span>
          </div>
          <div className="trace">
            {steps.map((s, i) => (
              <div className={"trace-line " + (i < tick ? "done" : "") + (i === tick ? " next" : "")} key={i}>
                <span>{i < tick ? <Check size={13} /> : String(i + 1).padStart(2, "0")}</span>
                <b style={{ color: s.thread ? "#45d5ae" : "#6e8fff" }}>T{s.thread + 1}</b>
                <code>{s.op}</code>
                {i === 1 && <em>CONTEXT SWITCH</em>}
              </div>
            ))}
          </div>
          <Playback position={tick} max={steps.length} onChange={setTick} unit="Instruction" speedMs={900} />
        </div>
        <div className="side-stack">
          <div className="panel">
            <div className="panel-title">
              <span>
                <Terminal size={16} /> SOURCE CODE
              </span>
            </div>
            <pre className="code">
              <span>// Shared by both threads</span>
              {"\n"}int counter = 0;{"\n\n"}
              <span>// Thread 1 and Thread 2</span>
              {"\n"}counter++;
            </pre>
            <div className="divider" />
            <p className="aside-copy">
              The increment looks like one operation in C++, but this simplified execution model breaks it
              into load, add, and store instructions.
            </p>
          </div>
          <div className="panel">
            <div className="panel-title">
              <span>
                <CircleHelp size={16} /> THE PROBLEM
              </span>
            </div>
            <p className="aside-copy">
              The two threads can both read the old value before either stores a new one. Without
              synchronization, the final value depends on the interleaving.
            </p>
            <div className={"result " + (tick === 6 ? "bad" : "")}>
              {tick === 6
                ? "⚠ Lost update: actual 1, expected 2"
                : "Execute all six steps to reveal the bug."}
            </div>
          </div>
        </div>
      </div>
      <Explainer
        title="What's happening?"
        text={state?.note ?? "Both threads are ready. Each intends to increment the same shared counter."}
        takeaway="Try explaining why a mutex around the entire read-modify-write operation prevents this race."
      />
    </>
  );
}
const mapping = [2, 0, 3, 1];
function Memory() {
  const [address, setAddress] = useState(150);
  const [showBinary, setShowBinary] = useState(false);
  const vpn = Math.floor(address / 64),
    offset = address % 64,
    pfn = mapping[vpn],
    physical = pfn * 64 + offset;
  const binary = (n: number) => n.toString(2).padStart(8, "0");
  return (
    <>
      <LabHeader
        eyebrow={
          <>
            VIRTUALIZATION <span>/</span> CHAPTERS 15–18
          </>
        }
        title="Address Translation"
        description="How does a virtual address find its way into physical RAM?"
        status={{ label: "LIVE SIMULATION", tone: "live" }}
      />
      <div className="lab-layout">
        <div className="main-panel">
          <div className="panel-title">
            <span>
              <MemoryStick size={17} /> ADDRESS TRANSLATION
            </span>
            <span className="mono dim">8-BIT TOY SYSTEM</span>
          </div>
          <div className="address-control">
            <div>
              <span className="tiny">VIRTUAL ADDRESS</span>
              <strong>{showBinary ? binary(address) : address}</strong>
            </div>
            <button onClick={() => setShowBinary((v) => !v)}>
              {showBinary ? "Decimal" : "Binary"} <ChevronDown size={14} />
            </button>
          </div>
          <input
            aria-label="Virtual address"
            type="range"
            min="0"
            max="255"
            value={address}
            onChange={(e) => setAddress(Number(e.target.value))}
          />
          <div className="range-label">
            <span>0</span>
            <span>255</span>
          </div>
          <div className="split-address">
            <div>
              <span>VIRTUAL PAGE NUMBER</span>
              <strong>{vpn}</strong>
              <small>Upper 2 bits</small>
            </div>
            <div>
              <span>PAGE OFFSET</span>
              <strong>{offset}</strong>
              <small>Lower 6 bits</small>
            </div>
          </div>
          <div className="flow-arrow">
            <ArrowRight size={18} /> PAGE TABLE LOOKUP <ArrowRight size={18} />
          </div>
          <div className="section-label">
            PAGE TABLE <span>VPN → PFN</span>
          </div>
          <div className="page-table">
            {mapping.map((frame, i) => (
              <div key={i} className={"page-row " + (vpn === i ? "selected" : "")}>
                <span>Virtual page {i}</span>
                <ArrowRight size={15} />
                <b>Physical frame {frame}</b>
                {vpn === i && <span className="mapped">MATCH</span>}
              </div>
            ))}
          </div>
          <div className="physical">
            <div className="tiny">PHYSICAL ADDRESS</div>
            <strong>{showBinary ? binary(physical) : physical}</strong>
            <span>
              Frame {pfn} × 64 + offset {offset} = {physical}
            </span>
          </div>
        </div>
        <div className="side-stack">
          <div className="panel">
            <div className="panel-title">
              <span>
                <Settings2 size={16} /> SYSTEM CONFIGURATION
              </span>
            </div>
            <div className="metric">
              <span>Virtual address width</span>
              <b>8 bits</b>
            </div>
            <div className="metric">
              <span>Page size</span>
              <b>64 bytes</b>
            </div>
            <div className="metric">
              <span>Virtual pages</span>
              <b>4</b>
            </div>
            <div className="metric">
              <span>Physical frames</span>
              <b>4</b>
            </div>
            <div className="divider" />
            <p className="aside-copy">
              This is an intentionally small, fully mapped example. Real systems have much larger address
              spaces, page-table hierarchies, TLBs, and page faults.
            </p>
          </div>
          <div className="panel">
            <div className="panel-title">
              <span>
                <Layers size={16} /> PHYSICAL FRAMES
              </span>
            </div>
            {[0, 1, 2, 3].map((f) => (
              <div className={"frame " + (pfn === f ? "frame-active" : "")} key={f}>
                <span>Frame {f}</span>
                <div className="frame-fill" />
                <span>{pfn === f ? "← selected" : "64 bytes"}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <Explainer
        title="What's happening?"
        text={`Virtual address ${address} splits into page ${vpn} and offset ${offset}. The page table maps virtual page ${vpn} to physical frame ${pfn}. The offset stays the same, giving physical address ${physical}.`}
        takeaway="Move the address across a page boundary (63 → 64). Notice how the offset resets and the physical frame changes."
      />
    </>
  );
}
function Explainer({ title, text, takeaway }: { title: string; text: string; takeaway: string }) {
  return (
    <div className="explain">
      <div className="explain-icon">
        <Sparkles size={19} />
      </div>
      <div>
        <h3>{title}</h3>
        <p>{text}</p>
        <div className="challenge">
          <b>TRY THIS</b> {takeaway}
        </div>
      </div>
    </div>
  );
}
export { Scheduling, Race, Memory as SimpleTranslation };

