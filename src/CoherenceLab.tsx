import { useMemo, useState } from "react";
import { AlertTriangle, ListTree, Network, Search } from "lucide-react";
import CodeEditor from "./CodeEditor";
import { EXAMPLES, simulateCoherence, type Frame } from "./cpu-systems-engine";
import { Dock, ExecControls, FidelityBadges, Split, Unavailable, useNarrow, usePlayer } from "./workspace";
import "./coherence.css";

const STATE_NAME = { M: "Modified", E: "Exclusive", S: "Shared", I: "Invalid" } as const;
type State = keyof typeof STATE_NAME;

function transitions(prev: Frame | undefined, now: Frame) {
  const out: { core: number; tag: number; from: State | "—"; to: State }[] = [];
  for (const core of now.cores) {
    for (const line of core.l1) {
      const before = prev?.cores[core.id].l1.find((l) => l.tag === line.tag)?.state ?? "—";
      if (before !== line.state) out.push({ core: core.id, tag: line.tag, from: before, to: line.state });
    }
  }
  return out;
}

export default function CoherenceLab() {
  const narrow = useNarrow();
  const [example, setExample] = useState(0);
  const [source, setSource] = useState(EXAMPLES[0].program);
  const [step, setStep] = useState(0);
  const [line, setLine] = useState<number | null>(1);
  const [mobileTab, setMobileTab] = useState<"program" | "topology" | "inspect" | "events">("topology");
  const { frames, error } = useMemo(() => {
    try {
      return { frames: simulateCoherence(source), error: "" };
    } catch (e) {
      return { frames: [] as Frame[], error: e instanceof Error ? e.message : String(e) };
    }
  }, [source]);
  const max = Math.max(0, frames.length - 1);
  const now = frames[Math.min(step, max)];
  const prev = step > 0 ? frames[step - 1] : undefined;
  const player = usePlayer({
    position: Math.min(step, max),
    max,
    onChange: setStep,
    baseMs: 1200,
    disabled: !frames.length,
  });
  const changes = now ? transitions(prev, now) : [];
  const active = new Set(
    now?.events.flatMap((e) =>
      e.path.map((p) =>
        p === "l1" || p === "registers" ? `${p}${e.core}` : p === "peer-l1" ? `l1${1 - e.core}` : p,
      ),
    ) ?? [],
  );
  const actor = now && step > 0 ? now.events[0]?.core : null;
  const programLines = source
    .split("\n")
    .map((l, i) => (l.replace(/#.*/, "").trim() ? i + 1 : 0))
    .filter(Boolean);
  const reset = (next: () => void) => {
    next();
    setStep(0);
  };
  const status = error
    ? { label: "program error", tone: "error" as const }
    : {
        label: `${now?.hits ?? 0} hits · ${now?.misses ?? 0} misses · ${now?.busTransactions ?? 0} bus`,
        tone: "idle" as const,
      };

  const programPanel = (
    <Dock title="Experiment" icon={<Network size={13} />} flush>
      <div className="coh-head">
        <select
          className="tb-select"
          aria-label="Scenario"
          value={example}
          onChange={(e) => {
            const n = Number(e.target.value);
            setExample(n);
            reset(() => setSource(EXAMPLES[n].program));
          }}
        >
          {EXAMPLES.map((x, i) => (
            <option key={x.name} value={i}>
              {x.name}
            </option>
          ))}
        </select>
        <p>{EXAMPLES[example].description}</p>
      </div>
      <div className="coh-editor">
        <CodeEditor
          label="Coherence operations"
          language="plain"
          value={source}
          onChange={(v) => reset(() => setSource(v))}
          currentLine={step > 0 ? (programLines[step - 1] ?? null) : null}
          onLineClick={(l) => {
            const i = programLines.indexOf(l);
            if (i >= 0) setStep(i + 1);
          }}
        />
      </div>
      <div className="ooo-syntax">
        <code>CORE READ addr</code> · <code>CORE WRITE addr value|r0</code> · <code>CORE ADD n</code> ·{" "}
        <code>CORE FENCE</code> · cores 0–1 · lines are 64 bytes
      </div>
      {error && (
        <div className="ooo-error" role="alert">
          <AlertTriangle size={13} /> {error}
        </div>
      )}
    </Dock>
  );

  const topologyPanel = (
    <Dock title="Topology" meta={step === 0 ? "initial state" : `operation ${step} · core ${actor}`}>
      {!now ? (
        <Unavailable title="No simulation">Fix the program error to run the model.</Unavailable>
      ) : (
        <>
          <div className="coh-topology">
            {now.cores.map((core) => (
              <div key={core.id} className={"coh-core" + (actor === core.id ? " acting" : "")}>
                <div className="coh-core-head">
                  <b>CORE {core.id}</b>
                  <span className={active.has(`registers${core.id}`) ? "on" : ""}>
                    r0 = {core.registers.r0}
                  </span>
                  <span className="dim">retired {core.retired}</span>
                </div>
                <div className={"coh-l1" + (active.has(`l1${core.id}`) ? " on" : "")}>
                  <div className="coh-l1-title">Private L1</div>
                  {core.l1.length ? (
                    core.l1.map((l) => {
                      const changed = changes.find((c) => c.core === core.id && c.tag === l.tag);
                      return (
                        <button
                          key={l.tag}
                          className={
                            "coh-line" + (line === l.tag ? " sel" : "") + (changed ? " changed" : "")
                          }
                          onClick={() => setLine(l.tag)}
                        >
                          <span>line {l.tag}</span>
                          <span className="dim">
                            bytes {l.tag * 64}–{l.tag * 64 + 63}
                          </span>
                          <b className={`mesi mesi-${l.state}`}>{l.state}</b>
                        </button>
                      );
                    })
                  ) : (
                    <span className="dim">empty</span>
                  )}
                </div>
              </div>
            ))}
            <div className={"coh-bus" + (active.has("fabric") ? " on" : "")}>
              <span>Coherence bus / snoop fabric</span>
              <b>
                {now.events
                  .filter((e) => e.kind === "L1 MISS" || e.kind === "INVALIDATE" || e.kind === "WRITEBACK")
                  .map((e) => e.kind)
                  .join(" · ") || "idle"}
              </b>
            </div>
            <div className={"coh-mem" + (active.has("memory") ? " on" : "")}>
              <div className="coh-l1-title">Shared memory · backing values</div>
              <div className="coh-mem-cells">
                {Object.entries(now.memory).map(([addr, v]) => {
                  const tag = Math.floor(Number(addr) / 64);
                  return (
                    <button
                      key={addr}
                      className={"coh-cell" + (line === tag ? " sel" : "")}
                      onClick={() => setLine(tag)}
                    >
                      <span className="dim">[{addr}]</span> {String(v)}
                      <small>line {tag}</small>
                    </button>
                  );
                })}
              </div>
              <span className="dim coh-note">
                The model has no separate last-level cache: a miss is served by the other core (if it holds
                the line) or by memory.
              </span>
            </div>
          </div>
          <div className="coh-transitions">
            <h4>What changed</h4>
            {step === 0 ? (
              <span className="dim">Initial state: both L1 caches empty.</span>
            ) : (
              <>
                {changes.length ? (
                  changes.map((c) => (
                    <div key={`${c.core}-${c.tag}`} className="coh-change">
                      Core {c.core}, line {c.tag}:{" "}
                      <b className={c.from === "—" ? "" : `mesi mesi-${c.from}`}>
                        {c.from === "—" ? "not cached" : c.from}
                      </b>{" "}
                      → <b className={`mesi mesi-${c.to}`}>{c.to}</b>{" "}
                      <span className="dim">({STATE_NAME[c.to]})</span>
                    </div>
                  ))
                ) : (
                  <span className="dim">
                    No cache-line state changed (e.g. an L1 hit or a register-only operation).
                  </span>
                )}
                <ul className="coh-events">
                  {now.events.map((e, i) => (
                    <li key={i}>
                      <span className="ev-unit">{e.kind}</span> {e.detail}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </>
      )}
    </Dock>
  );

  const history =
    line === null
      ? []
      : frames.map((f) => f.cores.map((c) => c.l1.find((l) => l.tag === line)?.state ?? "—"));
  const inspectPanel = (
    <Dock title="Inspector" meta={line !== null ? `line ${line}` : undefined}>
      <section className="insp-section">
        <h4>
          Counters <span>at step {now?.cycle ?? 0}</span>
        </h4>
        <dl className="kv">
          <dt>L1 hits</dt>
          <dd>{now?.hits ?? 0}</dd>
          <dt>L1 misses</dt>
          <dd>{now?.misses ?? 0}</dd>
          <dt>Bus transactions</dt>
          <dd>{now?.busTransactions ?? 0}</dd>
          <dt>Hit rate</dt>
          <dd>
            {now && now.hits + now.misses
              ? `${Math.round((now.hits / (now.hits + now.misses)) * 100)}%`
              : "—"}
          </dd>
        </dl>
      </section>
      <section className="insp-section">
        <h4>
          Cache line history <span>click a line to select</span>
        </h4>
        {line === null ? (
          <span className="dim">Select a cache line in the topology.</span>
        ) : (
          <table className="grid-table">
            <thead>
              <tr>
                <th>Step</th>
                <th>Core 0</th>
                <th>Core 1</th>
                <th>Operation</th>
              </tr>
            </thead>
            <tbody>
              {history.map((states, i) => (
                <tr
                  key={i}
                  className={"clickable" + (i === step ? " selected" : "")}
                  onClick={() => setStep(i)}
                >
                  <td className="dim">{i}</td>
                  {states.map((s, c) => (
                    <td key={c}>
                      <b className={s === "—" ? "dim" : `mesi mesi-${s}`}>{s}</b>
                    </td>
                  ))}
                  <td className="dim">
                    {i === 0
                      ? "reset"
                      : frames[i].events[0]
                        ? `C${frames[i].events[0].core} ${frames[i].events.map((e) => e.kind).join(", ")}`
                        : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="insp-section">
        <h4>MESI states</h4>
        <dl className="kv">
          {(Object.keys(STATE_NAME) as State[]).map((s) => [
            <dt key={s + "t"}>
              <b className={`mesi mesi-${s}`}>{s}</b>
            </dt>,
            <dd key={s + "d"}>
              {
                {
                  M: "Dirty; this is the only valid copy.",
                  E: "Clean; only this core has it, so it can write without a bus message.",
                  S: "Clean; other cores may also hold it.",
                  I: "Not usable; must be re-fetched.",
                }[s]
              }
            </dd>,
          ])}
        </dl>
      </section>
    </Dock>
  );

  const eventsPanel = <CoherenceEvents frames={frames} step={step} line={line} onStep={setStep} />;

  return (
    <div className="ws">
      <div className="ws-toolbar">
        <span className="ws-title">
          <Network size={16} /> Cache Coherence
        </span>
        <ExecControls
          player={player}
          position={Math.min(step, max)}
          max={max}
          unit="Operation"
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
              { id: "program" as const, label: "Program" },
              { id: "topology" as const, label: "Topology" },
              { id: "inspect" as const, label: "Inspector" },
              { id: "events" as const, label: "Events" },
            ]}
            tab={mobileTab}
            onTab={setMobileTab}
            flush
          >
            <div className="dock-fill">
              {mobileTab === "program"
                ? programPanel
                : mobileTab === "topology"
                  ? topologyPanel
                  : mobileTab === "inspect"
                    ? inspectPanel
                    : eventsPanel}
            </div>
          </Dock>
        ) : (
          <Split
            direction="vertical"
            size={170}
            min={100}
            fixed="last"
            storageKey="coh-bottom"
            label="event stream"
          >
            <Split size={300} min={240} storageKey="coh-left" label="program column">
              {programPanel}
              <Split size={340} min={260} fixed="last" storageKey="coh-right" label="inspector column">
                {topologyPanel}
                {inspectPanel}
              </Split>
            </Split>
            {eventsPanel}
          </Split>
        )}
      </div>
    </div>
  );
}

/** The cache line an event refers to, from "line N" or a byte address. */
function eventLine(detail: string): number | null {
  const tag = /\bline (\d+)/.exec(detail);
  if (tag) return Number(tag[1]);
  const addr = /(?:address |memory\[)(\d+)/.exec(detail);
  return addr ? Math.floor(Number(addr[1]) / 64) : null;
}

function CoherenceEvents({
  frames,
  step,
  line,
  onStep,
}: {
  frames: Frame[];
  step: number;
  line: number | null;
  onStep: (s: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [onlyLine, setOnlyLine] = useState(false);
  const q = query.trim().toLowerCase();
  const rows = frames
    .flatMap((f) => f.events.map((e, i) => ({ ...e, step: f.cycle, key: `${f.cycle}-${i}` })))
    .filter(
      (e) =>
        (!q || `${e.kind} ${e.detail}`.toLowerCase().includes(q)) &&
        (!onlyLine || line === null || eventLine(e.detail) === line),
    );
  return (
    <Dock title="Event stream" icon={<ListTree size={13} />} meta={`${rows.length} events`} flush>
      <div className="ev-toolbar">
        <label className="ev-search">
          <Search size={13} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search (e.g. INVALIDATE)"
            aria-label="Search events"
          />
        </label>
        <button
          className={"pill" + (onlyLine ? " on" : "")}
          aria-pressed={onlyLine}
          onClick={() => setOnlyLine((v) => !v)}
          disabled={line === null}
        >
          Selected line only
        </button>
      </div>
      <div className="ev-list">
        {rows.map((e) => (
          <button
            key={e.key}
            className={"ev-row coh-ev" + (e.step === step ? " current" : e.step > step ? " future" : "")}
            onClick={() => onStep(e.step)}
          >
            <span className="ev-step">#{e.step}</span>
            <span className="ev-unit">{e.kind}</span>
            <span className="ev-step">C{e.core}</span>
            <span className="ev-desc">{e.detail}</span>
          </button>
        ))}
      </div>
    </Dock>
  );
}
