import { useEffect, useRef, useState } from "react";
import { Activity, RotateCcw, WandSparkles } from "lucide-react";
import { BACKEND_URL, Playback } from "./ui";
import { PageHeader } from "./workspace";
import { CHAPTERS, type ScenarioEvent } from "./ostep-engine";
import CodeEditor from "./CodeEditor";
import type { PageId } from "./ui-logic";
import "./ostep.css";

type HostResult = { events?: { title: string; detail: string; sourceLine?: number }[]; source?: string; platform?: string; error?: string; stdout?: string; stderr?: string; exitCode?: number | null };
type ProgramOutput = { stdout: string; stderr: string; exitCode: number | null };
type Go = (id: PageId, param?: string) => void;
const drafts = new Map<string, string>();

export default function OstepLab({ chapterId, go }: { chapterId: string | null; go: Go }) {
  const chapter = CHAPTERS.find((item) => String(item.number) === chapterId) ?? CHAPTERS[0];
  const [variant, setVariant] = useState(0);
  const [count, setCount] = useState(3);
  const [mode, setMode] = useState<"host" | "model">(chapter.host ? "host" : "model");
  const [position, setPosition] = useState(0);
  const [hostEvents, setHostEvents] = useState<ScenarioEvent[]>([]);
  const [programOutput, setProgramOutput] = useState<ProgramOutput | null>(null);
  const [hostSource, setHostSource] = useState("");
  const [templateSource, setTemplateSource] = useState("");
  const [sourceError, setSourceError] = useState("");
  const [platform, setPlatform] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const events = hostEvents;
  const current = events[position];
  const customized = !!templateSource && hostSource !== templateSource;
  const sourceRef = useRef(hostSource);
  sourceRef.current = hostSource;
  const draftKey = `${chapter.number}:${mode}`;
  const hostInputs: Record<number, string> = { 5: "Child exit code", 14: "Pages", 28: "Iterations (× 100)", 29: "Queue items", 31: "Available permits" };

  useEffect(() => {
    const controller = new AbortController();
    setHostSource("");
    setTemplateSource("");
    setSourceError("");
    fetch(`${BACKEND_URL}/api/ostep/source?chapter=${chapter.number}&mode=${mode}`, { signal: controller.signal })
      .then(async (response) => {
        const result: HostResult = await response.json();
        if (!response.ok || result.error) throw new Error(result.error ?? `HTTP ${response.status}`);
        setHostSource(drafts.get(draftKey) ?? result.source ?? "");
        setTemplateSource(result.source ?? "");
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setSourceError(reason instanceof Error ? reason.message : String(reason));
      });
    return () => controller.abort();
  }, [chapter.number, mode, draftKey]);

  const reset = () => {
    setPosition(0);
    setHostEvents([]);
    setProgramOutput(null);
    setPlatform("");
    setError("");
  };
  const runHost = async () => {
    if (busy || !hostSource) return;
    setBusy(true);
    reset();
    try {
      const response = await fetch(`${BACKEND_URL}/api/ostep`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chapter: chapter.number, count, mode, variant, source: hostSource }),
      });
      const result: HostResult = await response.json();
      if (!response.ok) throw new Error(result.error ?? `HTTP ${response.status}`);
      if (sourceRef.current !== hostSource) throw new Error("Code changed while running; run it again.");
      setProgramOutput({ stdout: result.stdout ?? "", stderr: result.stderr ?? "", exitCode: result.exitCode ?? null });
      setHostEvents((result.events ?? []).map((event) => ({ ...event, state: customized ? "Custom native C++" : mode === "host" ? "Observed on host" : "Simulated model" })));
      setPlatform(result.platform ?? "host");
      if (result.error) setError(result.error);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };
  const formatCode = async () => {
    const submitted = hostSource;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${BACKEND_URL}/api/ostep/format`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: submitted }),
      });
      const result: HostResult = await response.json();
      if (!response.ok || result.error) throw new Error(result.error ?? `HTTP ${response.status}`);
      if (sourceRef.current !== submitted) throw new Error("Code changed while formatting; try again.");
      sourceRef.current = result.source ?? submitted;
      drafts.set(draftKey, sourceRef.current);
      setHostSource(sourceRef.current);
      reset();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ostep-page">
      <PageHeader eyebrow="OSTEP experiments" title="Virtualization & concurrency" />
      <div className="ostep-layout">
        <nav className="ostep-chapters" aria-label="OSTEP chapters">
          {(["CPU virtualization", "Memory virtualization", "Concurrency"] as const).map((group) => (
            <section key={group}>
              <h2>{group}</h2>
              {CHAPTERS.filter((item) => item.group === group).map((item) => (
                <button key={item.number} className={item.number === chapter.number ? "selected" : ""}
                  aria-current={item.number === chapter.number ? "page" : undefined}
                  onClick={() => go("ostep", String(item.number))}>
                  <span>{item.number}</span>{item.title}
                </button>
              ))}
            </section>
          ))}
        </nav>
        <section className="ostep-experiment" aria-label={`${chapter.title} experiment`}>
          <div className="ostep-heading">
            <div><span className="ostep-muted">Chapter {chapter.number} · {chapter.group}</span><h2>{chapter.title}</h2></div>
            <span className="ostep-fidelity">{customized ? "Custom C++" : mode === "host" ? "Host observation" : "Simulated model"}</span>
          </div>
          <div className="ostep-controls">
            {chapter.host && (
              <label>Data source
                <select value={mode} disabled={busy} onChange={(event) => { setMode(event.target.value as "host" | "model"); reset(); }}>
                  <option value="host">Host observation</option>
                  <option value="model">Simulated model</option>
                </select>
              </label>
            )}
            {mode === "model" && (
              <label>Scenario
                <select value={variant} disabled={busy} onChange={(event) => { setVariant(Number(event.target.value)); reset(); }}>
                  {chapter.choices.map((choice, index) => <option key={choice} value={index}>{choice}</option>)}
                </select>
              </label>
            )}
            {(mode === "model" || hostInputs[chapter.number]) && (
              <label>{mode === "host" ? hostInputs[chapter.number] : chapter.input}
                <input type="number" min="1" max="8" value={count} disabled={busy} onChange={(event) => {
                  const value = Number(event.target.value);
                  setCount(Number.isInteger(value) ? Math.max(1, Math.min(8, value)) : 1);
                  reset();
                }} />
              </label>
            )}
            <button className="tb-btn primary" disabled={busy || !hostSource} onClick={runHost}><Activity size={14} /> {busy ? "Working…" : "Run C++"}</button>
            <button className="tb-btn" title="Format C++" aria-label="Format C++" disabled={busy || !hostSource} onClick={formatCode}><WandSparkles size={14} /></button>
            <button className="tb-btn" title="Restore original code" aria-label="Restore original code" disabled={busy || !templateSource} onClick={() => { drafts.delete(draftKey); setHostSource(templateSource); reset(); }}><RotateCcw size={14} /></button>
          </div>
          <div className="ostep-note" role="status">
            {customized ? "Custom C++ runs natively; results depend on your code." : mode === "host" ? `C++ host observation${platform ? ` · ${platform}` : ""}.` : "C++ teaching model; not a measurement of the host OS."} Code is not sandboxed. Run trusted code only.
          </div>
          {error && <pre className="alert" role="alert">{error}</pre>}
          <div className="ostep-workspace">
            <section className="ostep-code" aria-label="Experiment code">
              <div className="ostep-code-heading">
                {customized ? "C++20 · custom program" : mode === "host" ? "C++20 · native host workload" : "C++20 · executable model"}
              </div>
              <div className="ostep-code-scroll">
                {templateSource ? <CodeEditor key={`${chapter.number}-${mode}`} label="C++ experiment code" value={hostSource}
                  onChange={(value) => { drafts.set(draftKey, value); sourceRef.current = value; setHostSource(value); reset(); }}
                  currentLine={current?.sourceLine ?? null} onRun={runHost} />
                  : <div className="ostep-code-unavailable">{sourceError || "Loading code…"}</div>}
              </div>
            </section>
            {current ? (
              <div className="ostep-output">
                <section className="ostep-state" aria-live="polite">
                  <span>Event {position + 1} / {events.length}</span>
                  <h3>{current.title}</h3>
                  <p>{current.detail}</p>
                  <strong>{current.state}</strong>
                </section>
                <div className="ostep-events" aria-label="Event timeline">
                  {events.map((event, index) => (
                    <button key={index} className={index === position ? "selected" : ""} onClick={() => setPosition(index)} aria-current={index === position ? "step" : undefined}>
                      <span>{String(index + 1).padStart(2, "0")}</span>{event.title}
                    </button>
                  ))}
                </div>
              </div>
            ) : <div className="ostep-empty">{busy ? "Running C++…" : "Run C++ to see results."}</div>}
          </div>
          <Playback position={position} max={Math.max(0, events.length - 1)} onChange={setPosition} unit="Event" disabled={!events.length || busy} keyboard={false} />
          <section className="ostep-console" aria-label="Program output">
            <div className="ostep-console-heading">
              <h3>Program output</h3>
              {programOutput && <span>{programOutput.exitCode === null ? "No exit code" : `Exit code ${programOutput.exitCode}`}</span>}
            </div>
            <div className="ostep-console-streams">
              <section aria-label="Standard output">
                <h4>stdout</h4>
                <pre>{programOutput ? programOutput.stdout || "No output" : "Not run"}</pre>
              </section>
              <section aria-label="Standard error">
                <h4>stderr</h4>
                <pre>{programOutput ? programOutput.stderr || "No output" : "Not run"}</pre>
              </section>
            </div>
          </section>
        </section>
      </div>
    </div>
  );
}