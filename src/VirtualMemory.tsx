import { useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, ArrowRight, MemoryStick, Plus, Trash2 } from "lucide-react";
import { SimpleTranslation } from "./OsLabs";
import {
  LEVELS,
  PAGE_SHIFT,
  buildAddressSpace,
  decompose,
  hex,
  parseAddress,
  simulateAccesses,
  type Access,
} from "./vm-engine";
import { Dock, ExecControls, FidelityBadges, Split, Unavailable, useNarrow, usePlayer } from "./workspace";
import "./vm.css";

const PRESETS: { label: string; va: bigint; write: boolean }[] = [
  { label: "Code fetch", va: 0x401000n, write: false },
  { label: "Same page", va: 0x401ff8n, write: false },
  { label: "Heap write", va: 0x602010n, write: true },
  { label: "Stack read", va: 0x7ffffffdf100n, write: false },
  { label: "Swapped-out page", va: 0x402000n, write: false },
  { label: "Unmapped (NULL+16)", va: 0x10n, write: false },
  { label: "Write to code", va: 0x400010n, write: true },
  { label: "Non-canonical", va: 0x800000000000n, write: false },
];
const FIELD_COLORS = ["#60a5fa", "#a78bfa", "#f472b6", "#fbbf24", "#34d399"];

export default function VirtualMemory() {
  const [mode, setMode] = useState<"x86" | "simple">("x86");
  const space = useMemo(() => buildAddressSpace(), []);
  const [accesses, setAccesses] = useState<Access[]>(() =>
    PRESETS.slice(0, 5).map(({ va, write }) => ({ va, write })),
  );
  const [tlbSize, setTlbSize] = useState(4);
  const [pos, setPos] = useState(0);
  const [input, setInput] = useState("0x603abc");
  const [write, setWrite] = useState(false);
  const [mobileTab, setMobileTab] = useState<"seq" | "walk" | "state">("walk");
  const narrow = useNarrow();
  const frames = useMemo(() => simulateAccesses(space, accesses, tlbSize), [space, accesses, tlbSize]);
  const max = frames.length;
  const current = pos > 0 ? frames[pos - 1] : null;
  const player = usePlayer({
    position: pos,
    max,
    onChange: setPos,
    baseMs: 1100,
    disabled: mode !== "x86" || !max,
  });
  const parsed = parseAddress(input);
  const add = (a: Access) => {
    setAccesses((list) => [...list, a].slice(-24));
    setPos(Math.min(accesses.length + 1, 24));
  };
  const t = current?.translation;
  const status = !current
    ? { label: "ready", tone: "idle" as const }
    : t?.fault
      ? { label: `${t.fault.kind} fault`, tone: "error" as const }
      : { label: t?.tlbHit ? "TLB hit" : `TLB miss · ${t?.memoryReads} table reads`, tone: "idle" as const };
  const touchedFrames = new Set<string>([
    ...(t?.steps.map((s) => s.tableFrame.toString()) ?? []),
    ...(t?.frame !== null && t?.frame !== undefined ? [t.frame.toString()] : []),
  ]);

  const sequencePanel = (
    <Dock title="Access sequence" icon={<MemoryStick size={13} />} meta={`${accesses.length} accesses`}>
      <form
        className="vm-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (parsed !== null) add({ va: parsed, write });
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          aria-label="Virtual address"
          aria-invalid={parsed === null}
          className={parsed === null ? "invalid" : ""}
          spellCheck={false}
        />
        <select
          className="tb-select"
          value={write ? "w" : "r"}
          onChange={(e) => setWrite(e.target.value === "w")}
          aria-label="Access type"
        >
          <option value="r">read</option>
          <option value="w">write</option>
        </select>
        <button className="tb-btn primary" disabled={parsed === null}>
          <Plus size={13} /> Add
        </button>
      </form>
      {parsed === null && (
        <p className="vm-hint error">Enter a hex (0x…) or decimal address up to 64 bits.</p>
      )}
      <div className="vm-presets">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            className="pill"
            onClick={() => add({ va: p.va, write: p.write })}
            title={hex(p.va)}
          >
            {p.label}
          </button>
        ))}
      </div>
      <ol className="vm-seq">
        {frames.map((f, i) => (
          <li key={i} className={(i === pos - 1 ? "current " : "") + (i >= pos ? "pending" : "")}>
            <button
              onClick={() => {
                player.stop();
                setPos(i + 1);
              }}
            >
              <span className="vm-seq-n">{i + 1}</span>
              <code>
                {f.access.write ? "W" : "R"} {hex(f.access.va)}
              </code>
              <span
                className={"vm-res " + (f.translation.fault ? "bad" : f.translation.tlbHit ? "hit" : "miss")}
              >
                {i >= pos ? "" : f.translation.fault ? "fault" : f.translation.tlbHit ? "TLB hit" : "walk"}
              </span>
            </button>
            <button
              className="icon-button"
              aria-label={`Remove access ${i + 1}`}
              onClick={() => {
                setAccesses((l) => l.filter((_, k) => k !== i));
                setPos((p) => Math.min(p, accesses.length - 1));
              }}
            >
              <Trash2 size={13} />
            </button>
          </li>
        ))}
      </ol>
      <label className="vm-tlb-size tb-readout">
        TLB entries{" "}
        <select className="tb-select" value={tlbSize} onChange={(e) => setTlbSize(Number(e.target.value))}>
          {[1, 2, 4, 8].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
    </Dock>
  );

  const walkPanel = (
    <Dock title="Translation" meta={current ? `access ${pos} of ${max}` : "step to translate"}>
      {!current || !t ? (
        <Unavailable title="Nothing translated yet">
          Press Run or → to translate the accesses in order. Each one consults the TLB first and walks the
          page tables on a miss.
        </Unavailable>
      ) : (
        <>
          <BitField va={t.va} />
          <div className="vm-flow">
            <div className={"vm-node tlb " + (t.tlbHit ? "hit" : "miss")}>
              <b>TLB lookup</b>
              <span>VPN {hex(decompose(t.va).vpn)}</span>
              <em>
                {t.fault?.kind === "non-canonical"
                  ? "skipped"
                  : t.tlbHit
                    ? "hit · no memory reads"
                    : "miss · walk page tables"}
              </em>
            </div>
            {!t.tlbHit && t.fault?.kind !== "non-canonical" && (
              <>
                <div className="vm-node cr3">
                  <b>CR3</b>
                  <span>PML4 at frame {hex(space.cr3Frame)}</span>
                </div>
                {LEVELS.map((level, i) => {
                  const step = t.steps[i];
                  const fault = t.fault?.level === level && t.fault.kind === "not-present";
                  return (
                    <div
                      key={level}
                      className={"vm-node level" + (!step ? " skipped" : fault ? " fault" : "")}
                      style={{ ["--c" as string]: FIELD_COLORS[i] }}
                    >
                      <b>
                        {level}[
                        {step ? step.index : decompose(t.va)[(["pml4", "pdpt", "pd", "pt"] as const)[i]]}]
                      </b>
                      {step ? (
                        <>
                          <span>
                            table frame {hex(step.tableFrame)} · entry @ {hex(step.entryAddress)}
                          </span>
                          <em>
                            {step.entry
                              ? step.entry.present
                                ? `P=1 ${step.entry.writable ? "R/W" : "R/O"} ${step.entry.user ? "U" : "S"} → ${i === 3 ? "page" : "table"} frame ${hex(step.entry.frame)}`
                                : `P=0 · ${step.entry.note ?? "not present"}`
                              : "empty entry (P=0)"}
                          </em>
                        </>
                      ) : (
                        <span className="dim">not reached</span>
                      )}
                    </div>
                  );
                })}
              </>
            )}
            {t.fault ? (
              <div className="vm-node result fault" role="alert">
                <b>
                  <AlertTriangle size={13} />{" "}
                  {t.fault.kind === "not-present"
                    ? "Page fault (#PF)"
                    : t.fault.kind === "protection"
                      ? "Protection fault (#PF)"
                      : "General protection fault (#GP)"}
                </b>
                <span>{t.fault.message}</span>
              </div>
            ) : (
              <div className="vm-node result ok">
                <b>Physical address {hex(t.pa!)}</b>
                <span>
                  frame {hex(t.frame!)} × 4096 + offset {hex(BigInt(decompose(t.va).offset))}
                </span>
              </div>
            )}
          </div>
          <div className="vm-cost">
            {t.tlbHit
              ? "The TLB supplied the frame, so no page-table memory was read."
              : t.fault?.kind === "non-canonical"
                ? "No lookup was attempted."
                : `${t.memoryReads} page-table read${t.memoryReads === 1 ? "" : "s"} before the data access${t.fault ? " (then the fault)" : ""}. Real CPUs cache upper levels in paging-structure caches; this model does not.`}
          </div>
        </>
      )}
    </Dock>
  );

  const statePanel = (
    <Dock title="Memory system" meta={`TLB ${current?.tlbAfter.length ?? 0}/${tlbSize}`}>
      <section className="insp-section">
        <h4>
          TLB <span>most recent first</span>
        </h4>
        {(current?.tlbAfter ?? []).length ? (
          <table className="grid-table">
            <thead>
              <tr>
                <th>VPN</th>
                <th>Frame</th>
                <th>R/W</th>
              </tr>
            </thead>
            <tbody>
              {current!.tlbAfter.map((e) => (
                <tr key={e.vpn.toString()} className={t && decompose(t.va).vpn === e.vpn ? "selected" : ""}>
                  <td>{hex(e.vpn)}</td>
                  <td>{hex(e.frame)}</td>
                  <td>{e.writable ? "RW" : "RO"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <span className="dim">Empty</span>
        )}
      </section>
      <section className="insp-section">
        <h4>Virtual address space</h4>
        <div className="vm-regions">
          {space.regions.map((r) => {
            const end = r.start + (BigInt(r.pages) << PAGE_SHIFT) - 1n;
            const inside = t && t.va >= r.start && t.va <= end;
            return (
              <div key={r.name} className={"vm-region" + (inside ? " on" : "")}>
                <b>{r.name}</b>
                <code>
                  {hex(r.start)}–{hex(end)}
                </code>
                <span className="dim">
                  {r.pages} pages · {r.writable ? "RW" : "RO"} · {r.note}
                </span>
              </div>
            );
          })}
          <div
            className={
              "vm-region gap" +
              (t &&
              !space.regions.some((r) => t.va >= r.start && t.va < r.start + (BigInt(r.pages) << PAGE_SHIFT))
                ? " on"
                : "")
            }
          >
            <b>Everything else</b>
            <span className="dim">Unmapped. Any access page-faults.</span>
          </div>
        </div>
      </section>
      <section className="insp-section">
        <h4>
          Physical frames in use <span>{space.frames.size}</span>
        </h4>
        <div className="vm-frames">
          {[...space.frames.entries()].map(([f, label]) => (
            <div
              key={f.toString()}
              className={
                "vm-frame" +
                (touchedFrames.has(f.toString()) ? " on" : "") +
                (label.includes("table") ? " table" : "")
              }
              title={label}
            >
              <code>{hex(f)}</code>
              <span>{label}</span>
            </div>
          ))}
        </div>
      </section>
    </Dock>
  );

  if (mode === "simple")
    return (
      <div className="ws">
        <Toolbar mode={mode} setMode={setMode} />
        <div className="ws-body" style={{ overflow: "auto" }}>
          <div className="page-container">
            <SimpleTranslation />
          </div>
        </div>
      </div>
    );
  return (
    <div className="ws">
      <Toolbar mode={mode} setMode={setMode}>
        <ExecControls
          player={player}
          position={pos}
          max={max}
          unit="Access"
          status={status}
          disabled={!max}
          onReset={() => setPos(0)}
        />
      </Toolbar>
      <div className="ws-body">
        {narrow ? (
          <Dock
            tabs={[
              { id: "seq" as const, label: "Accesses" },
              { id: "walk" as const, label: "Translation" },
              { id: "state" as const, label: "TLB & memory" },
            ]}
            tab={mobileTab}
            onTab={setMobileTab}
            flush
          >
            <div className="dock-fill">
              {mobileTab === "seq" ? sequencePanel : mobileTab === "walk" ? walkPanel : statePanel}
            </div>
          </Dock>
        ) : (
          <Split size={300} min={240} storageKey="vm-left" label="access sequence">
            {sequencePanel}
            <Split size={360} min={280} fixed="last" storageKey="vm-right" label="memory system">
              {walkPanel}
              {statePanel}
            </Split>
          </Split>
        )}
      </div>
    </div>
  );
}

function Toolbar({
  mode,
  setMode,
  children,
}: {
  mode: "x86" | "simple";
  setMode: (m: "x86" | "simple") => void;
  children?: ReactNode;
}) {
  return (
    <div className="ws-toolbar">
      <span className="ws-title">
        <MemoryStick size={16} /> Virtual Memory
      </span>
      <span className="segmented">
        <button className={mode === "x86" ? "selected" : ""} onClick={() => setMode("x86")}>
          x86-64 four-level
        </button>
        <button className={mode === "simple" ? "selected" : ""} onClick={() => setMode("simple")}>
          Simple 8-bit
        </button>
      </span>
      <span className="sep" />
      {children}
      <span className="spacer" />
      <FidelityBadges items={["simulated"]} compact />
    </div>
  );
}

function BitField({ va }: { va: bigint }) {
  const d = decompose(va);
  const fields: [string, number, number][] = [
    ["PML4", d.pml4, 9],
    ["PDPT", d.pdpt, 9],
    ["PD", d.pd, 9],
    ["PT", d.pt, 9],
    ["Offset", d.offset, 12],
  ];
  const signExt = Number((va >> 48n) & 0xffffn);
  return (
    <div className="vm-bits" aria-label={`Virtual address ${hex(va)} decomposition`}>
      <div className="vm-va">
        <code>{hex(va, 16)}</code>
        <ArrowRight size={13} />
        <span className="dim">bits 63–48 = {hex(BigInt(signExt), 4)} (sign extension of bit 47)</span>
      </div>
      <div className="vm-fields">
        {fields.map(([name, value, bits], i) => (
          <div key={name} className="vm-field" style={{ ["--c" as string]: FIELD_COLORS[i], flex: bits }}>
            <span className="vm-field-bits">{value.toString(2).padStart(bits, "0")}</span>
            <b>
              {name} = {value}
            </b>
            <span className="dim">
              bits {47 - fields.slice(0, i).reduce((n, f) => n + f[2], 0)}–
              {48 - fields.slice(0, i + 1).reduce((n, f) => n + f[2], 0)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
