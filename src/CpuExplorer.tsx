import { useMemo, useState } from "react";
import {
  ArrowRight,
  Cpu,
  Image as ImageIcon,
  LayoutGrid,
  Route,
} from "lucide-react";
import { unitInfo } from "./DeepCpu";
import { simulateNextLinePrefetch } from "./cpu-systems-engine";
import type { Unit } from "./trace-to-cpu";
import { Dock, ExecControls, FidelityBadges, Unavailable, usePlayer } from "./workspace";
import type { PageId } from "./ui-logic";
import "./explorer.css";

type Go = (id: PageId, param?: string) => void;
type Rect = { x: number; y: number; w: number; h: number };
type Block = { id: string; unit: Unit | "core" | "agent"; label: string; rect: Rect; core?: number };

const CORE_W = 300,
  CORE_H = 230;
const CORE_ORIGINS: [number, number][] = [
  [30, 30],
  [670, 30],
  [30, 400],
  [670, 400],
];
// Per-core functional blocks, relative to the core's top-left corner.
export const CORE_LAYOUT: { unit: Unit; rect: Rect }[] = [
  { unit: "fetch", rect: { x: 8, y: 26, w: 52, h: 42 } },
  { unit: "predict", rect: { x: 64, y: 26, w: 52, h: 42 } },
  { unit: "decode", rect: { x: 120, y: 26, w: 52, h: 42 } },
  { unit: "rename", rect: { x: 176, y: 26, w: 56, h: 42 } },
  { unit: "retire", rect: { x: 236, y: 26, w: 56, h: 42 } },
  { unit: "scheduler", rect: { x: 8, y: 74, w: 96, h: 44 } },
  { unit: "alu", rect: { x: 108, y: 74, w: 82, h: 44 } },
  { unit: "vector", rect: { x: 194, y: 74, w: 98, h: 44 } },
  { unit: "loadstore", rect: { x: 8, y: 124, w: 96, h: 44 } },
  { unit: "tlb", rect: { x: 108, y: 124, w: 82, h: 44 } },
  { unit: "l1", rect: { x: 194, y: 124, w: 98, h: 44 } },
  { unit: "l2", rect: { x: 8, y: 174, w: 160, h: 48 } },
  { unit: "prefetch", rect: { x: 172, y: 174, w: 120, h: 48 } },
];
export const SHORT: Partial<Record<Unit, string>> = {
  fetch: "Fetch",
  predict: "BPU",
  decode: "Decode",
  rename: "Rename",
  retire: "Retire",
  scheduler: "Scheduler",
  alu: "Int ALUs",
  vector: "Vector/FP",
  loadstore: "Load/store",
  tlb: "DTLB",
  l1: "L1D",
  l2: "L2 (private)",
  prefetch: "Prefetcher",
};
const SHARED: Block[] = [
  { id: "llc", unit: "llc", label: "Shared L3 / LLC slices", rect: { x: 360, y: 170, w: 280, h: 220 } },
  {
    id: "interconnect",
    unit: "interconnect",
    label: "Ring / mesh interconnect",
    rect: { x: 342, y: 152, w: 316, h: 256 },
  },
  {
    id: "agent",
    unit: "interrupt",
    label: "System agent · interrupts · I/O",
    rect: { x: 360, y: 30, w: 280, h: 96 },
  },
  {
    id: "memory",
    unit: "memory",
    label: "Memory controller → DRAM",
    rect: { x: 360, y: 430, w: 280, h: 96 },
  },
];
const PATHS: { id: string; title: string; units: Unit[]; note: string }[] = [
  {
    id: "add",
    title: "Integer add",
    units: ["fetch", "decode", "rename", "scheduler", "alu", "retire"],
    note: "A register-to-register add never leaves the core: fetch, decode, rename, wait for operands, execute on an ALU, retire in order.",
  },
  {
    id: "loadhit",
    title: "Load that hits L1",
    units: ["fetch", "decode", "rename", "scheduler", "loadstore", "tlb", "l1", "retire"],
    note: "The load/store unit generates the address, the TLB translates it, and the L1 data cache returns the line.",
  },
  {
    id: "loadmiss",
    title: "Load that misses to DRAM",
    units: [
      "fetch",
      "decode",
      "rename",
      "scheduler",
      "loadstore",
      "tlb",
      "l1",
      "l2",
      "interconnect",
      "llc",
      "memory",
      "l1",
      "retire",
    ],
    note: "After missing L1 and L2, the request crosses the interconnect to the shared LLC and finally the memory controller and DRAM.",
  },
  {
    id: "prefetch",
    title: "Next-line prefetch",
    units: ["loadstore", "prefetch", "l2", "l1"],
    note: "An illustrative prefetch request follows a demand access and brings a predicted line toward the core. Real prefetchers and cache placement vary.",
  },
  {
    id: "branch",
    title: "Branch misprediction",
    units: ["fetch", "predict", "decode", "rename", "scheduler", "alu", "fetch"],
    note: "The predictor steers fetch; when the ALU resolves the branch the other way, younger work is flushed and fetch is redirected.",
  },
];
const LAB_FOR: Partial<Record<Unit, PageId>> = {
  alu: "ooo",
  scheduler: "ooo",
  rename: "ooo",
  retire: "ooo",
  predict: "branch",
  tlb: "vm",
  l1: "coherence",
  l2: "coherence",
  llc: "multicore",
  interconnect: "coherence",
  memory: "vm",
  interrupt: "scheduling",
  fetch: "cpu",
  decode: "cpu",
  loadstore: "cpu",
  vector: "cpu",
};

const centre = (r: Rect) => [r.x + r.w / 2, r.y + r.h / 2] as const;
const PREFETCH_PATTERNS = {
  sequential: { label: "Sequential", addresses: [0x1000, 0x1040, 0x1080, 0x10c0, 0x1100, 0x1140] },
  scattered: { label: "Scattered", addresses: [0x1000, 0x1200, 0x1400, 0x1600, 0x1800, 0x1a00] },
  boundary: { label: "Page boundary", addresses: [0x1f80, 0x1fc0, 0x2000, 0x2040] },
};
type PrefetchPattern = keyof typeof PREFETCH_PATTERNS;
const addressText = (address: number) => `0x${address.toString(16)}`;
function coreBlocks(core: number): Block[] {
  const [ox, oy] = CORE_ORIGINS[core];
  return CORE_LAYOUT.map(({ unit, rect }) => ({
    id: `c${core}-${unit}`,
    unit,
    label: SHORT[unit] ?? unitInfo[unit].name,
    core,
    rect: { x: ox + rect.x, y: oy + rect.y, w: rect.w, h: rect.h },
  }));
}

export default function CpuExplorer({ go }: { go: Go }) {
  const [view, setView] = useState<"schematic" | "die">("schematic");
  const [core, setCore] = useState(0);
  const [selected, setSelected] = useState<string>("c0-rename");
  const [pathId, setPathId] = useState<string | null>("loadmiss");
  const [pathStep, setPathStep] = useState(0);
  const [prefetchPattern, setPrefetchPattern] = useState<PrefetchPattern>("sequential");
  const [prefetchEnabled, setPrefetchEnabled] = useState(true);
  const blocks = useMemo(() => [...SHARED, ...[0, 1, 2, 3].flatMap(coreBlocks)], []);
  const block = blocks.find((b) => b.id === selected) ?? blocks[0];
  const path = PATHS.find((p) => p.id === pathId) ?? null;
  const pathBlocks = path
    ? path.units.map((u) =>
        blocks.find((b) => (b.core === core && b.unit === u) || (b.core === undefined && b.unit === u))!,
      )
    : [];
  const player = usePlayer({
    position: pathStep,
    max: Math.max(0, pathBlocks.length - 1),
    onChange: setPathStep,
    baseMs: 700,
    disabled: !path,
  });
  const activeBlock = path ? pathBlocks[pathStep] : null;
  const info = block.unit === "core" || block.unit === "agent" ? null : unitInfo[block.unit];
  const prefetch = useMemo(() => simulateNextLinePrefetch(PREFETCH_PATTERNS[prefetchPattern].addresses, prefetchEnabled), [prefetchPattern, prefetchEnabled]);

  const choose = (b: Block) => {
    setSelected(b.id);
    if (b.core !== undefined) setCore(b.core);
  };

  return (
    <div className="ws">
      <div className="ws-toolbar">
        <span className="ws-title">
          <Cpu size={16} /> CPU Architecture Explorer
        </span>
        <span className="segmented">
          <button className={view === "schematic" ? "selected" : ""} onClick={() => setView("schematic")}>
            <LayoutGrid size={13} /> Floorplan
          </button>
          <button className={view === "die" ? "selected" : ""} onClick={() => setView("die")}>
            <ImageIcon size={13} /> Die image
          </button>
        </span>
        <span className="sep" />
        <Route size={14} color="var(--text-muted)" />
        <select
          className="tb-select"
          aria-label="Execution path"
          value={pathId ?? ""}
          onChange={(e) => {
            setPathId(e.target.value || null);
            setPathStep(0);
          }}
        >
          <option value="">No path</option>
          {PATHS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
        {path && <ExecControls player={player} position={pathStep} max={pathBlocks.length - 1} unit="Step" />}
        <span className="spacer" />
        <FidelityBadges items={["illustrative"]} compact />
      </div>
      <div className="ws-body explorer-body">
        <div className="explorer-viewport" aria-label="CPU floorplan">
          <div className="explorer-stage">
            {view === "die" ? (
              <div className="explorer-die">
                <img
                  src="/cpu-die-photo.png"
                  alt="Illustrative CPU die image (AI-generated, not a real product)"
                  draggable={false}
                />
                <svg viewBox="0 0 1000 560" className="explorer-overlay">
                  {[0, 1, 2, 3].map((c) => {
                    const x = 60 + (c % 2) * 470,
                      y = 40 + Math.floor(c / 2) * 250;
                    return (
                      <g
                        key={c}
                        data-block
                        className={"die-core" + (core === c ? " on" : "")}
                        onClick={() => setCore(c)}
                        role="button"
                        tabIndex={0}
                        aria-label={`Core ${c}`}
                        onKeyDown={(e) => e.key === "Enter" && setCore(c)}
                      >
                        <rect x={x} y={y} width={410} height={220} rx={8} />
                        <text x={x + 12} y={y + 24}>
                          Core {c} (conceptual region)
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            ) : (
              <svg viewBox="0 0 1000 660" className="explorer-svg">
                <rect x="4" y="4" width="992" height="652" rx="14" className="die-outline" />
                {SHARED.map((b) => (
                  <g
                    key={b.id}
                    data-block
                    className={
                      "blk shared " +
                      b.id +
                      (selected === b.id ? " sel" : "") +
                      (activeBlock === b ? " active" : "") +
                      (pathBlocks.includes(b) ? " onpath" : "")
                    }
                    onClick={() => choose(b)}
                    role="button"
                    tabIndex={0}
                    aria-label={b.label}
                    onKeyDown={(e) => e.key === "Enter" && choose(b)}
                  >
                    <rect
                      x={b.rect.x}
                      y={b.rect.y}
                      width={b.rect.w}
                      height={b.rect.h}
                      rx={b.id === "interconnect" ? 18 : 8}
                    />
                    {b.id === "llc" &&
                      [0, 1, 2, 3].map((i) => (
                        <rect
                          key={i}
                          className="slice"
                          x={b.rect.x + 12 + (i % 2) * 132}
                          y={b.rect.y + 40 + Math.floor(i / 2) * 86}
                          width={124}
                          height={76}
                          rx={5}
                        />
                      ))}
                    <text x={b.rect.x + 12} y={b.rect.y + (b.id === "interconnect" ? 13 : 22)}>
                      {b.label}
                    </text>
                  </g>
                ))}
                {CORE_ORIGINS.map(([ox, oy], c) => (
                  <g key={c}>
                    <line
                      x1={c % 2 ? ox : ox + CORE_W}
                      y1={oy + CORE_H / 2}
                      x2={c % 2 ? 658 : 342}
                      y2={oy + CORE_H / 2}
                      className="ring-stub"
                    />
                    <g
                      data-block
                      className={"core-frame" + (core === c ? " on" : "")}
                      onClick={() => setCore(c)}
                    >
                      <rect x={ox} y={oy} width={CORE_W} height={CORE_H} rx={10} />
                      <text x={ox + 10} y={oy + 17} className="core-title">
                        CORE {c}
                      </text>
                    </g>
                    {coreBlocks(c).map((b) => (
                      <g
                        key={b.id}
                        data-block
                        className={
                          "blk " +
                          b.unit +
                          (selected === b.id ? " sel" : "") +
                          (activeBlock?.id === b.id ? " active" : "") +
                          (pathBlocks.some((p) => p?.id === b.id) ? " onpath" : "")
                        }
                        onClick={() => choose(b)}
                        role="button"
                        tabIndex={0}
                        aria-label={`Core ${c} ${unitInfo[b.unit as Unit].name}`}
                        onKeyDown={(e) => e.key === "Enter" && choose(b)}
                      >
                        <rect x={b.rect.x} y={b.rect.y} width={b.rect.w} height={b.rect.h} rx={4} />
                        <text x={b.rect.x + 5} y={b.rect.y + 14}>
                          {b.label}
                        </text>
                      </g>
                    ))}
                  </g>
                ))}
                {path && (
                  <polyline
                    className="path-line"
                    points={pathBlocks
                      .slice(0, pathStep + 1)
                      .map((b) => centre(b.rect).join(","))
                      .join(" ")}
                  />
                )}
                {path &&
                  pathBlocks.slice(0, pathStep + 1).map((b, i) => {
                    const [cx, cy] = centre(b.rect);
                    return (
                      <g key={i} className={"path-dot" + (i === pathStep ? " now" : "")}>
                        <circle cx={cx + (i % 3) * 3} cy={cy + 8} r={9} />
                        <text x={cx + (i % 3) * 3} y={cy + 11.5}>
                          {i + 1}
                        </text>
                      </g>
                    );
                  })}
              </svg>
            )}
          </div>
        </div>
        <aside className="explorer-inspector">
          <Dock title="Inspector" meta={view === "die" ? "die image" : `core ${core}`}>
            {view === "die" ? (
              <>
                <section className="insp-section">
                  <h4>Die image</h4>
                  <p className="explorer-text">
                    The image is AI-generated and illustrative. The highlighted rectangles mark conceptual
                    core regions only; they are not a verified floorplan of any product. Switch to Floorplan
                    to select individual functional units.
                  </p>
                </section>
                <section className="insp-section">
                  <h4>Core {core}</h4>
                  <button className="tb-btn" onClick={() => go("multicore")}>
                    Open core execution state <ArrowRight size={13} />
                  </button>
                </section>
              </>
            ) : (
              <>
                <section className="insp-section">
                  <h4>
                    {block.core !== undefined ? `Core ${block.core}` : "Uncore (shared)"}{" "}
                    <span>{info?.category}</span>
                  </h4>
                  <div className="explorer-name">{info?.name ?? block.label}</div>
                  <p className="explorer-text">{info?.description}</p>
                  {block.unit === "llc" && (
                    <p className="explorer-text">
                      Shown as four slices, one per core stop on the ring. Any core can hit in any slice.
                    </p>
                  )}
                  {block.unit === "interrupt" && (
                    <p className="explorer-text">
                      In this floorplan the system agent also hosts I/O links and interrupt routing.
                    </p>
                  )}
                </section>
                {block.unit === "prefetch" && (
                  <section className="insp-section prefetch-model">
                    <h4>Next-line model <span>simulated</span></h4>
                    <div className="prefetch-controls">
                      <label>Access pattern
                        <select className="tb-select" value={prefetchPattern} onChange={(event) => setPrefetchPattern(event.target.value as PrefetchPattern)}>
                          {Object.entries(PREFETCH_PATTERNS).map(([id, pattern]) => <option key={id} value={id}>{pattern.label}</option>)}
                        </select>
                      </label>
                      <label className="prefetch-toggle"><input type="checkbox" checked={prefetchEnabled} onChange={(event) => setPrefetchEnabled(event.target.checked)} /> Prefetch enabled</label>
                    </div>
                    <dl className="prefetch-stats">
                      <div><dt>Demand misses</dt><dd>{prefetch.misses} / {prefetch.steps.length}</dd></div>
                      <div><dt>Useful prefetches</dt><dd>{prefetch.useful} / {prefetch.issued}</dd></div>
                      <div><dt>Unused evictions</dt><dd>{prefetch.unusedEvictions}</dd></div>
                    </dl>
                    <ol className="prefetch-steps" aria-label="Prefetch model events">
                      {prefetch.steps.map((step, index) => (
                        <li key={index}>
                          <code>{addressText(step.address)}</code>
                          <span>{step.hit ? step.useful ? "prefetch hit" : "hit" : "miss"}</span>
                          <small>{step.prefetched !== null ? `fetch ${addressText(step.prefetched)}` : step.reason === "page-boundary" ? "page boundary" : step.reason === "resident" ? "already resident" : "disabled"}</small>
                        </li>
                      ))}
                    </ol>
                    <p className="explorer-text dim">Four-line LRU cache, 64-byte lines, 4 KiB pages; prefetches complete immediately. This is a teaching model, not measured hardware activity.</p>
                  </section>
                )}
                {LAB_FOR[block.unit as Unit] && (
                  <section className="insp-section">
                    <h4>Explore it</h4>
                    <button className="tb-btn" onClick={() => go(LAB_FOR[block.unit as Unit]!)}>
                      Open related experiment <ArrowRight size={13} />
                    </button>{" "}
                    {block.core !== undefined && (
                      <button className="tb-btn" onClick={() => go("multicore")}>
                        Core execution state <ArrowRight size={13} />
                      </button>
                    )}
                  </section>
                )}
                <section className="insp-section">
                  <h4>
                    Execution path <span>{path ? `step ${pathStep + 1}/${pathBlocks.length}` : "none"}</span>
                  </h4>
                  {path ? (
                    <>
                      <p className="explorer-text">{path.note}</p>
                      <ol className="path-steps">
                        {pathBlocks.map((b, i) => (
                          <li key={i} className={i === pathStep ? "now" : i < pathStep ? "done" : ""}>
                            <button
                              onClick={() => {
                                player.stop();
                                setPathStep(i);
                                setSelected(b.id);
                              }}
                            >
                              {unitInfo[b.unit as Unit]?.name ?? b.label}
                            </button>
                          </li>
                        ))}
                      </ol>
                    </>
                  ) : (
                    <Unavailable title="No path selected">Choose an execution path in the toolbar.</Unavailable>
                  )}
                </section>
                <section className="insp-section">
                  <h4>About this floorplan</h4>
                  <p className="explorer-text dim">A generic four-core layout. Real dies differ.</p>
                </section>
              </>
            )}
          </Dock>
        </aside>
      </div>
    </div>
  );
}
