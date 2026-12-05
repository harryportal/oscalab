import { useMemo, useState } from "react";
import { GitFork, Network, Settings2 } from "lucide-react";
import { EXAMPLES, simulateCoherence, simulateBranches } from "./cpu-systems-engine";
import { EmptyState, Field, LabHeader, ModelNotes, Panel, Playback, StatGrid } from "./ui";

const PREDICTOR_STATES = ["Strong not taken", "Weak not taken", "Weak taken", "Strong taken"];

export default function CpuSystemsLab() {
  const [mode, setMode] = useState<"coherence" | "branch">("coherence"),
    [example, setExample] = useState(0),
    [source, setSource] = useState(EXAMPLES[0].program),
    [step, setStep] = useState(0),
    [outcomes, setOutcomes] = useState("T T T N T N N N T T"),
    [initial, setInitial] = useState(1);
  const { frames, error } = useMemo(() => {
    try {
      return {
        frames:
          mode === "coherence"
            ? simulateCoherence(source)
            : simulateBranches(
                outcomes
                  .trim()
                  .split(/[\s,]+/)
                  .filter(Boolean)
                  .map((x) => {
                    if (!/^(T|N|1|0)$/i.test(x)) throw Error("Branch outcomes must be T/N or 1/0.");
                    return /^(T|1)$/i.test(x);
                  }),
                initial,
              ),
        error: "",
      };
    } catch (e) {
      return { frames: [], error: e instanceof Error ? e.message : String(e) };
    }
  }, [mode, source, outcomes, initial]);
  const max = Math.max(0, frames.length - 1),
    current = frames[Math.min(step, max)] as any;
  const switchMode = (next: "coherence" | "branch") => {
    setMode(next);
    setStep(0);
  };
  return (
    <div style={{ display: "grid", gap: 18 }}>
      <LabHeader
        eyebrow="INSIDE THE CPU / MEMORY AND SPECULATION"
        title="Cache coherence & branch prediction"
        description="Modify executable teaching-model programs and inspect state transitions."
        status={{ label: "MODEL, NOT HARDWARE", tone: "model" }}
      />
      <div className="workspace">
        <div className="workspace-side">
          <Panel title="EXPERIMENT" icon={<Settings2 size={16} />}>
            <div className="segmented" role="tablist" aria-label="Experiment type">
              <button
                role="tab"
                aria-selected={mode === "coherence"}
                className={mode === "coherence" ? "selected" : ""}
                onClick={() => switchMode("coherence")}
              >
                <Network size={15} /> Cache coherence
              </button>
              <button
                role="tab"
                aria-selected={mode === "branch"}
                className={mode === "branch" ? "selected" : ""}
                onClick={() => switchMode("branch")}
              >
                <GitFork size={15} /> Branch predictor
              </button>
            </div>
            {mode === "coherence" ? (
              <>
                <Field label="Scenario">
                  <select
                    value={example}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      setExample(n);
                      setSource(EXAMPLES[n].program);
                      setStep(0);
                    }}
                  >
                    {EXAMPLES.map((x, i) => (
                      <option value={i} key={x.name}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <p className="aside-copy">{EXAMPLES[example].description}</p>
                <Field label="Operations (one per line: core OP address [value])">
                  <textarea
                    className="code-input"
                    spellCheck={false}
                    value={source}
                    onChange={(e) => {
                      setSource(e.target.value);
                      setStep(0);
                    }}
                  />
                </Field>
                <p className="aside-copy">
                  <code>READ</code> loads into r0; <code>ADD</code> increments r0; <code>WRITE</code> accepts
                  a number or r0. One operation per step.
                </p>
              </>
            ) : (
              <>
                <Field label="Actual outcomes (T = taken, N = not taken)">
                  <input
                    className="code-input"
                    style={{ minHeight: 0 }}
                    value={outcomes}
                    onChange={(e) => {
                      setOutcomes(e.target.value);
                      setStep(0);
                    }}
                  />
                </Field>
                <Field label="Initial predictor state">
                  <select
                    value={initial}
                    onChange={(e) => {
                      setInitial(Number(e.target.value));
                      setStep(0);
                    }}
                  >
                    {PREDICTOR_STATES.map((x, i) => (
                      <option value={i} key={i}>
                        {x}
                      </option>
                    ))}
                  </select>
                </Field>
              </>
            )}
            {error && (
              <p role="alert" className="alert">
                {error}
              </p>
            )}
          </Panel>
          <Playback
            position={Math.min(step, max)}
            max={max}
            onChange={setStep}
            unit="Event"
            disabled={!current}
            speedMs={700}
          />
        </div>
        <div className="workspace-main">
          {!current ? (
            <EmptyState>Fix the input errors to run the simulation.</EmptyState>
          ) : mode === "coherence" ? (
            <>
              <StatGrid
                items={[
                  ["Step", current.cycle],
                  ["L1 hits", current.hits],
                  ["L1 misses", current.misses],
                  ["Bus transactions", current.busTransactions],
                ]}
              />
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))",
                  gap: 12,
                }}
              >
                {current.cores.map((c: any) => (
                  <Panel
                    key={c.id}
                    title={`CORE ${c.id} · PRIVATE L1`}
                    meta={`r0 = ${c.registers.r0} · retired ${c.retired}`}
                  >
                    {c.l1.length ? (
                      <div className="kv-list">
                        {c.l1.map((l: any) => (
                          <div key={l.tag}>
                            <span>Line {l.tag}</span>
                            <strong className={`mesi mesi-${l.state}`}>{l.state}</strong>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <EmptyState>L1 empty</EmptyState>
                    )}
                  </Panel>
                ))}
              </div>
              <Panel title="SHARED MEMORY · 64-BYTE CACHE LINES">
                <div className="kv-list">
                  {Object.entries(current.memory).map(([addr, v]) => (
                    <div key={addr}>
                      <span>memory[{addr}]</span>
                      <strong>{String(v)}</strong>
                    </div>
                  ))}
                </div>
              </Panel>
            </>
          ) : (
            <>
              <StatGrid
                items={[
                  ["Branch", current.pc],
                  ["Predictor counter", current.counter],
                  ["Next prediction", current.counter >= 2 ? "TAKEN" : "NOT TAKEN"],
                  ["Mispredictions", current.mispredictions],
                ]}
              />
              <Panel title="2-BIT PREDICTOR STATES">
                <div className="predictor-states">
                  {PREDICTOR_STATES.map((x, i) => (
                    <div
                      key={x}
                      className={i === current.counter ? "selected" : ""}
                      aria-current={i === current.counter}
                    >
                      {x}
                    </div>
                  ))}
                </div>
              </Panel>
            </>
          )}
          {current && (
            <Panel title="EVENTS" meta={`STEP ${Math.min(step, max)} / ${max}`}>
              <div className="kv-list" aria-live="polite">
                {(current.events as any[]).map((e, i) => (
                  <div key={i}>{typeof e === "string" ? e : `[${e.kind}] ${e.detail}`}</div>
                ))}
              </div>
            </Panel>
          )}
          <ModelNotes>
            <p>
              Coherence uses a single shared bus, write-through backing values, no store buffers or real
              latency. Branch prediction uses one 2-bit counter, not a modern predictor.
            </p>
            <p>
              These are deterministic architectural models, not real silicon traces. Steps are not clock
              cycles.
            </p>
          </ModelNotes>
        </div>
      </div>
    </div>
  );
}
