import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Cpu, Filter, Hammer, ListTree, Search } from "lucide-react";
import CodeEditor from "./CodeEditor";
import DeepCpu from "./DeepCpu";
import UnifiedCpu from "./UnifiedCpu";
import ErrorBoundary from "./ErrorBoundary";
import { traceStore, workbenchStore, type AssemblyLine, type CompiledTrace, type MicroEntry } from "./store";
import { analyzeInstruction, dependencyGraph, traceToCpuProgram, type Unit } from "./trace-to-cpu";
import { BACKEND_URL, LabActiveContext, useBackend, useLabActive } from "./ui";
import { changedKeys } from "./ui-logic";
import { simulateTrace } from "./unified-engine";
import { BottomPanel, Dock, ExecControls, FidelityBadges, Split, Unavailable, useNarrow, usePlayer } from "./workspace";
import "./workbench.css";

type Response = {
  microarchitecture?: { model: string; entries: MicroEntry[] };
  assembly?: AssemblyLine[];
  trace?: CompiledTrace["trace"];
  diagnostics?: string;
  truncated?: boolean;
  error?: string;
  executionBackend?: string;
};
const PROGRAM = `#include <cstdint>

int main() {
    volatile int data[4] = {3, 7, 11, 13};
    int sum = 0;
    for (int i = 0; i < 4; ++i) sum += data[i];
    return sum == 34 ? 0 : 1;
}`;
const UNIT_GROUPS: Record<string, Unit[]> = {
  "Front end": ["fetch", "predict", "decode"],
  "Rename / ROB": ["rename", "scheduler"],
  Execute: ["alu", "vector"],
  Memory: ["loadstore", "tlb", "l1", "l2", "llc", "memory"],
  Retire: ["retire"],
};
const SIZE: Record<string, number> = { byte: 1, word: 2, dword: 4, qword: 8, xmmword: 16 };
const ROW_BYTES = 8;
const isInstr = (f?: { instruction: string }) => !!f && !f.instruction.startsWith("[");

type CenterTab = "pipeline" | "die" | "rob" | "deps";
type RightTab = "inspect" | "memory" | "stats";
type LeftTab = "source" | "linked" | "asm" | "diag";

export default function Workbench() {
  const backend = useBackend();
  const labActive = useLabActive();
  const narrow = useNarrow();
  const saved = workbenchStore.get();
  const compiled = traceStore.get().compiled;
  const [source, setSource] = useState(() => saved.source ?? compiled?.source ?? PROGRAM);
  const [compiledSource, setCompiledSource] = useState<string | null>(() => compiled?.source ?? null);
  const [selection, setSelection] = useState<{ line: number | null; address?: string; step: number } | null>(null);
  const [optimization, setOptimization] = useState(() => saved.optimization);
  const [standard, setStandard] = useState(() => saved.standard);
  const [compiledStandard, setCompiledStandard] = useState<string | null>(() => compiled?.standard ?? null);
  const [result, setResult] = useState<Response | null>(() => compiled ? {
    trace: compiled.trace, assembly: compiled.assembly, microarchitecture: compiled.microarchitecture,
    diagnostics: compiled.diagnostics, truncated: compiled.truncated, executionBackend: compiled.backend,
  } : null);
  const [error, setError] = useState("");
  const [draftStorageError, setDraftStorageError] = useState(false);
  const [traceStorageError, setTraceStorageError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(() => Math.max(0, Math.min(saved.step, (compiled?.trace.length ?? 1) - 1)));
  const [center, setCenter] = useState<CenterTab>("pipeline");
  const [right, setRight] = useState<RightTab>("inspect");
  const [left, setLeft] = useState<LeftTab>("source");
  const [mobileTab, setMobileTab] = useState<"source" | "exec" | "state" | "events">("source");
  const frames = result?.trace ?? [];
  const assembly = result?.assembly ?? [];
  const max = Math.max(0, frames.length - 1);
  const frame = frames[Math.min(step, max)];
  useEffect(() => {
    setDraftStorageError(!workbenchStore.set({ source, optimization, standard, step }));
  }, [source, optimization, standard, step]);
  useEffect(() => {
    setSelection((current) => current?.step === step ? current : null);
  }, [step]);
  const player = usePlayer({
    position: Math.min(step, max),
    max,
    onChange: setStep,
    baseMs: 650,
    disabled: !frames.length,
  });

  const compile = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    player.stop();
    try {
      const response = await fetch(`${BACKEND_URL}/api/trace`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source, optimization, mode: "program", standard }),
      });
      const data: Response = await response.json();
      if (!response.ok || data.error) {
        setError(
          data.diagnostics
            ? `${data.error}\n\n${data.diagnostics}`
            : data.error || `Backend returned HTTP ${response.status}`,
        );
        setLeft("diag");
        return;
      }
      setResult(data);
      setCompiledSource(source);
      setCompiledStandard(standard);
      setSelection(null);
      setStep(0);
      setLeft((l) => (l === "diag" ? "source" : l));
      const persisted = traceStore.set({
        compiled: {
          trace: data.trace ?? [],
          assembly: data.assembly ?? [],
          source,
          optimization,
          standard,
          diagnostics: data.diagnostics,
          truncated: data.truncated,
          microarchitecture: data.microarchitecture,
          backend: data.executionBackend,
          compiledAt: Date.now(),
        },
      });
      setTraceStorageError(!persisted);
    } catch (e) {
      setError(
        e instanceof TypeError
          ? `Cannot reach the backend at ${BACKEND_URL}.\nStart it with ./start.sh (or python3 backend/server.py), then compile again.`
          : String(e),
      );
      setLeft("diag");
      void backend.recheck();
    } finally {
      setBusy(false);
    }
  };

  // Derived, linked state for the selected instruction.
  const byAddress = useMemo(() => new Map(assembly.map((a) => [a.address, a])), [assembly]);
  const edges = useMemo(() => dependencyGraph(frames), [frames]);
  const info = useMemo(
    () => (frame && isInstr(frame) ? analyzeInstruction(frames, Math.min(step, max)) : null),
    [frames, step, max, frame],
  );
  const producers = edges.filter((e) => e.to === step);
  const consumers = edges.filter((e) => e.from === step);
  const asmLine = frame ? byAddress.get(frame.rip) : undefined;
  const mappingCurrent = compiledSource !== null && source === compiledSource && standard === compiledStandard;
  const activeSelection = selection?.step === step ? selection : null;
  const selectedLine = mappingCurrent ? (activeSelection ? activeSelection.line : asmLine?.line ?? null) : null;
  const selectedAddress = activeSelection ? activeSelection.address : frame?.rip;
  const relatedLines = producers
    .map((p) => byAddress.get(frames[p.from].rip)?.line)
    .filter((n): n is number => !!n);
  const relatedRips = new Set(producers.map((p) => frames[p.from].rip));
  const changed = changedKeys(frames[step + 1]?.registers, frame?.registers);
  const dieProgram = useMemo(() => (frames.length ? traceToCpuProgram(frames) : undefined), [frames]);
  const sim = useMemo(
    () => (frames.length ? simulateTrace(frames, { cores: 1, threads: 1 }) : null),
    [frames],
  );

  const selectAddress = (address: string) => {
    const after = frames.findIndex((f, i) => i > step && f.rip === address);
    const first = frames.findIndex((f) => f.rip === address);
    const target = after >= 0 ? after : first;
    player.stop();
    setSelection({ line: byAddress.get(address)?.line ?? null, address, step: target >= 0 ? target : step });
    if (target >= 0) {
      setStep(target);
    }
  };
  const selectSourceLine = (line: number) => {
    if (!mappingCurrent) return;
    if (left !== "linked") {
      const target = assembly.find((item) => item.line === line && frames.some((itemFrame) => itemFrame.rip === item.address));
      if (target) selectAddress(target.address);
    } else {
      setSelection({ line, step });
    }
  };
  const status = busy
    ? { label: "compiling…", tone: "running" as const }
    : error
      ? { label: "error", tone: "error" as const }
      : result
        ? {
            label: `${frames.filter(isInstr).length} instructions traced${result.truncated ? " (limit reached)" : ""}`,
            tone: "idle" as const,
          }
        : {
            label: backend.status === "offline" ? "backend offline" : "not compiled",
            tone: backend.status === "offline" ? ("error" as const) : ("idle" as const),
          };

  const assemblyPanel = assembly.length ? (
    <AssemblyTable rows={assembly} current={selectedAddress} selectedLine={selectedLine} related={relatedRips} onSelect={selectAddress} />
  ) : (
    <div className="dock-body">
      <Unavailable title="No assembly yet">Compile to see the machine code.</Unavailable>
    </div>
  );
  const linkedAssembly = (
    <Dock title="Assembly" meta={!mappingCurrent && compiledSource !== null ? "Recompile to update mapping" : selectedLine && !assembly.some((item) => item.line === selectedLine) ? `No instructions for line ${selectedLine}` : undefined} flush>
      {assemblyPanel}
    </Dock>
  );

  // ---------- Panels ----------
  const sourcePanel = (
    <Dock
      tabs={[
        { id: "source" as LeftTab, label: "Source" },
        { id: "linked" as LeftTab, label: "Linked" },
        { id: "asm" as LeftTab, label: `Assembly${assembly.length ? ` · ${assembly.length}` : ""}` },
        { id: "diag" as LeftTab, label: error ? "Diagnostics ●" : "Diagnostics" },
      ]}
      tab={left}
      onTab={setLeft}
      flush
    >
      <div className={"dock-fill wb-source" + (narrow && left === "linked" ? " wb-linked-mobile" : "")} hidden={left !== "source" && left !== "linked"}>
        {(draftStorageError || traceStorageError) && (
          <div className="wb-storage-warning" role="alert">
            Browser storage is unavailable or full. {draftStorageError ? "Source changes" : "The compiled trace"} may be lost on reload.
          </div>
        )}
        <div className="wb-src-bar">
          <select
            className="tb-select"
            aria-label="C++ standard"
            value={standard}
            onChange={(e) => setStandard(e.target.value)}
          >
            {["11", "14", "17", "20", "23"].map((version) => (
              <option key={version} value={version}>C++{version}</option>
            ))}
          </select>
          <select
            className="tb-select"
            aria-label="Optimisation level"
            value={optimization}
            onChange={(e) => setOptimization(e.target.value)}
          >
            <option value="0">-O0</option>
            <option value="1">-O1</option>
            <option value="2">-O2</option>
          </select>
        </div>
        <div className="wb-editor">
          <CodeEditor
            label="C++ source"
            value={source}
            onChange={setSource}
            currentLine={selectedLine}
            relatedLines={mappingCurrent ? relatedLines : []}
            onLineClick={selectSourceLine}
            onCaretLineChange={left === "linked" ? selectSourceLine : undefined}
            onRun={compile}
          />
        </div>
        {narrow && left === "linked" && <div className="wb-linked-assembly">{linkedAssembly}</div>}
      </div>
      {left === "asm" ? (
        assemblyPanel
      ) : left === "diag" ? (
        <div className="dock-body">
          {error ? (
            <pre className="alert" role="alert">
              {error}
            </pre>
          ) : result?.diagnostics ? (
            <pre className="wb-pre">{result.diagnostics}</pre>
          ) : (
            <span className="dim">No compiler diagnostics.</span>
          )}
        </div>
      ) : null}
    </Dock>
  );

  const centerPanel = (
    <Dock
      tabs={[
        { id: "pipeline" as CenterTab, label: "Pipeline timeline" },
        { id: "die" as CenterTab, label: "CPU die" },
        { id: "rob" as CenterTab, label: "ROB & caches" },
        { id: "deps" as CenterTab, label: "Dependencies" },
      ]}
      tab={center}
      onTab={setCenter}
      meta={
        center === "pipeline"
          ? "illustrative 2-wide schedule"
          : center === "rob"
            ? "simulated"
            : center === "die"
              ? "illustrative mapping"
              : "from real trace"
      }
      flush
    >
      {!frames.length ? (
        <div className="dock-body">
          <EmptyWorkbench busy={busy} backend={backend.status} onCompile={compile} />
        </div>
      ) : (
        <>
          <div hidden={center !== "pipeline"} className="dock-fill">
            <PipelineChart
              entries={result?.microarchitecture?.entries ?? []}
              step={step}
              onSelect={(s) => {
                player.stop();
                setStep(s);
              }}
            />
          </div>
          <div hidden={center !== "die"} className="dock-fill dock-scroll">
            <LabActiveContext.Provider value={labActive && center === "die"}>
              <ErrorBoundary title="CPU die" resetKey={frames}>
                <DeepCpu program={dieProgram} syncGroup={step} onGroupChange={setStep} />
              </ErrorBoundary>
            </LabActiveContext.Provider>
          </div>
          <div hidden={center !== "rob"} className="dock-fill dock-scroll">
            <LabActiveContext.Provider value={labActive && center === "rob"}>
              <ErrorBoundary title="Unified CPU simulator" resetKey={frames}>
                <div style={{ padding: 12 }}>
                  <UnifiedCpu trace={frames} keyboard={center === "rob"} />
                </div>
              </ErrorBoundary>
            </LabActiveContext.Provider>
          </div>
          <div hidden={center !== "deps"} className="dock-fill dock-scroll">
            <DependencyView
              frames={frames}
              edges={edges}
              step={step}
              onSelect={(s) => {
                player.stop();
                setStep(s);
              }}
            />
          </div>
        </>
      )}
    </Dock>
  );

  const rightPanel = (
    <Dock
      tabs={[
        { id: "inspect" as RightTab, label: "Inspector" },
        { id: "memory" as RightTab, label: "Memory" },
        { id: "stats" as RightTab, label: "Statistics" },
      ]}
      tab={right}
      onTab={setRight}
    >
      {!frame ? (
        <Unavailable title="Nothing selected">Compile, then step or click an instruction.</Unavailable>
      ) : right === "inspect" ? (
        <>
          <section className="insp-section">
            <h4>
              Selected instruction <span>step {step}</span>
            </h4>
            <div className="wb-instr">{frame.instruction}</div>
            <dl className="kv">
              <dt>Address</dt>
              <dd>{frame.rip}</dd>
              <dt>Bytes</dt>
              <dd>{asmLine?.bytes ?? "—"}</dd>
              <dt>Source</dt>
              <dd>{asmLine?.line ? `line ${asmLine.line}` : "—"}</dd>
              {info && (
                <>
                  <dt>Class</dt>
                  <dd>{info.kind}</dd>
                  <dt>Reads</dt>
                  <dd>{info.sources.map((s) => s.toUpperCase()).join(", ") || "—"}</dd>
                  <dt>Writes</dt>
                  <dd>
                    {info.dest?.toUpperCase() ??
                      (info.changed.length ? info.changed.map((s) => s.toUpperCase()).join(", ") : "—")}
                  </dd>
                  <dt>Memory</dt>
                  <dd>{info.access ? `${info.access.type} ${info.access.address}` : "none"}</dd>
                  <dt>Depends on</dt>
                  <dd>
                    {producers.length
                      ? producers.map((p) => (
                          <button key={p.from + p.reg} className="pill" onClick={() => setStep(p.from)}>
                            #{p.from} {p.reg.toUpperCase()}
                          </button>
                        ))
                      : "—"}
                  </dd>
                  <dt>Used by</dt>
                  <dd>
                    {consumers.length
                      ? consumers.map((c) => (
                          <button key={c.to + c.reg} className="pill" onClick={() => setStep(c.to)}>
                            #{c.to} {c.reg.toUpperCase()}
                          </button>
                        ))
                      : "—"}
                  </dd>
                </>
              )}
            </dl>
          </section>
          <section className="insp-section">
            <h4>
              Architectural registers <span>before → after</span>
            </h4>
            <div className="reg-table">
              {Object.entries(frame.registers ?? {}).map(([r, v]) => {
                const next = frames[step + 1]?.registers?.[r];
                const read = info?.sources.includes(r);
                return (
                  <div
                    key={r}
                    className={(changed.has(r) && r !== "rip" ? "changed " : "") + (read ? "read" : "")}
                  >
                    <span>{r.toUpperCase()}</span>
                    <code>{v}</code>
                    <code>{changed.has(r) && next ? `→ ${next}` : ""}</code>
                  </div>
                );
              })}
            </div>
          </section>
          <section className="insp-section">
            <h4>Physical registers</h4>
            <Unavailable title="Not in real traces">
              Traces record architectural registers only. See Out-of-Order CPU for renaming.
            </Unavailable>
          </section>
        </>
      ) : right === "memory" ? (
        <MemoryView
          frame={frame}
          next={frames[step + 1]}
          access={info?.access ?? null}
          size={accessSize(frame.instruction, info?.access?.implicit)}
        />
      ) : (
        <Statistics frames={frames} sim={sim} edges={edges.length} backendLabel={result?.executionBackend} />
      )}
    </Dock>
  );

  const eventsPanel = (
    <EventStream
      program={dieProgram}
      step={step}
      onSelect={(s) => {
        player.stop();
        setStep(s);
      }}
    />
  );

  return (
    <div className="ws">
      <div className="ws-toolbar">
        <span className="ws-title">
          <Cpu size={16} /> C++ to CPU
        </span>
        <button
          className={"tb-btn" + (frames.length ? "" : " primary")}
          disabled={busy}
          onClick={compile}
          title="Compile and trace (Ctrl/⌘ + Enter in the editor)"
        >
          <Hammer size={13} /> {busy ? "Compiling…" : frames.length ? "Recompile" : "Compile"}
        </button>
        <span className="sep" />
        <ExecControls
          player={player}
          position={Math.min(step, max)}
          max={max}
          unit="Instruction"
          status={status}
          disabled={!frames.length}
          runPrimary={frames.length > 0}
          onReset={() => setStep(0)}
        />
        <span className="spacer" />
        <FidelityBadges items={["real", "emulated", "simulated"]} compact />
      </div>
      <div className="ws-body">
        {narrow ? (
          <Dock
            tabs={[
              { id: "source" as const, label: "Source" },
              { id: "exec" as const, label: "Execution" },
              { id: "state" as const, label: "State" },
              { id: "events" as const, label: "Events" },
            ]}
            tab={mobileTab}
            onTab={setMobileTab}
            flush
          >
            <div className="dock-fill">
              {mobileTab === "source"
                ? sourcePanel
                : mobileTab === "exec"
                  ? centerPanel
                  : mobileTab === "state"
                    ? rightPanel
                    : eventsPanel}
            </div>
          </Dock>
        ) : (
          <BottomPanel size={210} min={110} storageKey="wb-bottom" label="event stream">
            <Split size={400} min={280} storageKey="wb-col-left" label="source column">
              {sourcePanel}
              <Split size={340} min={260} fixed="last" storageKey="wb-col-right" label="inspector column">
                {left === "linked" ? linkedAssembly : centerPanel}
                {rightPanel}
              </Split>
            </Split>
            {eventsPanel}
          </BottomPanel>
        )}
      </div>
    </div>
  );
}

function accessSize(text: string, implicit?: string) {
  if (implicit) return 8;
  const m = text.match(/\b(byte|word|dword|qword|xmmword)\s+ptr/i);
  return m ? SIZE[m[1].toLowerCase()] : 8;
}

function EmptyWorkbench({
  busy,
  backend,
  onCompile,
}: {
  busy: boolean;
  backend: string;
  onCompile: () => void;
}) {
  return (
    <div className="wb-empty">
      <Cpu size={28} />
      <h3>{busy ? "Compiling and tracing…" : "Compile to start"}</h3>
      <p>Clang compiles the source; the backend records registers and stack memory at every instruction.</p>
      {backend === "offline" ? (
        <Unavailable title="Backend offline">
          Run <code>./start.sh</code>.
        </Unavailable>
      ) : (
        <button className="tb-btn" onClick={onCompile} disabled={busy}>
          <Hammer size={13} /> Compile &amp; trace
        </button>
      )}
    </div>
  );
}

function AssemblyTable({
  rows,
  current,
  selectedLine,
  related,
  onSelect,
}: {
  rows: AssemblyLine[];
  current?: string;
  selectedLine: number | null;
  related: Set<string>;
  onSelect: (a: string) => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = body.current?.querySelector<HTMLElement>("tr.selected, tr.wb-mapped");
    if (el && body.current) {
      const top = el.offsetTop - body.current.clientHeight / 2;
      body.current.scrollTop = Math.max(0, top);
    }
  }, [current, selectedLine]);
  return (
    <div ref={body} className="dock-fill dock-scroll" style={{ position: "relative" }}>
      <table className="grid-table">
        <thead>
          <tr>
            <th>Address</th>
            <th>Bytes</th>
            <th>Instruction</th>
            <th>Line</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.address}
              className={
                "clickable" + (r.address === current ? " selected" : r.line && r.line === selectedLine ? " wb-mapped" : related.has(r.address) ? " related" : "")
              }
              onClick={() => onSelect(r.address)}
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(r.address);
                }
              }}
              aria-current={r.address === current ? "step" : undefined}
            >
              <td className="dim">{r.address}</td>
              <td className="dim wb-bytes">{r.bytes ?? "—"}</td>
              <td>{r.instruction}</td>
              <td className="dim">{r.line ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const STAGES: [keyof MicroEntry, string, string][] = [
  ["fetch", "F", "fetch"],
  ["decode", "D", "decode"],
  ["rename", "R", "rename"],
  ["issue", "I", "issue"],
  ["complete", "C", "complete"],
  ["retire", "W", "retire"],
];
function PipelineChart({
  entries,
  step,
  onSelect,
}: {
  entries: MicroEntry[];
  step: number;
  onSelect: (s: number) => void;
}) {
  const cycles = entries.reduce((m, e) => Math.max(m, e.retire), 0) + 1;
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = wrap.current?.querySelector<HTMLElement>(".pc-row.selected");
    if (row && wrap.current)
      wrap.current.scrollTop = Math.max(0, row.offsetTop - wrap.current.clientHeight / 2);
  }, [step]);
  if (!entries.length)
    return (
      <div className="dock-body">
        <Unavailable title="No pipeline schedule">
          The backend did not return a schedule for this trace.
        </Unavailable>
      </div>
    );
  const current = entries.find((e) => e.step === step);
  return (
    <div className="pc" ref={wrap}>
      <div className="pc-legend">
        {STAGES.map(([, letter, name]) => (
          <span key={letter}>
            <b className={`pc-${letter}`}>{letter}</b> {name}
          </span>
        ))}
        <span className="dim">
          {current
            ? `#${current.step} ${current.unit}: fetched c${current.fetch}, issued c${current.issue}, retired c${current.retire}`
            : ""}
        </span>
      </div>
      <div className="pc-grid" style={{ ["--cycles" as string]: cycles }}>
        <div className="pc-row pc-header">
          <span className="pc-label">cycle →</span>
          {Array.from({ length: cycles }, (_, c) => (
            <span key={c} className="pc-cell pc-head">
              {c % 5 === 0 ? c : ""}
            </span>
          ))}
        </div>
        {entries.map((e) => {
          const cells: (string | null)[] = Array(cycles).fill(null);
          for (let c = e.issue + 1; c < e.complete; c++) cells[c] = "E";
          for (const [key, letter] of STAGES) cells[e[key] as number] = letter;
          return (
            <button
              key={e.step}
              className={"pc-row" + (e.step === step ? " selected" : "")}
              onClick={() => onSelect(e.step)}
            >
              <span className="pc-label">
                <i>#{e.step}</i> {e.instruction}
              </span>
              {cells.map((letter, c) => (
                <span key={c} className={"pc-cell" + (letter ? ` pc-${letter}` : "")}>
                  {letter ?? ""}
                </span>
              ))}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function DependencyView({
  frames,
  edges,
  step,
  onSelect,
}: {
  frames: CompiledTrace["trace"];
  edges: { from: number; to: number; reg: string }[];
  step: number;
  onSelect: (s: number) => void;
}) {
  const rows = frames
    .map((f, i) => ({ f, i }))
    .filter(({ f }) => isInstr(f))
    .slice(0, 150);
  const ROW = 24;
  const lanes = useMemo(() => {
    // Assign each edge a horizontal lane so overlapping arcs stay readable.
    const ends: number[] = [];
    return edges.map((e) => {
      let lane = ends.findIndex((end) => end <= e.from);
      if (lane < 0) lane = ends.push(0) - 1;
      ends[lane] = e.to;
      return lane;
    });
  }, [edges]);
  const width = 18 + Math.min(lanes.reduce((m, l) => Math.max(m, l), 0) + 1, 14) * 10;
  return (
    <div className="deps">
      <p className="dim deps-note">Register read-after-write dependencies. Memory dependencies are not shown.</p>
      <div className="deps-body" style={{ height: rows.length * ROW }}>
        <svg width={width} height={rows.length * ROW} className="deps-svg" aria-hidden="true">
          {edges.map((e, k) => {
            if (e.to >= rows.length) return null;
            const y1 = e.from * ROW + ROW / 2,
              y2 = e.to * ROW + ROW / 2,
              x = width - 6 - Math.min(lanes[k], 13) * 10;
            const hot = e.to === step || e.from === step;
            return (
              <path key={k} d={`M ${width} ${y1} H ${x} V ${y2} H ${width}`} className={hot ? "hot" : ""} />
            );
          })}
        </svg>
        <div className="deps-rows">
          {rows.map(({ f, i }) => {
            const hot = edges.some((e) => (e.to === step && e.from === i) || (e.from === step && e.to === i));
            return (
              <button
                key={i}
                style={{ height: ROW }}
                className={"deps-row" + (i === step ? " selected" : hot ? " related" : "")}
                onClick={() => onSelect(i)}
              >
                <i>#{i}</i> {f.instruction}
                <span>
                  {edges
                    .filter((e) => e.to === i)
                    .map((e) => `${e.reg}←#${e.from}`)
                    .join(" ")}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function MemoryView({
  frame,
  next,
  access,
  size,
}: {
  frame: CompiledTrace["trace"][number];
  next?: CompiledTrace["trace"][number];
  access: { type: string; address: string; known: boolean } | null;
  size: number;
}) {
  const [view, setView] = useState<"before" | "after">("before");
  const shown = view === "after" && next?.memory ? next.memory : frame.memory;
  if (!shown)
    return (
      <Unavailable title="No memory snapshot">Restart the backend to capture stack memory.</Unavailable>
    );
  const base = Number.parseInt(shown.base, 16);
  const bytes = shown.bytes.match(/../g) ?? [];
  const other = (view === "after" ? frame.memory : next?.memory)?.bytes.match(/../g) ?? [];
  const target = access?.known ? Number.parseInt(access.address, 16) : NaN;
  const rsp = Number.parseInt(frame.registers?.rsp ?? "", 16);
  const rbp = Number.parseInt(frame.registers?.rbp ?? "", 16);
  return (
    <>
      <div className="mem-head">
        <span className="dim">
          Stack window {shown.base} · {bytes.length} bytes · little-endian
        </span>
        <span className="segmented">
          <button className={view === "before" ? "selected" : ""} onClick={() => setView("before")}>
            Before
          </button>
          <button
            className={view === "after" ? "selected" : ""}
            onClick={() => setView("after")}
            disabled={!next?.memory}
          >
            After
          </button>
        </span>
      </div>
      <div className="mem-legend">
        <span>
          <i className="m-acc" />{" "}
          {access
            ? `${access.type} ${access.known ? access.address : "(address unknown)"} · ${size} B`
            : "no memory access"}
        </span>
        <span>
          <i className="m-chg" /> changed by this instruction
        </span>
        <span>
          <i className="m-sp" /> RSP / RBP
        </span>
      </div>
      <div className="mem-dump" role="table" aria-label="Stack memory">
        {Array.from({ length: Math.ceil(bytes.length / ROW_BYTES) }, (_, row) => (
          <div key={row} className="mem-row" role="row">
            <span className="mem-addr">{"0x" + (base + row * ROW_BYTES).toString(16)}</span>
            {bytes.slice(row * ROW_BYTES, row * ROW_BYTES + ROW_BYTES).map((b, k) => {
              const addr = base + row * ROW_BYTES + k;
              const cls = [
                addr >= target && addr < target + size ? "m-acc" : "",
                other[row * ROW_BYTES + k] !== undefined && other[row * ROW_BYTES + k] !== b ? "m-chg" : "",
                addr === rsp || addr === rbp ? "m-sp" : "",
              ].join(" ");
              return (
                <span key={k} className={"mem-byte " + cls} title={"0x" + addr.toString(16)}>
                  {b}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );
}

function Statistics({
  frames,
  sim,
  edges,
  backendLabel,
}: {
  frames: CompiledTrace["trace"];
  sim: ReturnType<typeof simulateTrace> | null;
  edges: number;
  backendLabel?: string;
}) {
  const stats = useMemo(() => {
    const idx = frames.map((f, i) => (isInstr(f) ? i : -1)).filter((i) => i >= 0);
    const infos = idx.map((i) => analyzeInstruction(frames, i));
    const levels = { L1: 0, L2: 0, L3: 0, DRAM: 0 } as Record<string, number>;
    sim?.forEach((s) => s.memoryEvents.forEach((m) => (levels[m.level] = (levels[m.level] ?? 0) + 1)));
    const last = sim?.[sim.length - 1];
    const cycles = sim ? sim.length - 1 : 0;
    return {
      instructions: idx.length,
      unique: new Set(idx.map((i) => frames[i].rip)).size,
      loads: infos.filter((x) => x.access && x.access.type !== "store").length,
      stores: infos.filter((x) => x.access && x.access.type !== "load").length,
      branches: infos.filter((x) => x.kind === "branch" || x.kind === "call" || x.kind === "ret").length,
      cycles,
      retired: last?.retiredTotal ?? 0,
      levels,
    };
  }, [frames, sim]);
  return (
    <>
      <section className="insp-section">
        <h4>
          From the real trace{" "}
          <span className="badge badge-emulated">
            <i /> measured
          </span>
        </h4>
        <dl className="kv">
          <dt>Instructions executed</dt>
          <dd>{stats.instructions}</dd>
          <dt>Distinct instructions</dt>
          <dd>{stats.unique}</dd>
          <dt>Memory reads</dt>
          <dd>{stats.loads}</dd>
          <dt>Memory writes</dt>
          <dd>{stats.stores}</dd>
          <dt>Control transfers</dt>
          <dd>{stats.branches}</dd>
          <dt>Register dependencies</dt>
          <dd>{edges}</dd>
          <dt>Executed by</dt>
          <dd>{backendLabel ?? "local backend"}</dd>
        </dl>
      </section>
      <section className="insp-section">
        <h4>
          Simulated (1 core){" "}
          <span className="badge badge-simulated">
            <i /> model
          </span>
        </h4>
        <dl className="kv">
          <dt>Simulated cycles</dt>
          <dd>{stats.cycles}</dd>
          <dt>Simulated IPC</dt>
          <dd>{stats.cycles ? (stats.retired / stats.cycles).toFixed(2) : "—"}</dd>
          {Object.entries(stats.levels).flatMap(([k, v]) => [
            <dt key={k + "t"}>{k} accesses</dt>,
            <dd key={k + "d"}>{v}</dd>,
          ])}
        </dl>
      </section>
    </>
  );
}

function EventStream({
  program,
  step,
  onSelect,
}: {
  program: ReturnType<typeof traceToCpuProgram> | undefined;
  step: number;
  onSelect: (s: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [groups, setGroups] = useState<string[]>(Object.keys(UNIT_GROUPS));
  const [onlySelected, setOnlySelected] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const events = program?.events ?? [];
  const units = new Set(groups.flatMap((g) => UNIT_GROUPS[g]));
  const q = query.trim().toLowerCase();
  const visible = events
    .map((e, i) => ({ e, i }))
    .filter(
      ({ e }) =>
        units.has(e.unit) &&
        (!onlySelected || e.group === step) &&
        (!q || `${e.name} ${e.description} ${e.instruction}`.toLowerCase().includes(q)),
    );
  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>(".ev-row.current");
    if (el && list.current) list.current.scrollTop = Math.max(0, el.offsetTop - 40);
  }, [step]);
  return (
    <Dock
      title="Event stream"
      icon={<ListTree size={13} />}
      meta={`${visible.length} / ${events.length} events`}
      flush
    >
      <div className="ev-toolbar">
        <label className="ev-search">
          <Search size={13} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search events"
            aria-label="Search events"
          />
        </label>
        <Filter size={13} color="var(--text-muted)" />
        {Object.keys(UNIT_GROUPS).map((g) => (
          <button
            key={g}
            className={"pill" + (groups.includes(g) ? " on" : "")}
            aria-pressed={groups.includes(g)}
            onClick={() => setGroups((s) => (s.includes(g) ? s.filter((x) => x !== g) : [...s, g]))}
          >
            {g}
          </button>
        ))}
        <button
          className={"pill" + (onlySelected ? " on" : "")}
          aria-pressed={onlySelected}
          onClick={() => setOnlySelected((v) => !v)}
        >
          Selected instruction only
        </button>
      </div>
      <div className="ev-list" ref={list} style={{ position: "relative" }}>
        {!events.length && (
          <div className="dock-body dim">Events appear after compiling.</div>
        )}
        {visible.map(({ e, i }) => (
          <button
            key={i}
            className={"ev-row" + (e.group === step ? " current" : "")}
            onClick={() => e.group !== undefined && onSelect(e.group)}
          >
            <span className="ev-step">#{e.group}</span>
            <span className={`ev-unit u-${e.unit}`}>{e.unit}</span>
            <span className="ev-name">{e.name}</span>
            <span className="ev-desc">{e.description}</span>
          </button>
        ))}
        {events.length > 0 && !visible.length && (
          <div className="dock-body dim">
            <AlertTriangle size={13} /> No events match the current filters.
          </div>
        )}
      </div>
    </Dock>
  );
}
