import { useMemo, useState } from "react";
import { AlertTriangle, ListTree, Search, Shuffle } from "lucide-react";
import CodeEditor from "./CodeEditor";
import { DEFAULT_PROGRAM, latency, simulate, units, type Entry, type Snapshot } from "./ooo-engine";
import { Dock, ExecControls, FidelityBadges, Split, Unavailable, useNarrow, usePlayer } from "./workspace";
import "./workbench.css";

type Center = "timeline" | "rob" | "rs" | "units" | "deps";
type Bottom = "events" | "retire";
const UNITS = ["ALU", "MUL", "LSU"];

function when(at: number | null, now: number) {
  if (at === null) return "—";
  return at <= now ? `cycle ${at}` : <span className="dim">cycle {at} (upcoming)</span>;
}
/** Maps µop id (instruction index) to its 1-based line in the editor, skipping blank/comment lines. */
function lineMap(source: string) {
  const map: number[] = [];
  source.split("\n").forEach((line, i) => {
    if (
      line
        .replace(/#.*/, "")
        .replace(/\/\/.*/, "")
        .trim()
    )
      map.push(i + 1);
  });
  return map;
}

export default function OooWorkspace() {
  const narrow = useNarrow();
  const [source, setSource] = useState(DEFAULT_PROGRAM);
  const [width, setWidth] = useState(2);
  const [robSize, setRobSize] = useState(8);
  const [cycle, setCycle] = useState(0);
  const [selected, setSelected] = useState(0);
  const [center, setCenter] = useState<Center>("timeline");
  const [right, setRight] = useState<"uop" | "regs">("uop");
  const [bottom, setBottom] = useState<Bottom>("events");
  const [mobileTab, setMobileTab] = useState<"program" | "exec" | "state" | "log">("exec");
  const { frames, error } = useMemo(() => {
    try {
      return { frames: simulate(source, { width, robSize }), error: "" };
    } catch (e) {
      return { frames: [] as Snapshot[], error: e instanceof Error ? e.message : String(e) };
    }
  }, [source, width, robSize]);
  const max = Math.max(0, frames.length - 1);
  const now = frames[Math.min(cycle, max)];
  const final = frames[max];
  const lines = useMemo(() => lineMap(source), [source]);
  const dispatchedAt = useMemo(() => {
    const at: Record<number, number> = {};
    frames.forEach((f) => f.entries.forEach((e) => (at[e.id] ??= f.cycle)));
    return at;
  }, [frames]);
  const player = usePlayer({
    position: Math.min(cycle, max),
    max,
    onChange: setCycle,
    baseMs: 700,
    disabled: !frames.length,
  });
  const reset = (next: () => void) => {
    next();
    setCycle(0);
    setSelected(0);
  };
  const uop = now?.entries.find((e) => e.id === selected) ?? null;
  const finalUop = final?.entries.find((e) => e.id === selected) ?? null;
  const producers = finalUop ? final.entries.filter((e) => finalUop.deps.includes(e.physical)) : [];
  const consumers = finalUop ? final.entries.filter((e) => e.deps.includes(finalUop.physical)) : [];
  const relatedIds = new Set([...producers, ...consumers].map((e) => e.id));
  const inFlight = now?.entries.filter((e) => e.stage !== "retired") ?? [];
  const retiredCount = now?.retired ?? 0;
  const ipc = now && now.cycle ? (retiredCount / now.cycle).toFixed(2) : "—";
  const status = error
    ? { label: "program error", tone: "error" as const }
    : { label: `${retiredCount}/${final?.entries.length ?? 0} retired · IPC ${ipc}`, tone: "idle" as const };
  const select = (id: number) => setSelected(id);

  const programPanel = (
    <Dock title="Micro-op program" icon={<Shuffle size={13} />} meta="teaching ISA" flush>
      <div className="wb-editor" style={{ height: error ? "calc(100% - 120px)" : "calc(100% - 92px)" }}>
        <CodeEditor
          label="Micro-op program"
          language="plain"
          value={source}
          onChange={(v) => reset(() => setSource(v))}
          currentLine={lines[selected] ?? null}
          relatedLines={[...relatedIds].map((id) => lines[id]).filter(Boolean)}
          onLineClick={(line) => {
            const id = lines.indexOf(line);
            if (id >= 0) select(id);
          }}
        />
      </div>
      <div className="ooo-syntax">
        <code>MOV dst, src</code> · <code>ADD/MUL dst, a, b</code> · <code>LOAD dst, addr</code> · r0–r7 ·
        memory[100]=42, [104]=13, [108]=99
      </div>
      {error && (
        <div className="ooo-error" role="alert">
          <AlertTriangle size={13} /> {error}
        </div>
      )}
    </Dock>
  );

  const centerPanel = (
    <Dock
      tabs={[
        { id: "timeline" as Center, label: "Pipeline timeline" },
        { id: "rob" as Center, label: `Reorder buffer · ${inFlight.length}/${robSize}` },
        { id: "rs" as Center, label: "Reservation stations" },
        { id: "units" as Center, label: "Execution units" },
        { id: "deps" as Center, label: "Dependencies" },
      ]}
      tab={center}
      onTab={setCenter}
      meta={`cycle ${now?.cycle ?? 0}`}
      flush
    >
      {!now ? (
        <div className="dock-body">
          <Unavailable title="No simulation">Fix the program error to run the simulator.</Unavailable>
        </div>
      ) : center === "timeline" ? (
        <OooTimeline
          frames={frames}
          final={final}
          now={now.cycle}
          dispatchedAt={dispatchedAt}
          selected={selected}
          related={relatedIds}
          onSelect={select}
          onCycle={setCycle}
        />
      ) : center === "rob" ? (
        <RobTable now={now} robSize={robSize} selected={selected} related={relatedIds} onSelect={select} />
      ) : center === "rs" ? (
        <ReservationStations now={now} selected={selected} onSelect={select} />
      ) : center === "units" ? (
        <UnitOccupancy
          frames={frames}
          final={final}
          now={now.cycle}
          selected={selected}
          onSelect={select}
          onCycle={setCycle}
        />
      ) : (
        <OooDependencies final={final} selected={selected} onSelect={select} />
      )}
    </Dock>
  );

  const rightPanel = (
    <Dock
      tabs={[
        { id: "uop" as const, label: "Selected µop" },
        { id: "regs" as const, label: "Registers" },
      ]}
      tab={right}
      onTab={setRight}
    >
      {!now || !finalUop ? (
        <Unavailable title="Nothing selected">Click a µop in any view.</Unavailable>
      ) : right === "uop" ? (
        <>
          <section className="insp-section">
            <h4>
              u{finalUop.id} <span>{uop ? uop.stage : "not yet dispatched"}</span>
            </h4>
            <div className="wb-instr">{finalUop.text.split("|")[0]}</div>
            <dl className="kv">
              <dt>Execution unit</dt>
              <dd>
                {units[finalUop.op]} · {latency[finalUop.op]} cycle{latency[finalUop.op] > 1 ? "s" : ""}
              </dd>
              <dt>Destination</dt>
              <dd>
                {finalUop.dst} → p{finalUop.physical}
                {finalUop.oldPhysical !== null && (
                  <span className="dim"> (frees p{finalUop.oldPhysical} at retire)</span>
                )}
              </dd>
              <dt>Sources</dt>
              <dd>
                {finalUop.deps.length
                  ? finalUop.deps.map((p) => (
                      <span
                        key={p}
                        className={"pill" + (now.physical[p] !== undefined ? " on" : "")}
                        title={now.physical[p] !== undefined ? "ready" : "pending"}
                      >
                        p{p} {now.physical[p] !== undefined ? `= ${now.physical[p]}` : "pending"}
                      </span>
                    ))
                  : "immediates only"}
              </dd>
              <dt>Depends on</dt>
              <dd>
                {producers.length
                  ? producers.map((p) => (
                      <button key={p.id} className="pill" onClick={() => select(p.id)}>
                        u{p.id}
                      </button>
                    ))
                  : "—"}
              </dd>
              <dt>Used by</dt>
              <dd>
                {consumers.length
                  ? consumers.map((p) => (
                      <button key={p.id} className="pill" onClick={() => select(p.id)}>
                        u{p.id}
                      </button>
                    ))
                  : "—"}
              </dd>
              <dt>Dispatched</dt>
              <dd>{when(dispatchedAt[finalUop.id] ?? null, now.cycle)}</dd>
              <dt>Issued</dt>
              <dd>{when(finalUop.issuedAt, now.cycle)}</dd>
              <dt>Completed</dt>
              <dd>{when(finalUop.completedAt, now.cycle)}</dd>
              <dt>Retired</dt>
              <dd>{when(finalUop.retiredAt, now.cycle)}</dd>
              <dt>Result</dt>
              <dd>
                {uop && uop.stage !== "waiting" && uop.stage !== "executing"
                  ? uop.result
                  : "not yet computed"}
              </dd>
              <dt>Wait</dt>
              <dd>
                {finalUop.issuedAt !== null
                  ? `${finalUop.issuedAt - (dispatchedAt[finalUop.id] ?? 0)} cycle(s) between dispatch and issue`
                  : "—"}
              </dd>
            </dl>
          </section>
          <section className="insp-section">
            <h4>Load / store queue</h4>
            {now.entries.some((e) => e.op === "LOAD" && e.stage !== "retired") ? (
              <div className="kv-list">
                {now.entries
                  .filter((e) => e.op === "LOAD" && e.stage !== "retired")
                  .map((e) => (
                    <div key={e.id}>
                      <span>
                        u{e.id} {e.text.split("|")[0]}
                      </span>
                      <span>{e.stage}</span>
                    </div>
                  ))}
              </div>
            ) : (
              <span className="dim">No loads in flight.</span>
            )}
            <p className="dim" style={{ fontSize: 11, marginTop: 6 }}>
              The teaching ISA has no stores, so there is no store queue or memory disambiguation to model.
            </p>
          </section>
        </>
      ) : (
        <>
          <section className="insp-section">
            <h4>
              Register alias table <span>arch → phys</span>
            </h4>
            <div className="reg-table">
              {Object.entries(now.rat).map(([r, p]) => (
                <div key={r} className={finalUop.dst === r ? "read" : ""}>
                  <span>{r}</span>
                  <code>p{p}</code>
                  <code>{p in now.physical ? now.physical[p] : "pending"}</code>
                </div>
              ))}
            </div>
          </section>
          <section className="insp-section">
            <h4>
              Physical register file <span>{Object.keys(now.physical).length} ready</span>
            </h4>
            <div className="prf">
              {Array.from({ length: 8 + (final?.entries.length ?? 0) }, (_, p) => {
                const ready = p in now.physical;
                const allocated = p < 8 || now.entries.some((e) => e.physical === p);
                const mine = p === finalUop.physical || finalUop.deps.includes(p);
                return (
                  <span
                    key={p}
                    className={
                      "prf-cell" + (ready ? " ready" : allocated ? " pending" : "") + (mine ? " mine" : "")
                    }
                    title={
                      ready
                        ? `p${p} = ${now.physical[p]}`
                        : allocated
                          ? `p${p} pending`
                          : `p${p} not allocated`
                    }
                  >
                    <b>p{p}</b>
                    {ready ? now.physical[p] : allocated ? "…" : ""}
                  </span>
                );
              })}
            </div>
          </section>
          <section className="insp-section">
            <h4>
              Architectural registers <span>committed</span>
            </h4>
            <div className="reg-table">
              {Object.entries(now.architectural).map(([r, v]) => (
                <div key={r}>
                  <span>{r}</span>
                  <code>{v}</code>
                  <code />
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </Dock>
  );

  const bottomPanel = (
    <OooLog
      frames={frames}
      cycle={now?.cycle ?? 0}
      final={final}
      tab={bottom}
      onTab={setBottom}
      onCycle={setCycle}
      onSelect={select}
    />
  );

  return (
    <div className="ws">
      <div className="ws-toolbar">
        <span className="ws-title">
          <Shuffle size={16} /> Out-of-Order CPU
        </span>
        <ExecControls
          player={player}
          position={Math.min(cycle, max)}
          max={max}
          unit="Cycle"
          status={status}
          disabled={!frames.length}
          onReset={() => setCycle(0)}
        />
        <span className="sep" />
        <label className="tb-readout">
          Width{" "}
          <select
            className="tb-select"
            value={width}
            onChange={(e) => reset(() => setWidth(Number(e.target.value)))}
          >
            {[1, 2, 3, 4].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label className="tb-readout">
          ROB{" "}
          <select
            className="tb-select"
            value={robSize}
            onChange={(e) => reset(() => setRobSize(Number(e.target.value)))}
          >
            {[4, 8, 16, 32].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <button className="tb-btn" onClick={() => reset(() => setSource(DEFAULT_PROGRAM))}>
          Restore example
        </button>
        <span className="spacer" />
        <FidelityBadges items={["simulated"]} compact />
      </div>
      <div className="ws-body">
        {narrow ? (
          <Dock
            tabs={[
              { id: "program" as const, label: "Program" },
              { id: "exec" as const, label: "Execution" },
              { id: "state" as const, label: "State" },
              { id: "log" as const, label: "Log" },
            ]}
            tab={mobileTab}
            onTab={setMobileTab}
            flush
          >
            <div className="dock-fill">
              {mobileTab === "program"
                ? programPanel
                : mobileTab === "exec"
                  ? centerPanel
                  : mobileTab === "state"
                    ? rightPanel
                    : bottomPanel}
            </div>
          </Dock>
        ) : (
          <Split
            direction="vertical"
            size={190}
            min={110}
            fixed="last"
            storageKey="ooo-bottom"
            label="event log"
          >
            <Split size={300} min={240} storageKey="ooo-left" label="program column">
              {programPanel}
              <Split size={330} min={260} fixed="last" storageKey="ooo-right" label="inspector column">
                {centerPanel}
                {rightPanel}
              </Split>
            </Split>
            {bottomPanel}
          </Split>
        )}
      </div>
    </div>
  );
}

function OooTimeline({
  frames,
  final,
  now,
  dispatchedAt,
  selected,
  related,
  onSelect,
  onCycle,
}: {
  frames: Snapshot[];
  final: Snapshot;
  now: number;
  dispatchedAt: Record<number, number>;
  selected: number;
  related: Set<number>;
  onSelect: (id: number) => void;
  onCycle: (c: number) => void;
}) {
  const cycles = frames.length;
  return (
    <div className="pc">
      <div className="pc-legend">
        <span>
          <b className="pc-D">D</b> dispatch/rename
        </span>
        <span>
          <b className="ooo-wait">·</b> waiting in RS
        </span>
        <span>
          <b className="pc-I">I</b> issue
        </span>
        <span>
          <b className="pc-E">E</b> executing
        </span>
        <span>
          <b className="pc-C">C</b> complete
        </span>
        <span>
          <b className="ooo-rob">r</b> waiting to retire
        </span>
        <span>
          <b className="pc-W">W</b> retire
        </span>
        <span className="dim">Click a cycle number to jump there.</span>
      </div>
      <div className="pc-grid" style={{ ["--cycles" as string]: cycles }}>
        <div className="pc-row pc-header">
          <span className="pc-label">µop</span>
          {Array.from({ length: cycles }, (_, c) => (
            <button
              key={c}
              className={"pc-cell pc-head pc-cycle" + (c === now ? " now" : "")}
              onClick={() => onCycle(c)}
              aria-label={`Cycle ${c}`}
            >
              {c}
            </button>
          ))}
        </div>
        {final.entries.map((e) => {
          const d = dispatchedAt[e.id];
          const cells: (string | null)[] = Array(cycles).fill(null);
          for (let c = d + 1; c < (e.issuedAt ?? cycles); c++) cells[c] = "·";
          if (e.issuedAt !== null) cells[e.issuedAt] = "I";
          for (let c = (e.issuedAt ?? cycles) + 1; c < (e.completedAt ?? cycles); c++) cells[c] = "E";
          if (e.completedAt !== null) cells[e.completedAt] = "C";
          for (let c = (e.completedAt ?? cycles) + 1; c < (e.retiredAt ?? cycles); c++) cells[c] = "r";
          if (e.retiredAt !== null) cells[e.retiredAt] = "W";
          cells[d] = "D";
          return (
            <button
              key={e.id}
              className={"pc-row" + (e.id === selected ? " selected" : related.has(e.id) ? " related" : "")}
              onClick={() => onSelect(e.id)}
            >
              <span className="pc-label">
                <i>u{e.id}</i> {e.text.split("|")[0]}
              </span>
              {cells.map((x, c) => (
                <span
                  key={c}
                  className={
                    "pc-cell" +
                    (x === "·" ? " ooo-wait" : x === "r" ? " ooo-rob" : x ? ` pc-${x}` : "") +
                    (c === now ? " now" : "") +
                    (c > now ? " future" : "")
                  }
                >
                  {x === "·" ? "" : (x ?? "")}
                </span>
              ))}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function RobTable({
  now,
  robSize,
  selected,
  related,
  onSelect,
}: {
  now: Snapshot;
  robSize: number;
  selected: number;
  related: Set<number>;
  onSelect: (id: number) => void;
}) {
  const rows = now.entries.filter((e) => e.stage !== "retired");
  return (
    <div className="dock-fill dock-scroll">
      <table className="grid-table">
        <thead>
          <tr>
            <th>Slot</th>
            <th>µop</th>
            <th>Instruction</th>
            <th>Dest</th>
            <th>Sources</th>
            <th>Unit</th>
            <th>State</th>
            <th>Head?</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e, i) => (
            <tr
              key={e.id}
              className={
                "clickable" + (e.id === selected ? " selected" : related.has(e.id) ? " related" : "")
              }
              onClick={() => onSelect(e.id)}
            >
              <td className="dim">{i}</td>
              <td>u{e.id}</td>
              <td>{e.text.split("|")[0]}</td>
              <td>p{e.physical}</td>
              <td>{e.deps.map((d) => `p${d}${d in now.physical ? "✓" : ""}`).join(" ") || "—"}</td>
              <td>{units[e.op]}</td>
              <td className={`st-${e.stage}`}>
                {e.stage}
                {e.stage === "executing" ? ` (${e.remaining} left)` : ""}
              </td>
              <td className="dim">{i === 0 ? "oldest" : ""}</td>
            </tr>
          ))}
          {Array.from({ length: Math.max(0, robSize - rows.length) }, (_, i) => (
            <tr key={"free" + i}>
              <td className="dim">{rows.length + i}</td>
              <td className="dim" colSpan={7}>
                free
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReservationStations({
  now,
  selected,
  onSelect,
}: {
  now: Snapshot;
  selected: number;
  onSelect: (id: number) => void;
}) {
  return (
    <div className="dock-body rs-grid">
      {UNITS.map((unit) => {
        const waiting = now.entries.filter((e) => e.stage === "waiting" && units[e.op] === unit);
        const executing = now.entries.filter((e) => e.stage === "executing" && units[e.op] === unit);
        return (
          <section key={unit} className="rs-col">
            <h4>
              {unit} <span>{executing.length ? "busy" : "idle"}</span>
            </h4>
            {executing.map((e) => (
              <button
                key={e.id}
                className={"rs-item executing" + (e.id === selected ? " selected" : "")}
                onClick={() => onSelect(e.id)}
              >
                <b>u{e.id}</b> {e.text.split("|")[0]}
                <small>executing · {e.remaining} cycle(s) left</small>
              </button>
            ))}
            {waiting.map((e) => (
              <button
                key={e.id}
                className={"rs-item" + (e.id === selected ? " selected" : "")}
                onClick={() => onSelect(e.id)}
              >
                <b>u{e.id}</b> {e.text.split("|")[0]}
                <small>
                  {e.deps.every((d) => d in now.physical) && (
                    <span className="ok">operands ready · waits for an issue slot</span>
                  )}
                  {e.deps.length
                    ? e.deps.map((d) => (
                        <span key={d} className={d in now.physical ? "ok" : "wait"}>
                          p{d} {d in now.physical ? "ready" : "waiting"}
                        </span>
                      ))
                    : ""}
                </small>
              </button>
            ))}
            {!waiting.length && !executing.length && <span className="dim">Empty</span>}
          </section>
        );
      })}
      <p className="dim rs-note">
        The engine issues at most one µop per unit class per cycle and up to the dispatch width overall.
        Waiting µops are those dispatched but not yet issued.
      </p>
    </div>
  );
}

function UnitOccupancy({
  frames,
  final,
  now,
  selected,
  onSelect,
  onCycle,
}: {
  frames: Snapshot[];
  final: Snapshot;
  now: number;
  selected: number;
  onSelect: (id: number) => void;
  onCycle: (c: number) => void;
}) {
  const cycles = frames.length;
  const busy = (unit: string, c: number) =>
    final.entries.find(
      (e) =>
        units[e.op] === unit && e.issuedAt !== null && e.issuedAt <= c && c < (e.completedAt ?? Infinity),
    );
  const utilisation = UNITS.map((u) => {
    let n = 0;
    for (let c = 1; c <= now; c++) if (busy(u, c)) n++;
    return now ? Math.round((n / now) * 100) : 0;
  });
  return (
    <div className="pc">
      <div className="pc-legend">
        <span>
          Unit busy from issue until completion (latency: ALU 1, MUL 3, LSU 4). Utilisation up to cycle {now}:
        </span>
        {UNITS.map((u, i) => (
          <span key={u}>
            <b className="pc-E">{u[0]}</b> {u} {utilisation[i]}%
          </span>
        ))}
      </div>
      <div className="pc-grid" style={{ ["--cycles" as string]: cycles }}>
        <div className="pc-row pc-header">
          <span className="pc-label">unit</span>
          {Array.from({ length: cycles }, (_, c) => (
            <button
              key={c}
              className={"pc-cell pc-head pc-cycle" + (c === now ? " now" : "")}
              onClick={() => onCycle(c)}
              aria-label={`Cycle ${c}`}
            >
              {c}
            </button>
          ))}
        </div>
        {UNITS.map((u) => (
          <div key={u} className="pc-row units-row">
            <span className="pc-label">{u}</span>
            {Array.from({ length: cycles }, (_, c) => {
              const e = busy(u, c);
              return (
                <button
                  key={c}
                  className={
                    "pc-cell" +
                    (e ? " pc-E" : "") +
                    (e?.id === selected ? " sel" : "") +
                    (c === now ? " now" : "") +
                    (c > now ? " future" : "")
                  }
                  onClick={() => e && onSelect(e.id)}
                  disabled={!e}
                  aria-label={e ? `${u} cycle ${c}: u${e.id}` : `${u} cycle ${c}: idle`}
                >
                  {e ? e.id : ""}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function OooDependencies({
  final,
  selected,
  onSelect,
}: {
  final: Snapshot;
  selected: number;
  onSelect: (id: number) => void;
}) {
  const byPhys = new Map(final.entries.map((e) => [e.physical, e]));
  return (
    <div className="dock-body">
      <p className="dim deps-note">
        True (read-after-write) dependencies after renaming. Each arrow is a physical register a µop waits
        for.
      </p>
      <div className="dep-cards">
        {final.entries.map((e) => {
          const from = e.deps.map((d) => byPhys.get(d)).filter((x): x is Entry => !!x);
          const isRelated =
            from.some((f) => f.id === selected) ||
            final.entries.find((x) => x.id === selected)?.deps.includes(e.physical);
          return (
            <button
              key={e.id}
              className={"dep-card" + (e.id === selected ? " selected" : isRelated ? " related" : "")}
              onClick={() => onSelect(e.id)}
            >
              <span className="dep-id">u{e.id}</span>
              <code>{e.text.split("|")[0]}</code>
              <span className="dep-from">
                {from.length
                  ? from.map((f) => `p${f.physical} ← u${f.id}`).join(", ")
                  : e.deps.length
                    ? `initial ${e.deps.map((d) => "p" + d).join(", ")}`
                    : "independent"}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function OooLog({
  frames,
  cycle,
  final,
  tab,
  onTab,
  onCycle,
  onSelect,
}: {
  frames: Snapshot[];
  cycle: number;
  final?: Snapshot;
  tab: Bottom;
  onTab: (t: Bottom) => void;
  onCycle: (c: number) => void;
  onSelect: (id: number) => void;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const rows = frames
    .flatMap((f) => f.events.map((text, i) => ({ cycle: f.cycle, text, key: `${f.cycle}-${i}` })))
    .filter((r) => !q || r.text.toLowerCase().includes(q));
  const retired = (final?.entries ?? [])
    .filter((e) => e.retiredAt !== null && e.retiredAt <= cycle)
    .sort((a, b) => a.retiredAt! - b.retiredAt! || a.id - b.id);
  return (
    <Dock
      tabs={[
        { id: "events" as Bottom, label: "Cycle events" },
        { id: "retire" as Bottom, label: `Retirement history · ${retired.length}` },
      ]}
      tab={tab}
      onTab={onTab}
      meta={<ListTree size={12} />}
      flush
    >
      {tab === "events" ? (
        <>
          <div className="ev-toolbar">
            <label className="ev-search">
              <Search size={13} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search events (e.g. u4, retired, p12)"
                aria-label="Search events"
              />
            </label>
          </div>
          <div className="ev-list">
            {rows.map((r) => {
              const uop = /\bu(\d+)\b/.exec(r.text);
              return (
                <button
                  key={r.key}
                  className={
                    "ev-row ev-compact" + (r.cycle === cycle ? " current" : r.cycle > cycle ? " future" : "")
                  }
                  onClick={() => {
                    onCycle(r.cycle);
                    if (uop) onSelect(Number(uop[1]));
                  }}
                >
                  <span className="ev-step">c{r.cycle}</span>
                  <span className="ev-desc">{r.text}</span>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <div className="ev-list" style={{ height: "100%" }}>
          {retired.map((e) => (
            <button key={e.id} className="ev-row ev-compact" onClick={() => onSelect(e.id)}>
              <span className="ev-step">c{e.retiredAt}</span>
              <span className="ev-desc">
                u{e.id} {e.text.split("|")[0]} → {e.dst} = {e.result} (dispatched → retired in{" "}
                {e.retiredAt! - frames.findIndex((f) => f.entries.some((x) => x.id === e.id))} cycles)
              </span>
            </button>
          ))}
          {!retired.length && <div className="dock-body dim">Nothing has retired yet at cycle {cycle}.</div>}
        </div>
      )}
    </Dock>
  );
}
