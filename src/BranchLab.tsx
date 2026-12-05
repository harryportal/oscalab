import { useMemo, useState } from "react";
import { AlertTriangle, GitFork, ListTree } from "lucide-react";
import { simulateBranches, type BranchFrame } from "./cpu-systems-engine";
import { Dock, ExecControls, FidelityBadges, Split, useNarrow, usePlayer } from "./workspace";
import "./coherence.css";

const STATES = ["Strong not taken", "Weak not taken", "Weak taken", "Strong taken"];
const PRESETS: [string, string][] = [
  ["Loop (taken ×7, exit)", "T T T T T T T N T T T T T T T N"],
  ["Alternating", "T N T N T N T N"],
  ["Mostly not taken", "N N N T N N N N T N"],
  ["Default mix", "T T T N T N N N T T"],
];

export default function BranchLab() {
  const narrow = useNarrow("(max-width: 1100px)");
  const [outcomes, setOutcomes] = useState(PRESETS[3][1]);
  const [initial, setInitial] = useState(1);
  const [step, setStep] = useState(0);
  const [mobileTab, setMobileTab] = useState<"input" | "machine" | "log">("machine");
  const { frames, error } = useMemo(() => {
    try {
      const parsed = outcomes
        .trim()
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((x) => {
          if (!/^(T|N|1|0)$/i.test(x)) throw Error(`“${x}” is not an outcome. Use T/N or 1/0.`);
          return /^(T|1)$/i.test(x);
        });
      if (!parsed.length) throw Error("Enter at least one outcome.");
      if (parsed.length > 64) throw Error("Enter at most 64 outcomes.");
      return { frames: simulateBranches(parsed, initial), error: "" };
    } catch (e) {
      return { frames: [] as BranchFrame[], error: e instanceof Error ? e.message : String(e) };
    }
  }, [outcomes, initial]);
  const max = Math.max(0, frames.length - 1);
  const now = frames[Math.min(step, max)];
  const prevCounter = step > 0 ? frames[step - 1].counter : initial;
  const player = usePlayer({
    position: Math.min(step, max),
    max,
    onChange: setStep,
    baseMs: 800,
    disabled: !frames.length,
  });
  const accuracy = now && step ? Math.round(((step - now.mispredictions) / step) * 100) : null;
  const status = error
    ? { label: "input error", tone: "error" as const }
    : {
        label: `${now?.mispredictions ?? 0} mispredictions${accuracy !== null ? ` · ${accuracy}% correct` : ""}`,
        tone: "idle" as const,
      };
  const reset = (fn: () => void) => {
    fn();
    setStep(0);
  };

  const inputPanel = (
    <Dock title="Outcome sequence" icon={<GitFork size={13} />}>
      <label className="field">
        <span className="field-name">Actual outcomes (T = taken, N = not taken)</span>
        <textarea
          className="code-input"
          style={{ minHeight: 90 }}
          value={outcomes}
          onChange={(e) => reset(() => setOutcomes(e.target.value))}
          spellCheck={false}
        />
      </label>
      {error && (
        <p className="alert" role="alert" style={{ marginTop: 8 }}>
          <AlertTriangle size={12} /> {error}
        </p>
      )}
      <div className="vm-presets">
        {PRESETS.map(([label, seq]) => (
          <button key={label} className="pill" onClick={() => reset(() => setOutcomes(seq))}>
            {label}
          </button>
        ))}
      </div>
      <label className="field">
        <span className="field-name">Initial predictor state</span>
        <select value={initial} onChange={(e) => reset(() => setInitial(Number(e.target.value)))}>
          {STATES.map((x, i) => (
            <option key={i} value={i}>
              {x}
            </option>
          ))}
        </select>
      </label>
      <p className="dim" style={{ fontSize: 11, lineHeight: 1.6, marginTop: 12 }}>
        One 2-bit saturating counter for a single branch. Modern predictors use many counters indexed by
        address and global history, plus target buffers; none of that is modelled.
      </p>
    </Dock>
  );

  const machinePanel = (
    <Dock title="Predictor state machine" meta={step ? `branch ${step - 1}` : "initial"}>
      {now && (
        <>
          <div className="bp-machine">
            {STATES.map((s, i) => (
              <div
                key={s}
                className={
                  "bp-state" +
                  (i === now.counter ? " on" : "") +
                  (step > 0 && i === prevCounter && i !== now.counter ? " from" : "")
                }
              >
                <span className="dim">counter {i}</span>
                <b>{s}</b>
                <span>predicts {i >= 2 ? "TAKEN" : "NOT TAKEN"}</span>
              </div>
            ))}
            <div className="bp-arrows">
              <span>← not taken (N) moves left, saturates at 0</span>
              <span>taken (T) moves right, saturates at 3 →</span>
            </div>
          </div>
          {step > 0 && (
            <div className="coh-transitions">
              <h4>Branch {step - 1}</h4>
              <div className="coh-change">
                Predicted <b>{now.predictTaken ? "taken" : "not taken"}</b> (counter {prevCounter}), actual{" "}
                <b>{now.actualTaken ? "taken" : "not taken"}</b> →{" "}
                <b
                  style={{ color: now.predictTaken === now.actualTaken ? "var(--success)" : "var(--danger)" }}
                >
                  {now.predictTaken === now.actualTaken ? "correct" : "mispredicted"}
                </b>
              </div>
              <div className="coh-change dim">
                Counter {prevCounter} → {now.counter} ({STATES[now.counter]})
              </div>
              {now.predictTaken !== now.actualTaken && (
                <div className="dim">
                  Younger speculative work would be squashed and fetch redirected to the correct path.
                </div>
              )}
            </div>
          )}
          <div className="section-title" style={{ marginTop: 16 }}>
            <h2>Prediction history</h2>
            <span>✓ correct · ✗ mispredicted</span>
          </div>
          <div className="bp-strip">
            {frames.slice(1).map((f, i) => (
              <button
                key={i}
                className={
                  "bp-cell" +
                  (f.predictTaken === f.actualTaken ? " hit" : " miss") +
                  (i + 1 === step ? " current" : "") +
                  (i + 1 > step ? " future" : "")
                }
                onClick={() => setStep(i + 1)}
                aria-label={`Branch ${i}: predicted ${f.predictTaken ? "taken" : "not taken"}, actual ${f.actualTaken ? "taken" : "not taken"}`}
              >
                <span className="dim">#{i}</span>
                <span>
                  {f.predictTaken ? "T" : "N"}/{f.actualTaken ? "T" : "N"}
                </span>
                <span>{i + 1 > step ? "" : f.predictTaken === f.actualTaken ? "✓" : "✗"}</span>
              </button>
            ))}
          </div>
          <dl className="kv" style={{ marginTop: 16 }}>
            <dt>Branches resolved</dt>
            <dd>{step}</dd>
            <dt>Mispredictions</dt>
            <dd>{now.mispredictions}</dd>
            <dt>Accuracy so far</dt>
            <dd>{accuracy !== null ? `${accuracy}%` : "—"}</dd>
          </dl>
        </>
      )}
    </Dock>
  );

  const logPanel = (
    <Dock title="Event log" icon={<ListTree size={13} />} flush>
      <div className="ev-list" style={{ height: "100%" }}>
        {frames.flatMap((f) =>
          f.events.map((e, i) => (
            <button
              key={`${f.cycle}-${i}`}
              className={
                "ev-row ev-compact" + (f.cycle === step ? " current" : f.cycle > step ? " future" : "")
              }
              onClick={() => setStep(f.cycle)}
            >
              <span className="ev-step">#{f.cycle}</span>
              <span className="ev-desc">{e}</span>
            </button>
          )),
        )}
      </div>
    </Dock>
  );

  return (
    <div className="ws">
      <div className="ws-toolbar">
        <span className="ws-title">
          <GitFork size={16} /> Branch Prediction
        </span>
        <ExecControls
          player={player}
          position={Math.min(step, max)}
          max={max}
          unit="Branch"
          status={status}
          disabled={!frames.length}
          onReset={() => setStep(0)}
        />
        <span className="spacer" />
        <FidelityBadges items={["simulated"]} compact />
      </div>
      <div className="ws-body">
        {narrow ? (
          <Dock
            tabs={[
              { id: "input" as const, label: "Outcomes" },
              { id: "machine" as const, label: "Predictor" },
              { id: "log" as const, label: "Log" },
            ]}
            tab={mobileTab}
            onTab={setMobileTab}
            flush
          >
            <div className="dock-fill">
              {mobileTab === "input" ? inputPanel : mobileTab === "machine" ? machinePanel : logPanel}
            </div>
          </Dock>
        ) : (
          <Split
            direction="vertical"
            size={160}
            min={90}
            fixed="last"
            storageKey="bp-bottom"
            label="event log"
          >
            <Split size={320} min={240} storageKey="bp-left" label="outcome column">
              {inputPanel}
              {machinePanel}
            </Split>
            {logPanel}
          </Split>
        )}
      </div>
    </div>
  );
}
