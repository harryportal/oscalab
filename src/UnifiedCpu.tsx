import { useMemo, useState } from "react";
import { Cpu, Layers, MemoryStick } from "lucide-react";
import { simulateTrace, type TraceFrame } from "./unified-engine";
import { EmptyState, Field, ModelNotes, Panel, Playback, StatGrid } from "./ui";

const CONFIG = [
  ["Cores", [1, 2, 4]],
  ["Trace replicas", [1, 2, 4]],
  ["Issue width", [1, 2, 3, 4]],
  ["Time quantum", [4, 8, 12, 20]],
] as const;

export default function UnifiedCpu({ trace, keyboard = true }: { trace: TraceFrame[]; keyboard?: boolean }) {
  const [cores, setCores] = useState(2),
    [threads, setThreads] = useState(2),
    [width, setWidth] = useState(2),
    [quantum, setQuantum] = useState(12),
    [cycle, setCycle] = useState(0),
    [selected, setSelected] = useState(0);
  const frames = useMemo(
    () => simulateTrace(trace, { cores, threads, issueWidth: width, quantum, maxCycles: 600 }),
    [trace, cores, threads, width, quantum],
  );
  const max = frames.length - 1,
    now = frames[Math.min(cycle, max)],
    core = now.cores[Math.min(selected, now.cores.length - 1)];
  const reset = () => {
    setCycle(0);
    setSelected(0);
  };
  const values = [cores, threads, width, quantum],
    setters = [setCores, setThreads, setWidth, setQuantum];
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <Panel title="SIMULATED CPU / CACHE / MULTICORE" icon={<Cpu size={16} />} meta="EDUCATIONAL MODEL">
        <div className="field-row">
          {CONFIG.map(([name, choices], i) => (
            <Field key={name} label={name}>
              <select
                value={values[i]}
                onChange={(e) => {
                  setters[i](Number(e.target.value));
                  reset();
                }}
              >
                {choices.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </Field>
          ))}
        </div>
      </Panel>
      <Playback
        position={Math.min(cycle, max)}
        max={max}
        onChange={setCycle}
        unit="Cycle"
        keyboard={keyboard}
        speedMs={250}
        sticky
      />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 10 }}>
        {now.cores.map((c) => (
          <button
            key={c.id}
            className={"core-card" + (core?.id === c.id ? " selected" : "")}
            aria-pressed={core?.id === c.id}
            onClick={() => setSelected(c.id)}
          >
            <span className="core-card-head">
              CORE {c.id} · {c.thread}
            </span>
            <strong>
              {c.rob.length} <small>in-flight</small>
            </strong>
            <span>
              Retired {c.retired} · Stalls {c.stalls} · Switches {c.switches}
            </span>
            <span className="core-card-l1">L1 lines: {c.l1.join(", ") || "empty"}</span>
          </button>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", gap: 12 }}>
        <Panel title={`CORE ${core?.id ?? "—"} · REORDER BUFFER`}>
          <div style={{ maxHeight: 280, overflow: "auto" }}>
            {core?.rob.length ? (
              <div className="kv-list">
                {core.rob.map((e) => (
                  <div key={e.id} style={{ display: "grid", gap: 3 }}>
                    <span>
                      <code style={{ color: "#8ab2ff" }}>
                        u{e.id} {e.unit}
                      </code>{" "}
                      <span style={{ color: e.stage === "completed" ? "#56dbb2" : "#d6e0f4" }}>
                        {e.stage}
                      </span>
                    </span>
                    <code>{e.text}</code>
                    <span className="dim">
                      deps: {e.dependencies.join(", ") || "none"} ·{" "}
                      {e.addressStatus === "unknown" ? `address unknown (${e.addressNote}) · ` : ""}
                      {e.cache ? `${e.cache} (modelled)` : `${e.remaining} cycles left`}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState>No instructions in flight on this core.</EmptyState>
            )}
          </div>
        </Panel>
        <Panel title="MEMORY HIERARCHY" icon={<MemoryStick size={15} />}>
          <StatGrid
            items={[
              ["Core L1", `${core?.l1.length ?? 0} / 4`],
              ["Shared L2", `${now.l2.length} / 12`],
              ["Shared L3", `${now.l3.length} / 32`],
              ["DRAM requests", now.dramRequests],
              ["Retired (all)", now.retiredTotal],
            ]}
          />
        </Panel>
      </div>
      <Panel title="EVENT LOG" icon={<Layers size={15} />} meta={`CYCLE ${now.cycle}`}>
        <div className="kv-list">
          {now.events.map((e, i) => (
            <div key={i}>{e}</div>
          ))}
          {now.memoryEvents.map((e, i) => (
            <div key={`m${i}`} style={{ color: "#85d9b7" }}>
              Core {e.core}: address 0x{e.address.toString(16)} → {e.level}
            </div>
          ))}
        </div>
      </Panel>
      <ModelNotes title="What is real and what is simulated?">
        <p>
          Instruction bytes and architectural registers come from Clang + Unicorn/ptrace. ROB state,
          dependencies, cycle timings, cache hits and core placement are <strong>simulated</strong>.
        </p>
        <p>
          Additional replicas replay independent copies of the captured trace; they are not native threads. A
          simplified time-slice scheduler switches only after draining a core's in-flight instructions.
        </p>
        <p>
          Memory references are inferred only when simple bracketed addressing can be resolved from the trace;
          other accesses are shown as unknown and not counted. No hardware performance counters are used.
        </p>
      </ModelNotes>
    </div>
  );
}
