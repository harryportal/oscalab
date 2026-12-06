import { useEffect, useRef, useState } from "react";
import { BookOpen, ChevronUp, ExternalLink, Image as ImageIcon, LayoutGrid, Search } from "lucide-react";
import { CORE_LAYOUT, SHORT } from "./CpuExplorer";
import { regions, unitInfo } from "./DeepCpu";
import { CPU_REFERENCE, CPU_REFERENCE_UNITS, REFERENCE_SOURCES, type ReferenceSource } from "./cpu-reference-data";
import type { Unit } from "./trace-to-cpu";
import type { PageId } from "./ui-logic";
import { FidelityBadges } from "./workspace";
import "./explorer.css";
import "./cpu-reference.css";

type Go = (id: PageId, param?: string) => void;
type ReferenceBlock = { unit: Unit; x: number; y: number; w: number; h: number };

const blocks: ReferenceBlock[] = [
  ...CORE_LAYOUT.map(({ unit, rect }) => ({ unit, x: rect.x + 20, y: rect.y + 20, w: rect.w, h: rect.h })),
  { unit: "llc", x: 350, y: 46, w: 270, h: 38 },
  { unit: "interconnect", x: 350, y: 91, w: 270, h: 38 },
  { unit: "memory", x: 350, y: 136, w: 270, h: 38 },
  { unit: "interrupt", x: 350, y: 181, w: 270, h: 38 },
];
const functionalLabels: Partial<Record<Unit, string>> = { memory: "Memory controller → external DRAM" };
const dieLabels: Partial<Record<Unit, string>> = { l2: "L2", prefetch: "Prefetch", llc: "L3 / LLC", interconnect: "Fabric", memory: "MC", interrupt: "IRQ" };

export default function CpuReference({ componentId, go }: { componentId: string | null; go: Go }) {
  const active = componentId && Object.prototype.hasOwnProperty.call(CPU_REFERENCE, componentId) ? componentId as Unit : "fetch";
  const lesson = CPU_REFERENCE[active];
  const info = unitInfo[active];
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"die" | "functional">("die");
  const [showLabels, setShowLabels] = useState(true);
  const reader = useRef<HTMLElement>(null);
  const explorer = useRef<HTMLElement>(null);
  const matching = CPU_REFERENCE_UNITS.filter((unit) =>
    `${unitInfo[unit].name} ${unitInfo[unit].category} ${CPU_REFERENCE[unit].overview}`.toLowerCase().includes(query.trim().toLowerCase()),
  );

  useEffect(() => { reader.current?.scrollTo({ top: 0 }); }, [active]);
  const select = (unit: Unit) => {
    go("cpu-reference", unit);
    if (window.matchMedia("(max-width: 900px)").matches) reader.current?.scrollIntoView({ block: "start" });
  };

  return (
    <div className="ws cpu-reference">
      <div className="ws-toolbar">
        <span className="ws-title"><BookOpen size={16} /> CPU Component Reference</span>
        <span className="spacer" />
        <FidelityBadges items={["reference", "illustrative"]} compact />
      </div>
      <div className="ws-body cpu-reference-layout">
        <section className="cpu-reference-explorer" aria-label="CPU component map" ref={explorer}>
          <div className="cpu-reference-map-heading"><span>CPU component map</span><span className="segmented">
            <button className={view === "die" ? "selected" : ""} aria-pressed={view === "die"} onClick={() => setView("die")}><ImageIcon size={13} /> Illustrative die</button>
            <button className={view === "functional" ? "selected" : ""} aria-pressed={view === "functional"} onClick={() => setView("functional")}><LayoutGrid size={13} /> Functional map</button>
          </span></div>
          {view === "die" ? (
            <>
              <div className="cpu-reference-die" role="group" aria-label="Illustrative CPU component regions">
                <img src="/cpu-die-photo.png" alt="AI-generated illustrative CPU die; component positions are conceptual" draggable={false} />
                {regions.map((region) => <button key={region.id} className={`cpu-reference-die-region${region.id === active ? " selected" : ""}`}
                  style={{ left: `${region.x}%`, top: `${region.y}%`, width: `${region.w}%`, height: `${region.h}%` }}
                  aria-label={unitInfo[region.id].name} title={unitInfo[region.id].name} aria-pressed={region.id === active}
                  onClick={() => select(region.id)}>{showLabels && <span>{dieLabels[region.id] ?? SHORT[region.id] ?? unitInfo[region.id].name}</span>}</button>)}
              </div>
              <div className="cpu-reference-die-caption"><span>AI-generated illustration; component locations are conceptual. DRAM is external to the die.</span><label><input type="checkbox" checked={showLabels} onChange={(event) => setShowLabels(event.target.checked)} /> Labels</label></div>
            </>
          ) : <><svg className="explorer-svg cpu-reference-map" viewBox="0 0 640 270" role="group" aria-label="Select a CPU component">
            <rect x="4" y="4" width="632" height="252" rx="8" className="die-outline" />
            <g className="core-frame on"><rect x="20" y="20" width="300" height="230" rx="8" /><text x="30" y="37" className="core-title">CORE</text></g>
            <g className="core-frame"><rect x="340" y="20" width="290" height="230" rx="8" /><text x="350" y="37" className="core-title">SHARED / SYSTEM</text></g>
            {blocks.map((block) => (
              <g key={block.unit} className={`blk ${block.unit}${active === block.unit ? " sel" : ""}`} role="button" tabIndex={0}
                aria-label={unitInfo[block.unit].name} aria-pressed={active === block.unit} onClick={() => select(block.unit)}
                onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(block.unit); } }}>
                <title>{unitInfo[block.unit].name}</title>
                <rect x={block.x} y={block.y} width={block.w} height={block.h} rx="4" />
                <text x={block.x + 6} y={block.y + 16}>{functionalLabels[block.unit] ?? SHORT[block.unit] ?? unitInfo[block.unit].name}</text>
              </g>
            ))}
          </svg><p className="cpu-reference-die-caption">Functional groups are conceptual, not physical coordinates.</p></>}
          <div className="cpu-reference-index-heading"><span>Components</span><span>{matching.length}</span></div>
          <label className="cpu-reference-search"><Search size={15} /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a component" aria-label="Find a CPU component" /></label>
          <nav className="cpu-reference-index" aria-label="CPU components">
            {matching.map((unit) => (
              <button key={unit} className={unit === active ? "selected" : ""} aria-current={unit === active ? "page" : undefined} onClick={() => select(unit)}>
                <span>{unitInfo[unit].name}</span><small>{unitInfo[unit].category}</small>
              </button>
            ))}
            {!matching.length && <p>No matching components.</p>}
          </nav>
        </section>
        <article className="cpu-reference-reader" ref={reader} aria-label={`${info.name} reference`}>
          <div className="cpu-reference-article">
            <div className="cpu-reference-return"><button className="tb-btn" onClick={() => explorer.current?.scrollIntoView({ block: "start" })}><ChevronUp size={14} /> Components</button></div>
            <div className="cpu-reference-category">{info.category}</div>
            <h1>{info.name}</h1>
            <p className="cpu-reference-overview">{lesson.overview}</p>
            {lesson.sections.map((section) => (
              <section key={section.title} className="cpu-reference-section">
                <h2>{section.title}</h2>
                {section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
              </section>
            ))}
            <section className="cpu-reference-section cpu-reference-example">
              <h2>Example</h2><p>{lesson.example}</p>
            </section>
            <section className="cpu-reference-section">
              <h2>Key idea</h2><p>{lesson.takeaway}</p>
            </section>
            <section className="cpu-reference-section cpu-reference-sources" aria-label="Sources">
              <h2>Sources</h2>
              <ol>
                {lesson.sources.map((citation) => {
                  const source: ReferenceSource = REFERENCE_SOURCES[citation.source];
                  return <li key={`${citation.source}-${citation.location}`}>
                    <strong>{source.title}</strong><span>{source.author} · {source.edition}</span><span>{citation.location}</span>
                    <small>Provided as {source.filename}</small>
                    {source.url && <a href={source.url} target="_blank" rel="noreferrer">Open source <ExternalLink size={12} /></a>}
                  </li>;
                })}
              </ol>
            </section>
          </div>
        </article>
      </div>
    </div>
  );
}