import { useMemo, useState } from "react";
import { Cpu, Settings2, ListOrdered } from "lucide-react";
import { DEFAULT_PROGRAM, simulate } from "./ooo-engine";
import { EmptyState, Field, LabHeader, ModelNotes, Panel, Playback, StatGrid } from "./ui";

const stageColor: Record<string, string> = { retired: "#6ee7b7", executing: "#facc15" };

export default function OoOLab() {
  const [source, setSource] = useState(DEFAULT_PROGRAM),
    [width, setWidth] = useState(2),
    [robSize, setRobSize] = useState(8),
    [cycle, setCycle] = useState(0);
  const { frames, error } = useMemo(() => {
    try {
      return { frames: simulate(source, { width, robSize }), error: "" };
    } catch (e) {
      return { frames: [], error: e instanceof Error ? e.message : String(e) };
    }
  }, [source, width, robSize]);
  const max = Math.max(0, frames.length - 1),
    frame = frames[Math.min(cycle, max)];
  const active = frame?.entries.filter((e) => e.stage !== "retired") ?? [];
  const total = frames[frames.length - 1]?.entries.length ?? 0;
  return (
    <div style={{ display: "grid", gap: 18 }}>
      <LabHeader
        eyebrow="INSIDE THE CPU / CYCLE-STEPPED MICROARCHITECTURE"
        title="Out-of-order execution engine"
        description="Explore register renaming, true dependencies, execution-unit contention and in-order retirement in a deterministic simulated CPU."
        status={{ label: "MODEL, NOT HARDWARE", tone: "model" }}
      />
      <div className="workspace">
        <div className="workspace-side">
          <Panel title="MICRO-OP PROGRAM" icon={<Settings2 size={16} />}>
            <textarea
              className="code-input"
              spellCheck={false}
              aria-label="Micro-op program"
              aria-describedby="ooo-syntax"
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                setCycle(0);
              }}
            />
            <p id="ooo-syntax" className="aside-copy">
              <code>MOV dst, src</code>
              {" · "}
              <code>ADD/MUL dst, a, b</code>
              {" · "}
              <code>LOAD dst, address</code>. Registers r0–r7; memory[100]=42, memory[104]=13.
            </p>
            <div className="field-row">
              <Field label="Dispatch / retire width">
                <select
                  value={width}
                  onChange={(e) => {
                    setWidth(Number(e.target.value));
                    setCycle(0);
                  }}
                >
                  {[1, 2, 3, 4].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </Field>
              <Field label="ROB capacity">
                <select
                  value={robSize}
                  onChange={(e) => {
                    setRobSize(Number(e.target.value));
                    setCycle(0);
                  }}
                >
                  {[4, 8, 16, 32].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </Field>
            </div>
            {error && (
              <p role="alert" className="alert">
                {error}
              </p>
            )}
          </Panel>
          <Playback
            position={Math.min(cycle, max)}
            max={max}
            onChange={setCycle}
            unit="Cycle"
            disabled={!frame}
            onReset={() => {
              setCycle(0);
              setSource(DEFAULT_PROGRAM);
            }}
            resetLabel="Restore example"
          />
        </div>
        <div className="workspace-main">
          {frame ? (
            <>
              <StatGrid
                items={[
                  ["Clock", `${frame.cycle} / ${max}`],
                  ["Retired", `${frame.retired} / ${total}`],
                  ["ROB occupancy", `${active.length} / ${robSize}`],
                  ["Fetch PC", frame.pc],
                ]}
              />
              <Panel title="REORDER BUFFER / LIVE INSTRUCTIONS" icon={<Cpu size={16} />}>
                {frame.entries.length ? (
                  <div className="data-table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          {[
                            "µop",
                            "Instruction",
                            "Sources",
                            "Dest",
                            "State",
                            "Issued",
                            "Completed",
                            "Retired",
                          ].map((x) => (
                            <th key={x}>{x}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {frame.entries.map((e) => (
                          <tr
                            key={e.id}
                            className={
                              e.stage === "executing"
                                ? "row-executing"
                                : e.stage === "done"
                                  ? "row-current"
                                  : ""
                            }
                          >
                            <td>u{e.id}</td>
                            <td>{e.text.split("|")[0]}</td>
                            <td>{e.deps.map((d) => `p${d}`).join(", ") || "—"}</td>
                            <td>p{e.physical}</td>
                            <td style={{ color: stageColor[e.stage] ?? "#b8c9e6" }}>
                              {e.stage}
                              {e.stage === "executing" ? ` (${e.remaining})` : ""}
                            </td>
                            <td>{e.issuedAt ?? "—"}</td>
                            <td>{e.completedAt ?? "—"}</td>
                            <td>{e.retiredAt ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState icon={<ListOrdered size={18} />}>
                    The reorder buffer is empty. Press <kbd>→</kbd> or <b>Next cycle</b> to fetch and dispatch
                    the first micro-ops.
                  </EmptyState>
                )}
              </Panel>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))",
                  gap: 14,
                }}
              >
                <Panel title="REGISTER ALIAS TABLE">
                  <div className="kv-list">
                    {Object.entries(frame.rat).map(([r, p]) => (
                      <div key={r}>
                        <span>
                          {r} → p{p}
                        </span>
                        <span>{p in frame.physical ? frame.physical[p] : "pending"}</span>
                      </div>
                    ))}
                  </div>
                </Panel>
                <Panel title="ARCHITECTURAL REGISTERS">
                  <div className="kv-list">
                    {Object.entries(frame.architectural).map(([r, v]) => (
                      <div key={r}>
                        <span>{r}</span>
                        <strong>{v}</strong>
                      </div>
                    ))}
                  </div>
                </Panel>
                <Panel title="CYCLE EVENT LOG">
                  <div className="kv-list">
                    {frame.events.map((e, i) => (
                      <div key={i}>{e}</div>
                    ))}
                  </div>
                </Panel>
              </div>
            </>
          ) : (
            <EmptyState>Fix the program errors to run the simulation.</EmptyState>
          )}
          <ModelNotes>
            <p>
              Latency: ALU 1, MUL 3, LOAD 4 cycles. One operation per execution-unit class can issue per
              cycle. Retirement occurs in order.
            </p>
            <p>
              This is a small teaching ISA, not compiled x86. No speculation, branch prediction, real cache or
              precise x86 decoding.
            </p>
          </ModelNotes>
        </div>
      </div>
    </div>
  );
}
