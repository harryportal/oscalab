import { useMemo, useState } from "react";
import { BarChart3, Code2, Cpu, GitFork, LayoutGrid, Shuffle } from "lucide-react";
import { analyzeInstruction } from "./trace-to-cpu";
import { DEFAULT_PROGRAM, simulate as simulateOoo, units } from "./ooo-engine";
import { simulateBranches } from "./cpu-systems-engine";
import { advanceMachine, createMachine } from "./multicore-engine";
import { simulateTrace } from "./unified-engine";
import { useCompiledTrace } from "./store";
import { FidelityBadges, PageHeader, Unavailable } from "./workspace";
import type { PageId } from "./ui-logic";
import "./insights.css";

type Go = (id: PageId, param?: string) => void;
type Bar = { label: string; value: number; note?: string };

function BarChart({
  data,
  format = (v) => String(v),
  max,
  unit,
}: {
  data: Bar[];
  format?: (v: number) => string;
  max?: number;
  unit?: string;
}) {
  const top = max ?? Math.max(1, ...data.map((d) => d.value));
  return (
    <div
      className="bars"
      role="img"
      aria-label={data.map((d) => `${d.label}: ${format(d.value)}${unit ? " " + unit : ""}`).join(", ")}
    >
      {data.map((d) => (
        <div key={d.label} className="bar-row">
          <span className="bar-label">{d.label}</span>
          <span className="bar-track">
            <i style={{ width: `${(d.value / top) * 100}%` }} />
          </span>
          <span className="bar-value">
            {format(d.value)}
            {unit && <small> {unit}</small>}
            {d.note && <small className="dim"> · {d.note}</small>}
          </span>
        </div>
      ))}
    </div>
  );
}

function Metric({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="metric-tile">
      <span>{label}</span>
      <strong>{value}</strong>
      {hint && <small>{hint}</small>}
    </div>
  );
}

function CompiledInsights({ go }: { go: Go }) {
  const compiled = useCompiledTrace();
  const [replicas, setReplicas] = useState(1);
  const data = useMemo(() => {
    if (!compiled) return null;
    const frames = compiled.trace;
    const idx = frames.map((f, i) => (f.instruction.startsWith("[") ? -1 : i)).filter((i) => i >= 0);
    const infos = idx.map((i) => analyzeInstruction(frames, i));
    const mix: Record<string, number> = {};
    const KIND_LABEL: Record<string, string> = {
      branch: "branch",
      call: "call",
      ret: "return",
      vector: "vector/FP",
      muldiv: "multiply/divide",
      nop: "nop",
    };
    infos.forEach((x) => {
      // Control flow first: ret/call also touch the stack but are counted as transfers.
      const k = ["branch", "call", "ret"].includes(x.kind)
        ? KIND_LABEL[x.kind]
        : x.access
          ? x.access.type === "store"
            ? "store"
            : x.access.type === "rmw"
              ? "read-modify-write"
              : "load"
          : x.kind === "alu"
            ? "integer ALU"
            : KIND_LABEL[x.kind];
      mix[k] = (mix[k] ?? 0) + 1;
    });
    const scaling = [1, 2, 4].map((cores) => {
      const sim = simulateTrace(frames, { cores, threads: replicas });
      const cycles = sim.length - 1;
      return {
        cores,
        cycles,
        ipc: cycles ? sim[sim.length - 1].retiredTotal / cycles : 0,
        final: sim[sim.length - 1],
        sim,
      };
    });
    const base = scaling[0];
    const levels: Record<string, number> = { L1: 0, L2: 0, L3: 0, DRAM: 0 };
    base.sim.forEach((s) => s.memoryEvents.forEach((m) => (levels[m.level] += 1)));
    const unknown = base.sim.reduce(
      (n, s) => n + s.events.filter((e) => e.includes("address unknown")).length,
      0,
    );
    return { count: idx.length, mix, scaling, levels, unknown, base };
  }, [compiled, replicas]);
  if (!compiled || !data)
    return (
      <Unavailable title="No compiled program yet">
        These metrics come from your latest compilation. Open{" "}
        <button className="link-button" onClick={() => go("codecpu")}>
          C++ to CPU
        </button>{" "}
        and compile; the trace is shared with this page.
      </Unavailable>
    );
  return (
    <div className="insight-grid">
      <section className="insight-card">
        <header>
          <h3>Executed instructions</h3>
          <FidelityBadges items={["emulated"]} compact />
        </header>
        <div className="metric-row">
          <Metric label="Instructions" value={data.count} hint={`-O${compiled.optimization}`} />
          <Metric
            label="Memory ops"
            value={Object.entries(data.mix)
              .filter(([k]) => /load|store|write/.test(k))
              .reduce((n, [, v]) => n + v, 0)}
            hint="excl. call/ret stack use"
          />
          <Metric
            label="Control transfers"
            value={(data.mix.branch ?? 0) + (data.mix.call ?? 0) + (data.mix.return ?? 0)}
          />
        </div>
        <BarChart data={Object.entries(data.mix).map(([label, value]) => ({ label, value }))} />
        <p className="insight-note">
          Counted from the real instruction trace ({compiled.backend ?? "local backend"}).
        </p>
      </section>
      <section className="insight-card">
        <header>
          <h3>Simulated cycles and IPC</h3>
          <FidelityBadges items={["simulated"]} compact />
        </header>
        <label className="tb-readout">
          Trace replicas{" "}
          <select
            className="tb-select"
            value={replicas}
            onChange={(e) => setReplicas(Number(e.target.value))}
          >
            {[1, 2, 4].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <BarChart
          data={data.scaling.map((s) => ({
            label: `${s.cores} core${s.cores > 1 ? "s" : ""}`,
            value: s.cycles,
            note: `IPC ${s.ipc.toFixed(2)}`,
          }))}
          unit="cycles"
        />
        <p className="insight-note">
          The unified educational model replays {replicas} independent cop{replicas > 1 ? "ies" : "y"} of the
          trace. Extra cores only help when there are more replicas to run. Not hardware cycles.
        </p>
      </section>
      <section className="insight-card">
        <header>
          <h3>Cache hierarchy (1 core)</h3>
          <FidelityBadges items={["simulated"]} compact />
        </header>
        <BarChart
          data={Object.entries(data.levels).map(([label, value]) => ({ label, value }))}
          unit="accesses"
        />
        <div className="metric-row">
          <Metric label="DRAM requests" value={data.base.final.dramRequests} />
          <Metric label="Unresolved addresses" value={data.unknown} hint="not modelled" />
        </div>
        <p className="insight-note">
          Levels are where the model found each inferred line (cold misses go to DRAM). Real hit rates require
          hardware counters.
        </p>
      </section>
      <section className="insight-card">
        <header>
          <h3>Core activity (4 cores)</h3>
          <FidelityBadges items={["simulated"]} compact />
        </header>
        <BarChart
          data={data.scaling[2].final.cores.map((c) => ({
            label: `core ${c.id}`,
            value: c.retired,
            note: `${c.stalls} stalls · ${c.switches} switches`,
          }))}
          unit="retired"
        />
        <p className="insight-note">
          With {replicas} replica{replicas > 1 ? "s" : ""}, idle cores retire nothing; raise the replica count
          to load them.
        </p>
      </section>
    </div>
  );
}

function OooInsights() {
  const sweep = useMemo(
    () =>
      [1, 2, 3, 4].map((width) => {
        const frames = simulateOoo(DEFAULT_PROGRAM, { width, robSize: 8 });
        const last = frames[frames.length - 1];
        const busy: Record<string, number> = { ALU: 0, MUL: 0, LSU: 0 };
        last.entries.forEach((e) => {
          if (e.issuedAt !== null && e.completedAt !== null) busy[units[e.op]] += e.completedAt - e.issuedAt;
        });
        return { width, cycles: last.cycle, ipc: last.retired / last.cycle, busy };
      }),
    [],
  );
  return (
    <div className="insight-grid">
      <section className="insight-card">
        <header>
          <h3>Dispatch width vs. cycles</h3>
          <FidelityBadges items={["simulated"]} compact />
        </header>
        <BarChart
          data={sweep.map((s) => ({
            label: `width ${s.width}`,
            value: s.cycles,
            note: `IPC ${s.ipc.toFixed(2)}`,
          }))}
          unit="cycles"
        />
        <p className="insight-note">
          Default 7-µop program, ROB 8. Widths 3 and 4 finish in the same number of cycles: beyond that the
          dependency chain (MUL → ADD → ADD) and unit latencies limit speed-up, not the front end.
        </p>
      </section>
      <section className="insight-card">
        <header>
          <h3>Execution-unit occupancy (width 2)</h3>
          <FidelityBadges items={["simulated"]} compact />
        </header>
        <BarChart
          data={Object.entries(sweep[1].busy).map(([label, value]) => ({
            label,
            value: Math.round((value / sweep[1].cycles) * 100),
          }))}
          max={100}
          format={(v) => `${v}%`}
        />
        <p className="insight-note">Busy cycles from issue to completion divided by total cycles.</p>
      </section>
    </div>
  );
}

function BranchInsights() {
  const rows = useMemo(() => {
    const seqs: [string, string][] = [
      ["Loop (taken ×7, exit)", "T T T T T T T N T T T T T T T N"],
      ["Alternating", "T N T N T N T N"],
      ["Mostly not taken", "N N N T N N N N T N"],
      ["Default mix", "T T T N T N N N T T"],
    ];
    return seqs.map(([label, s]) => {
      const outcomes = s.split(" ").map((x) => x === "T");
      const frames = simulateBranches(outcomes, 1);
      const miss = frames[frames.length - 1].mispredictions;
      return {
        label,
        value: Math.round(((outcomes.length - miss) / outcomes.length) * 100),
        note: `${miss}/${outcomes.length} mispredicted`,
      };
    });
  }, []);
  return (
    <section className="insight-card">
      <header>
        <h3>2-bit predictor accuracy by pattern</h3>
        <FidelityBadges items={["simulated"]} compact />
      </header>
      <BarChart data={rows} max={100} format={(v) => `${v}%`} />
      <p className="insight-note">
        Starting from Weak not taken. Alternating patterns defeat a single 2-bit counter; real predictors use
        history to catch them.
      </p>
    </section>
  );
}

function MulticoreInsights() {
  const rows = useMemo(
    () =>
      (
        [
          [2, "RR"],
          [4, "RR"],
          [4, "FIFO"],
        ] as const
      ).map(([cores, policy]) => {
        let m = createMachine(cores, 6, 5, policy);
        for (let i = 0; i < 3000 && !m.threads.every((t) => t.finished); i++) m = advanceMachine(m);
        return {
          label: `${cores} cores · ${policy}`,
          cycles: m.cycle,
          coherence: m.coherence,
          retired: m.completed,
        };
      }),
    [],
  );
  return (
    <section className="insight-card">
      <header>
        <h3>Multicore: cycles and coherence traffic</h3>
        <FidelityBadges items={["simulated"]} compact />
      </header>
      <BarChart
        data={rows.map((r) => ({ label: r.label, value: r.cycles, note: `${r.coherence} coherence msgs` }))}
        unit="cycles"
      />
      <p className="insight-note">
        Six threads sharing one cache line, quantum 5. More cores finish sooner but generate more coherence
        transactions on the shared line.
      </p>
    </section>
  );
}

export default function Insights({ go }: { go: Go }) {
  const [tab, setTab] = useState<"program" | "ooo" | "systems">("program");
  return (
    <>
      <PageHeader
        eyebrow="Workbench"
        title="Performance & Insights"
        description="Metrics from OS Lab's execution sources. Counts from the real trace are labelled Emulated; cycles, IPC, cache levels and predictor accuracy come from educational simulators and are never hardware measurements."
        fidelity={["emulated", "simulated"]}
      />
      <div className="tabs" role="tablist" style={{ marginBottom: 16 }}>
        <button role="tab" aria-selected={tab === "program"} onClick={() => setTab("program")}>
          <Code2 size={13} /> Compiled program
        </button>
        <button role="tab" aria-selected={tab === "ooo"} onClick={() => setTab("ooo")}>
          <Shuffle size={13} /> Out-of-order core
        </button>
        <button role="tab" aria-selected={tab === "systems"} onClick={() => setTab("systems")}>
          <LayoutGrid size={13} /> Prediction & multicore
        </button>
      </div>
      {tab === "program" ? (
        <CompiledInsights go={go} />
      ) : tab === "ooo" ? (
        <OooInsights />
      ) : (
        <div className="insight-grid">
          <BranchInsights />
          <MulticoreInsights />
        </div>
      )}
      <div className="section-title">
        <h2>Not available</h2>
      </div>
      <div className="insight-grid">
        <Unavailable title="Hardware performance counters">
          Real cycle counts, cache misses and branch mispredictions need PMU access (e.g. Linux perf). The
          macOS backend emulates instructions in Unicorn, which has no timing, so OS Lab does not report them.
        </Unavailable>
        <Unavailable title="Power and frequency">Not measured or modelled by any OS Lab engine.</Unavailable>
      </div>
      <p className="insight-note" style={{ marginTop: 16 }}>
        <BarChart3 size={12} /> <Cpu size={12} /> <GitFork size={12} /> Open any experiment to explore these
        numbers interactively.
      </p>
    </>
  );
}
