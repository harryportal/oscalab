import { useMemo, useState } from "react";
import { Cpu, Layers, MemoryStick } from "lucide-react";
import { simulateTrace, type TraceFrame } from "./unified-engine";
import { EmptyState, Field, ModelNotes, Panel, Playback, StatGrid } from "./ui";

const CONFIG = [
  ["Cores", [1, 2, 4]],
  ["Trace replicas", [1, 2, 4]],
  ["Issue width", [1, 2, 3, 4]],
  ["Time quantum", [4, 8, 12, 20]],
  ["SMT slots per core", [1, 2]],
  ["Load queue entries", [1, 2, 4, 8]],
  ["Store queue entries", [1, 2, 4, 8]],
] as const;

export default function UnifiedCpu({ trace, keyboard = true }: { trace: TraceFrame[]; keyboard?: boolean }) {
  const [cores, setCores] = useState(2),
    [threads, setThreads] = useState(2),
    [width, setWidth] = useState(2),
    [quantum, setQuantum] = useState(12),
    [hardwareThreads, setHardwareThreads] = useState(1),
    [loadQueueSize, setLoadQueueSize] = useState(4),
    [storeQueueSize, setStoreQueueSize] = useState(4),
    [branchPrediction, setBranchPrediction] = useState(true),
    [cycle, setCycle] = useState(0),
    [selected, setSelected] = useState(0);
  const frames = useMemo(
    () => simulateTrace(trace, { cores, threads, issueWidth: width, quantum, hardwareThreads, loadQueueSize, storeQueueSize, branchPrediction, maxCycles: 600 }),
    [trace, cores, threads, width, quantum, hardwareThreads, loadQueueSize, storeQueueSize, branchPrediction],
  );
  const max = frames.length - 1,
    now = frames[Math.min(cycle, max)],
    core = now.cores[Math.min(selected, now.cores.length - 1)];
  const modeledInstructions = trace.filter((frame) => frame && typeof frame.instruction === "string" && frame.instruction.trim() && !frame.instruction.startsWith("[")).slice(0, 500).length;
  const incomplete = cycle >= max && modeledInstructions > 0 && now.retiredTotal < modeledInstructions * threads;
  const reset = () => {
    setCycle(0);
    setSelected(0);
  };
  const values = [cores, threads, width, quantum, hardwareThreads, loadQueueSize, storeQueueSize],
    setters = [setCores, setThreads, setWidth, setQuantum, setHardwareThreads, setLoadQueueSize, setStoreQueueSize];
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <Panel title="Simulated CPU, caches and cores" icon={<Cpu size={16} />} meta="Simulated">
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
          <Field label="Branch prediction">
            <input type="checkbox" style={{ width: 16, height: 16, justifySelf: "start" }} checked={branchPrediction} onChange={(event) => { setBranchPrediction(event.target.checked); reset(); }} />
          </Field>
        </div>
        <p className="dim">Timing, branch recovery, queues and SIMD resources are simulated. Replicas are not observed threads; wrong-path instructions are not captured. Available SIMD values are emulated architectural snapshots.</p>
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
      {incomplete && <p className="alert" role="status">Simulation reached its cycle limit before all modeled instructions retired.</p>}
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
                  <div key={`${e.thread}-${e.id}`} style={{ display: "grid", gap: 3 }}>
                    <span>
                      <code style={{ color: "#8ab2ff" }}>
                        T{e.thread} · u{e.id} {e.unit}
                      </code>{" "}
                      <span style={{ color: e.stage === "completed" ? "#56dbb2" : "#d6e0f4" }}>
                        {e.stage}
                      </span>
                    </span>
                    <code>{e.text}</code>
                    <span className="dim">
                      deps: {e.dependencies.join(", ") || "none"} ·{" "}
                      {e.addressStatus === "unknown" ? `address unknown (${e.addressNote}) · ` : ""}
                      {e.forwarded ? "store forwarding (modelled)" : e.cache ? `${e.cache} (modelled)` : `${e.remaining} cycles left`}
                      {e.vector ? ` · ${e.vector.width}-bit${e.vector.lanes ? ` / ${e.vector.lanes} × ${e.vector.laneBits}-bit lanes` : " / lane shape unknown"}` : ""}
                    </span>
                    {e.vector && (e.vectorValues ? (
                      <div style={{ display: "grid", gap: 3, minWidth: 0, overflowWrap: "anywhere" }}>
                        <span className="dim">Emulated {e.vectorValues.register} before</span>
                        <code>{e.vectorValues.before}</code>
                        {e.vectorValues.beforeLanes.length > 0 && <code>lanes: {e.vectorValues.beforeLanes.join(", ")}</code>}
                        {e.stage === "completed" && <><span className="dim">Emulated {e.vectorValues.register} after</span><code>{e.vectorValues.after}</code>{e.vectorValues.afterLanes.length > 0 && <code>lanes: {e.vectorValues.afterLanes.join(", ")}</code>}</>}
                      </div>
                    ) : <span className="dim">{e.dest ? "Vector destination values unavailable in this trace." : "No vector destination to display."}</span>)}
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState>No instructions in flight on this core.</EmptyState>
            )}
          </div>
        </Panel>
        <Panel title={`CORE ${core?.id ?? "—"} · PIPELINE RESOURCES`} meta="Simulated">
          <StatGrid items={[
            ["SMT replicas", `${core?.threads.length ?? 0} / ${hardwareThreads}`],
            ["Load queue", `${core?.loadQueue ?? 0} / ${loadQueueSize}`],
            ["Store queue", `${core?.storeQueue ?? 0} / ${storeQueueSize}`],
            ["Branch predictions", core?.branchPredictions ?? 0],
            ["Mispredictions", core?.branchMispredictions ?? 0],
            ["Unknown outcomes", core?.branchUnknown ?? 0],
            ["SIMD issues", core?.vectorIssues ?? 0],
          ]} />
          <div className="kv-list">
            {core?.replicas.map((replica) => (
              <div key={replica.id}>T{replica.id} · next trace instruction {replica.pc} · retired {replica.retired}</div>
            ))}
          </div>
        </Panel>
        <Panel title={`CORE ${core?.id ?? "—"} · LOAD / STORE QUEUES`} meta="Simulated">
          <div className="kv-list">
            {core?.rob.filter((entry) => entry.memoryKind).length ? core.rob.filter((entry) => entry.memoryKind).map((entry) => (
              <div key={`${entry.thread}-${entry.id}`}>
                <code>T{entry.thread} · u{entry.id} · {entry.memoryKind}</code>{" · "}
                {entry.address === null ? `address ${entry.addressStatus === "unknown" ? "unknown" : "not captured"}` : `0x${entry.address.toString(16)}`}
                {entry.memorySize ? ` · ${entry.memorySize} bytes` : " · size unknown"}{" · "}{entry.stage}
                {entry.forwarded ? " · forwarded (address only)" : ""}
              </div>
            )) : <EmptyState>No memory operations in flight.</EmptyState>}
          </div>
        </Panel>
        <Panel title="Memory hierarchy" icon={<MemoryStick size={15} />}>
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
      <Panel title="Event log" icon={<Layers size={15} />} meta={`Cycle ${now.cycle}`}>
        <div className="kv-list">
          {now.events.map((e, i) => (
            <div key={i} style={{ display: "block", minWidth: 0, overflowWrap: "anywhere" }}>{e}</div>
          ))}
          {now.memoryEvents.map((e, i) => (
            <div key={`m${i}`} style={{ color: "#85d9b7", display: "block", minWidth: 0, overflowWrap: "anywhere" }}>
              Core {e.core} · T{e.thread}: address 0x{e.address.toString(16)} → {e.level} · {e.kind}
            </div>
          ))}
        </div>
      </Panel>
      <ModelNotes title="What is real and what is simulated?">
        <p>
          Captured: instructions and available architectural registers (emulated on macOS). <strong>Simulated</strong>: ROB, branch prediction and recovery, queue ordering, SIMD resources, timing, caches and core placement.
        </p>
        <p>SMT replicas are copies of one trace, not observed native threads. They share modeled core resources. For new macOS Qiling traces with SIMD instructions, XMM/YMM 0–15 values come from emulated architectural snapshots; wider or uncaptured registers remain unavailable. Lanes show floating-point or signed-integer interpretations of captured bits. SIMD latencies are illustrative.</p>
        <p>Branch outcomes are inferred by comparing the next captured address with the direct target and can be ambiguous if the target is also the fall-through. A misprediction replays younger captured-path instructions as a proxy; actual wrong-path instructions are unavailable. Store forwarding models address matches, not data values. Each instruction models at most one memory access; indirect stack operations can have additional unmodeled accesses. Unresolved addresses remain unknown. At most the first 500 traced instructions are modeled.</p>
      </ModelNotes>
    </div>
  );
}
