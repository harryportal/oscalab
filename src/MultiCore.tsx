import { useEffect, useMemo, useState } from "react";
import { Activity, Cpu, Play, Pause, RotateCcw, StepForward, StepBack, Info, Layers } from "lucide-react";
import { advanceMachine, createMachine, validateMachine, type Machine } from "./multicore-engine";
import "./multicore.css";
import { useLabActive, usePlaybackKeys } from "./ui";
const palette: { [k: string]: string } = { M: "#fb8b71", E: "#e9bd66", S: "#6baaf8", I: "#647083" };
export default function MultiCore() {
  const [coreCount, setCoreCount] = useState(4),
    [threadCount, setThreadCount] = useState(6),
    [quantum, setQuantum] = useState(5),
    [policy, setPolicy] = useState<"RR" | "FIFO">("RR");
  const [history, setHistory] = useState<Machine[]>(() => [createMachine()]);
  const [tick, setTick] = useState(0),
    [playing, setPlaying] = useState(false),
    [speed, setSpeed] = useState(350),
    [selected, setSelected] = useState(0);
  const m = history[tick];
  const selectedCore = m.cores[Math.min(selected, m.cores.length - 1)];
  const reset = (cores = coreCount, threads = threadCount, q = quantum, p = policy) => {
    setPlaying(false);
    setHistory([createMachine(cores, threads, q, p)]);
    setTick(0);
    setSelected(0);
  };
  const step = () => {
    setHistory((old) => {
      const next = old.slice(0, tick + 1);
      next.push(advanceMachine(next[next.length - 1]));
      return next;
    });
    setTick((t) => t + 1);
  };
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setHistory((old) => [...old, advanceMachine(old[old.length - 1])]);
      setTick((t) => t + 1);
    }, speed);
    return () => clearInterval(timer);
  }, [playing, speed]);
  const finished = m.threads.every((t) => t.finished);
  useEffect(() => {
    if (finished) setPlaying(false);
  }, [finished]);
  const errors = useMemo(() => validateMachine(m), [m]);
  const labActive = useLabActive();
  useEffect(() => {
    if (!labActive) setPlaying(false);
  }, [labActive]);
  usePlaybackKeys((action) => {
    if (action === "toggle") {
      if (!finished) setPlaying((v) => !v);
      return;
    }
    setPlaying(false);
    if (action === "back") setTick((t) => Math.max(0, t - 1));
    else if (action === "start") setTick(0);
    else if (action === "end") setTick(history.length - 1);
    else if (tick < history.length - 1) setTick((t) => t + 1);
    else if (!finished) step();
  });
  return (
    <div className="mc-page">
      <div className="mc-heading">
        <div>
          <div className="eyebrow">MICROARCHITECTURE / CYCLE-STEPPED SYSTEM</div>
          <h1>Multicore execution engine</h1>
          <p>
            All cores advance on every simulated clock tick. Follow in-flight instructions, scheduler
            dispatch, cache coherence and shared memory.
          </p>
        </div>
        <span className="mc-live">
          <Activity size={15} /> PARALLEL CYCLE MODEL
        </span>
      </div>
      <div className="mc-toolbar">
        <label>
          CPU cores{" "}
          <select
            value={coreCount}
            onChange={(e) => {
              const v = Number(e.target.value);
              setCoreCount(v);
              reset(v);
            }}
          >
            <option value={2}>2 cores</option>
            <option value={4}>4 cores</option>
          </select>
        </label>
        <label>
          OS threads{" "}
          <select
            value={threadCount}
            onChange={(e) => {
              const v = Number(e.target.value);
              setThreadCount(v);
              reset(coreCount, v);
            }}
          >
            {[2, 4, 6, 8].map((n) => (
              <option key={n} value={n}>
                {n} threads
              </option>
            ))}
          </select>
        </label>
        <label>
          Scheduler{" "}
          <select
            value={policy}
            onChange={(e) => {
              const p = e.target.value as "RR" | "FIFO";
              setPolicy(p);
              reset(coreCount, threadCount, quantum, p);
            }}
          >
            <option value="RR">Round Robin</option>
            <option value="FIFO">FIFO / nonpreemptive</option>
          </select>
        </label>
        <label>
          Quantum{" "}
          <select
            value={quantum}
            onChange={(e) => {
              const q = Number(e.target.value);
              setQuantum(q);
              reset(coreCount, threadCount, q);
            }}
          >
            {[3, 5, 10, 20].map((n) => (
              <option key={n} value={n}>
                {n} cycles
              </option>
            ))}
          </select>
        </label>
        <label>
          Playback{" "}
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            <option value={900}>Slow</option>
            <option value={350}>Normal</option>
            <option value={100}>Fast</option>
          </select>
        </label>
        <span className="mc-counter">Cycle {m.cycle}</span>
      </div>
      <div className="mc-layout">
        <section className="mc-machine">
          <div className="mc-section-title">
            <Cpu size={17} /> CPU PACKAGE <small>select a core to inspect</small>
          </div>
          <div className="mc-die">
            <div className="mc-coregrid">
              {m.cores.map((c) => (
                <button
                  key={c.id}
                  className={`mc-core ${selected === c.id ? "selected" : ""} ${m.transfers.some((t) => t.from === `C${c.id}` || t.to === `C${c.id}`) ? "pulsing" : ""}`}
                  onClick={() => setSelected(c.id)}
                >
                  <div className="mc-corehead">
                    <b>CORE {c.id}</b>
                    <span>{c.running ?? "IDLE"}</span>
                  </div>
                  <div className="mc-pipeline">
                    {["FETCH", "DECODE", "EXECUTE", "RETIRE"].map((stage, i) => (
                      <span
                        key={stage}
                        className={c.stages[i] ? "hot" : ""}
                        title={c.stages[i] ? `${c.stages[i]!.inst.thread} ${c.stages[i]!.inst.op}` : "Empty"}
                      >
                        {c.stages[i] ? `${c.stages[i]!.inst.op}` : stage}
                      </span>
                    ))}
                  </div>
                  <div className="mc-l1">
                    <span>L1D / LINE X</span>
                    <strong className={`mc-state state-${c.cache.state}`}>{c.cache.state}</strong>
                  </div>
                  <div className="mc-cacheval">
                    {c.cache.state === "I" ? "Invalid" : `Value ${c.cache.value}`}
                  </div>
                  <div className="mc-l2">PRIVATE L2 · ABSTRACTED</div>
                </button>
              ))}
            </div>
            <div className="mc-fabric">
              <span>COHERENCE FABRIC / SIMULATED TRANSFERS</span>
              <div className="mc-fabricline" />
              <strong>
                {m.transfers.length
                  ? m.transfers.map((t) => `${t.from} → ${t.to}: ${t.kind}`).join(" · ")
                  : "No coherence messages this cycle"}
              </strong>
            </div>
            <div className="mc-llc">
              <Layers size={20} />
              <div>
                <b>SHARED L3 / LAST-LEVEL CACHE</b>
                <small>Cache line X · last written-back value</small>
              </div>
              <strong>{m.llc}</strong>
            </div>
            <div className="mc-controller">
              MEMORY CONTROLLER <span>⇄</span> DRAM (BACKING VALUE): <b>{m.memory}</b>
            </div>
          </div>
          <div className="mc-controls">
            <button onClick={() => setPlaying((v) => !v)} disabled={finished}>
              {playing ? <Pause size={17} /> : <Play size={17} />} {playing ? "Pause" : "Play"}
            </button>
            <button
              onClick={() => {
                setPlaying(false);
                setTick((t) => Math.max(0, t - 1));
              }}
              disabled={tick === 0}
            >
              <StepBack size={17} /> Back
            </button>
            <button
              onClick={() => {
                setPlaying(false);
                if (tick < history.length - 1) setTick((t) => t + 1);
                else step();
              }}
              disabled={finished}
            >
              <StepForward size={17} /> Cycle +1
            </button>
            <button onClick={() => reset()}>
              <RotateCcw size={16} /> Reset
            </button>
            <input
              aria-label="Cycle history"
              type="range"
              min={0}
              max={history.length - 1}
              value={tick}
              onChange={(e) => {
                setPlaying(false);
                setTick(Number(e.target.value));
              }}
            />
          </div>
          <div className="mc-explanation">
            <Info size={18} />
            <div>
              <b>
                Cycle {m.cycle} · {finished ? "Workload complete" : "Parallel execution"}
              </b>
              <p>{m.events.join(" · ") || "Press Cycle +1 to advance all cores together."}</p>
            </div>
          </div>
        </section>
        <aside className="mc-inspect">
          <div className="mc-inspector">
            <div className="mc-section-title">CORE {selectedCore.id} / LIVE INSPECTOR</div>
            <div className="mc-metric">
              <span>OS thread</span>
              <b>{selectedCore.running ?? "Idle"}</b>
            </div>
            <div className="mc-metric">
              <span>Quantum elapsed</span>
              <b>{selectedCore.quantumUsed} cycles</b>
            </div>
            <div className="mc-metric">
              <span>Retired instructions</span>
              <b>{selectedCore.retired}</b>
            </div>
            <div className="mc-metric">
              <span>Execution wait cycles</span>
              <b>{selectedCore.stalled}</b>
            </div>
            <div className="mc-metric">
              <span>Dispatches</span>
              <b>{selectedCore.switches}</b>
            </div>
            <div className="mc-metric">
              <span>Cache line X</span>
              <b style={{ color: palette[selectedCore.cache.state] }}>{selectedCore.cache.state}</b>
            </div>
            {selectedCore.stages.map((slot, i) => (
              <div className="mc-metric" key={i}>
                <span>{["Fetch", "Decode", "Execute", "Retire"][i]}</span>
                <b>{slot ? `${slot.inst.thread} · ${slot.inst.op}` : "—"}</b>
              </div>
            ))}
          </div>
          <div className="mc-inspector">
            <div className="mc-section-title">OS RUN QUEUE</div>
            <div className="mc-metric">
              <span>Waiting</span>
              <b>{m.queue.join(" → ") || "Empty"}</b>
            </div>
            {m.threads.map((t) => (
              <div key={t.id} className="mc-metric">
                <span>
                  {t.id} {t.finished ? "✓" : t.core !== null ? `on C${t.core}` : "ready"}
                </span>
                <b>
                  PC {t.pc} · R0 {t.reg}
                </b>
              </div>
            ))}
          </div>
          <div className="mc-inspector">
            <div className="mc-section-title">SYSTEM COUNTERS</div>
            <div className="mc-metric">
              <span>Retired instructions</span>
              <b>{m.completed}</b>
            </div>
            <div className="mc-metric">
              <span>Coherence transactions</span>
              <b>{m.coherence}</b>
            </div>
            <div className="mc-metric">
              <span>DRAM / LLC backing</span>
              <b>
                {m.memory} / {m.llc}
              </b>
            </div>
            <div className="mc-legend">
              {(["M", "E", "S", "I"] as const).map((s) => (
                <span key={s}>
                  <i className={`state-${s}`} /> {s} ·{" "}
                  {({ M: "Modified", E: "Exclusive", S: "Shared", I: "Invalid" } as const)[s]}
                </span>
              ))}
            </div>
            {errors.length > 0 && (
              <p style={{ color: "#fb8b71" }}>Invariant violation: {errors.join(", ")}</p>
            )}
          </div>
          <div className="mc-inspector">
            <div className="mc-section-title">CYCLE EVENT LOG</div>
            <div className="mc-log">
              {m.log.length ? (
                m.log.map((x, i) => <div key={i}>{x}</div>)
              ) : (
                <div>Step forward to start the simulation.</div>
              )}
            </div>
          </div>
        </aside>
      </div>
      <div className="mc-disclaimer">
        <b>Model fidelity:</b> Each tick advances all cores, with a four-stage in-order pipeline and
        simplified execution latencies. Threads are dispatched by a real simulated ready queue, with
        quantum-based preemption at drained pipeline boundaries. A single cache line uses MESI-inspired
        coherence and writeback; L2 is illustrated but not separately timed. This is a deterministic
        educational simulator, not a cycle-accurate x86/Arm microarchitecture, hardware emulator, or real
        concurrent execution on your host CPU.
      </div>
    </div>
  );
}
