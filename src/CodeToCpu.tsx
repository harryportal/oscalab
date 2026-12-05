import { useEffect, useMemo, useRef, useState } from "react";
import { Code2, Cpu, FileCode, Play, RefreshCw, RotateCcw, Terminal } from "lucide-react";
import UnifiedCpu from "./UnifiedCpu";
import DeepCpu from "./DeepCpu";
import ErrorBoundary from "./ErrorBoundary";
import {
  EmptyState,
  Field,
  LabActiveContext,
  LabHeader,
  ModelNotes,
  Panel,
  Playback,
  useBackendStatus,
  useLabActive,
} from "./ui";
import { changedKeys } from "./ui-logic";
import { traceToCpuProgram } from "./trace-to-cpu";

const BACKEND = "http://127.0.0.1:8765";

type Frame = { step: number; rip: string; instruction: string; registers: Record<string, string> };
type MicroEntry = {
  step: number;
  instruction: string;
  unit: string;
  latency: number;
  fetch: number;
  decode: number;
  rename: number;
  issue: number;
  complete: number;
  retire: number;
  robSlot: number;
};
type Trace = {
  microarchitecture?: { model: string; entries: MicroEntry[]; assumptions: string[] };
  assembly: { address: string; instruction: string }[];
  trace: Frame[];
  diagnostics?: string;
  truncated?: boolean;
  compiler?: string;
  error?: string;
};
const PROGRAM = `#include <cstdint>

int main() {
    volatile int data[4] = {3, 7, 11, 13};
    int sum = 0;
    for (int i = 0; i < 4; ++i) sum += data[i];
    return sum == 34 ? 0 : 1;
}`;
const DEFAULT = `int compute(int a, int b, int c) {
    int x = a * b;
    int y = c + 10;
    return x + y;
}`;
const MICRO_COLUMNS = [
  "#",
  "Instruction",
  "Unit",
  "Fetch",
  "Decode",
  "Rename",
  "Issue",
  "Complete",
  "Retire",
  "ROB",
];

export default function CodeToCpu() {
  const [mode, setMode] = useState<"function" | "program">("function");
  const [source, setSource] = useState(DEFAULT),
    [a, setA] = useState(3),
    [b, setB] = useState(7),
    [c, setC] = useState(5),
    [optimization, setOptimization] = useState("0");
  const [trace, setTrace] = useState<Trace | null>(null),
    [step, setStep] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [tab, setTab] = useState<"trace" | "die" | "cpu">("trace");
  const labActive = useLabActive();
  const dieProgram = useMemo(() => (trace ? traceToCpuProgram(trace.trace) : undefined), [trace]);
  const backend = useBackendStatus(`${BACKEND}/api/health`);
  const asmList = useRef<HTMLDivElement>(null);
  const run = async () => {
    setBusy(true);
    setError("");
    setTrace(null);
    setStep(0);
    try {
      const response = await fetch(`${BACKEND}/api/trace`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source, a, b, c, optimization, mode }),
      });
      const result: Trace = await response.json();
      if (!response.ok || result.error)
        throw new Error(
          result.diagnostics
            ? `${result.error}\n${result.diagnostics}`
            : result.error || "Backend request failed",
        );
      setTrace(result);
      setTab("trace");
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(
        e instanceof TypeError
          ? `Cannot reach the backend at ${BACKEND}.\nStart it with ./start.sh (or python3 backend/server.py), then try again.`
          : message,
      );
      void backend.recheck();
    } finally {
      setBusy(false);
    }
  };
  const restore = (nextMode = mode) => {
    setSource(nextMode === "function" ? DEFAULT : PROGRAM);
    setA(3);
    setB(7);
    setC(5);
    setOptimization("0");
    setTrace(null);
    setStep(0);
    setError("");
  };
  const frames = trace?.trace ?? [],
    max = Math.max(0, frames.length - 1),
    frame = frames[Math.min(step, max)];
  const changed = changedKeys(frame?.registers, step > 0 ? frames[step - 1]?.registers : undefined);
  changed.delete("rip");
  useEffect(() => {
    const list = asmList.current,
      current = list?.querySelector<HTMLElement>(".asm-line.current");
    if (list && current) list.scrollTop = current.offsetTop - list.clientHeight / 2;
  }, [frame?.rip, tab]);
  const statusLabel = {
    checking: "CHECKING BACKEND…",
    online: "BACKEND ONLINE",
    offline: "BACKEND OFFLINE",
  }[backend.status];
  return (
    <div style={{ display: "grid", gap: 18 }}>
      <LabHeader
        eyebrow="INSIDE THE CPU / REAL COMPILER + INSTRUCTION TRACING"
        title="C++ → x86-64 → CPU"
        description="Edit C++, compile with Clang, and step through the real instructions and architectural register states."
        status={{
          label: statusLabel,
          tone: backend.status,
          title: `Local tracing backend at ${BACKEND}`,
        }}
      />
      <div className={"workspace" + (trace && tab === "die" ? " workspace-focus" : "")}>
        <div className="workspace-side">
          <Panel title="C++ SOURCE" icon={<Code2 size={16} />} meta="CLANG++ / x86-64">
            <div className="segmented" role="tablist" aria-label="Program kind">
              {(
                [
                  ["function", "compute(a, b, c)"],
                  ["program", "Standalone main()"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={mode === id}
                  className={mode === id ? "selected" : ""}
                  onClick={() => {
                    setMode(id);
                    restore(id);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {mode === "program" && backend.info && !backend.info.standalone && (
              <p className="aside-copy" role="note">
                This backend traces with {backend.info.tracer}; standalone <code>main()</code> needs Linux
                x86-64. Use <code>compute()</code> here.
              </p>
            )}
            <textarea
              className="code-input"
              aria-label="C++ source"
              spellCheck={false}
              value={source}
              onChange={(e) => setSource(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !busy) {
                  e.preventDefault();
                  void run();
                }
              }}
              style={{ minHeight: 190 }}
            />
            <div className="field-row">
              {mode === "function" &&
                (
                  [
                    ["a", a, setA],
                    ["b", b, setB],
                    ["c", c, setC],
                  ] as const
                ).map(([name, value, set]) => (
                  <Field key={name} label={name}>
                    <input
                      type="number"
                      min={-10000}
                      max={10000}
                      value={value}
                      onChange={(e) => set(Number(e.target.value))}
                    />
                  </Field>
                ))}
              <Field label="Optimisation">
                <select value={optimization} onChange={(e) => setOptimization(e.target.value)}>
                  <option value="0">-O0</option>
                  <option value="1">-O1</option>
                  <option value="2">-O2</option>
                </select>
              </Field>
            </div>
            <div className="lab-actions">
              <button
                className="primary"
                disabled={busy}
                onClick={run}
                title="Compile and trace (⌘/Ctrl + Enter)"
              >
                <Play size={16} />
                {busy ? "Compiling…" : "Compile & trace"}
              </button>
              <button onClick={() => restore()}>
                <RotateCcw size={15} /> Restore example
              </button>
            </div>
            {backend.status === "offline" && !error && (
              <div className="alert" role="status">
                Backend not reachable. Start it with <code>./start.sh</code>, then{" "}
                <button className="link-button" onClick={() => void backend.recheck()}>
                  <RefreshCw size={12} /> check again
                </button>
              </div>
            )}
            {error && (
              <pre role="alert" className="alert">
                {error}
              </pre>
            )}
            <ModelNotes title="Requirements & safety">
              <p>
                Requires the local Python backend with Clang; macOS function mode uses Unicorn, Linux x86-64
                uses ptrace. The trace is limited to the selected function and stops at calls outside it.
              </p>
              <p>
                <strong>This executes native code and is not a sandbox.</strong> Only run code you trust and
                never expose the backend to a network.
              </p>
            </ModelNotes>
          </Panel>
        </div>
        <div className="workspace-main">
          {!trace ? (
            <EmptyState icon={<FileCode size={20} />}>
              {busy
                ? "Compiling and tracing…"
                : "Compile the program to see its real x86-64 instructions, step through register changes, and drive the simulated CPU."}
            </EmptyState>
          ) : (
            <>
              <div className="tabs" role="tablist" aria-label="Trace views">
                <button role="tab" aria-selected={tab === "trace"} onClick={() => setTab("trace")}>
                  Architectural trace
                </button>
                <button role="tab" aria-selected={tab === "die"} onClick={() => setTab("die")}>
                  Inside the CPU
                </button>
                <button role="tab" aria-selected={tab === "cpu"} onClick={() => setTab("cpu")}>
                  Cache &amp; multicore model
                </button>
                {tab === "die" && (
                  <button className="tabs-aside" onClick={() => setTab("trace")}>
                    <Code2 size={14} /> Edit source
                  </button>
                )}
              </div>
              <div
                role="tabpanel"
                hidden={tab !== "trace"}
                style={{ display: tab === "trace" ? "grid" : "none", gap: 14 }}
              >
                <Playback
                  position={Math.min(step, max)}
                  max={max}
                  onChange={setStep}
                  unit="Instruction"
                  speedMs={600}
                  keyboard={tab === "trace"}
                  sticky
                />
                <Panel
                  title="CPU ARCHITECTURAL STATE"
                  icon={<Cpu size={16} />}
                  meta={trace.truncated ? "TRACE LIMIT REACHED" : `${frames.length} CAPTURED STATES`}
                >
                  <div className="tiny">NEXT INSTRUCTION AT {frame?.rip ?? "—"}</div>
                  <div className="current-instruction">{frame?.instruction || "—"}</div>
                  <div className="register-grid">
                    {Object.entries(frame?.registers ?? {}).map(([key, value]) => (
                      <div key={key} className={"register-cell" + (changed.has(key) ? " changed" : "")}>
                        <span>{key.toUpperCase()}</span>
                        <code>{value}</code>
                      </div>
                    ))}
                  </div>
                </Panel>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit,minmax(min(440px,100%),1fr))",
                    gap: 14,
                  }}
                >
                  <Panel
                    title="REAL DISASSEMBLY"
                    icon={<Terminal size={16} />}
                    meta={`${trace.assembly.length} INSTRUCTIONS`}
                  >
                    <div className="asm-list" ref={asmList} style={{ position: "relative" }}>
                      {trace.assembly.map((ins) => (
                        <div
                          key={ins.address}
                          className={"asm-line" + (frame?.rip === ins.address ? " current" : "")}
                          aria-current={frame?.rip === ins.address ? "step" : undefined}
                        >
                          <code>{ins.address}</code>
                          <code>{ins.instruction}</code>
                        </div>
                      ))}
                    </div>
                  </Panel>
                  <Panel title="ILLUSTRATIVE PIPELINE TIMING" meta="NOT HARDWARE TELEMETRY">
                    <div className="data-table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            {MICRO_COLUMNS.map((x) => (
                              <th key={x}>{x}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {(trace.microarchitecture?.entries || [])
                            .slice(Math.max(0, step - 5), step + 6)
                            .map((x) => (
                              <tr key={x.step} className={x.step === step ? "row-current" : ""}>
                                {[
                                  x.step,
                                  x.instruction,
                                  x.unit,
                                  x.fetch,
                                  x.decode,
                                  x.rename,
                                  x.issue,
                                  x.complete,
                                  x.retire,
                                  x.robSlot,
                                ].map((v, i) => (
                                  <td key={i}>{v}</td>
                                ))}
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </Panel>
                </div>
                <ModelNotes>
                  <p>
                    Registers are architectural state from native Linux tracing or macOS x86-64 emulation,
                    shown before the highlighted instruction executes. Changed values are highlighted.
                  </p>
                  <p>
                    Stepping replays a captured trace; it does not resume a live process. Optimisation may
                    reorder or eliminate C++ expressions.
                  </p>
                  <p>
                    The pipeline timing table projects the trace onto a hypothetical 2-wide pipeline. These
                    are not measured cycles, physical registers or real ROB entries.
                  </p>
                </ModelNotes>
              </div>
              <div role="tabpanel" hidden={tab !== "die"}>
                <LabActiveContext.Provider value={labActive && tab === "die"}>
                  <ErrorBoundary title="CPU die explorer" resetKey={trace}>
                    <DeepCpu program={dieProgram} syncGroup={step} onGroupChange={setStep} />
                  </ErrorBoundary>
                </LabActiveContext.Provider>
                <ModelNotes title="What is real and what is illustrative?">
                  <p>
                    Each step's instruction, RIP, register values and computed memory addresses come from the
                    real trace. Moving between instructions here also moves the Architectural trace tab.
                  </p>
                  <p>
                    Which pipeline stages an instruction passes through is a conceptual mapping onto a generic
                    out-of-order core. Cache hits and misses, TLB lookups, branch predictions and timing are
                    not measured, and the die image is illustrative.
                  </p>
                </ModelNotes>
              </div>
              <div role="tabpanel" hidden={tab !== "cpu"}>
                <ErrorBoundary title="Unified CPU simulator" resetKey={trace}>
                  <UnifiedCpu trace={trace.trace} keyboard={tab === "cpu"} />
                </ErrorBoundary>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
