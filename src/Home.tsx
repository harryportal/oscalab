import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Circle,
  Clock,
  Code2,
  Cpu,
  MemoryStick,
  Network,
} from "lucide-react";
import { GROUPS, PAGES, page as pageInfo } from "./nav";
import { LESSONS } from "./lessons";
import { useProgress, useRecent } from "./store";
import { useBackend } from "./ui";
import { FidelityBadges, PageHeader } from "./workspace";
import type { PageId } from "./ui-logic";

type Go = (id: PageId, param?: string) => void;

const FEATURED: { id: PageId; blurb: string }[] = [
  {
    id: "codecpu",
    blurb:
      "Compile C++ with Clang, then step the real instructions with registers, stack memory and a linked pipeline view.",
  },
  {
    id: "ooo",
    blurb: "Rename, issue and retire micro-ops cycle by cycle; select any µop to see its dependencies.",
  },
  { id: "vm", blurb: "Decompose x86-64 addresses, walk four page-table levels and watch the TLB fill." },
  {
    id: "coherence",
    blurb: "Drive MESI transitions across private caches and inspect every bus transaction.",
  },
];

export function Home({ go }: { go: Go }) {
  const recent = useRecent().filter((p) => p !== "home");
  const progress = useProgress();
  const backend = useBackend();
  const last = LESSONS.find((l) => l.id === progress.last);
  const started = LESSONS.filter((l) => progress.lessons[l.id]);
  return (
    <>
      <section className="home-hero">
        <div className="home-hero-text">
          <div className="eyebrow">OS LAB STUDIO</div>
          <h1>A workbench for operating systems and CPU architecture.</h1>
          <p>
            Compile real C++ and follow it through registers, memory and an out-of-order pipeline. Explore
            schedulers, page tables and cache coherence in deterministic simulators. Every view states whether
            its data is real, emulated or simulated.
          </p>
          <div className="lab-actions" style={{ marginTop: 18 }}>
            <button className="tb-btn primary" onClick={() => go("codecpu")}>
              <Code2 size={14} /> Open C++ workbench
            </button>
            <button className="tb-btn" onClick={() => go("learn", last?.id)}>
              <BookOpen size={14} /> {last ? "Continue lesson" : "Start a guided lesson"}
            </button>
            <button className="tb-btn" onClick={() => go("explorer")}>
              <Cpu size={14} /> Explore a CPU die
            </button>
          </div>
          <div className="home-status">
            <span className={"conn " + backend.status}>
              <i /> compiler backend {backend.status}
            </span>
            {backend.status === "offline" && (
              <span>
                Start it with <code>./start.sh</code> to compile C++.
              </span>
            )}
          </div>
        </div>
        <div className="home-hero-visuals" aria-hidden="true">
          <button className="home-visual" tabIndex={-1} onClick={() => go("explorer")}>
            <img src="/cpu-die-photo.png" alt="" />
            <span>CPU die · illustrative</span>
          </button>
          <button className="home-visual" tabIndex={-1} onClick={() => go("board")}>
            <img src="/motherboard-photo.png" alt="" />
            <span>Motherboard · illustrative</span>
          </button>
        </div>
      </section>

      <div className="section-title">
        <h2>Featured experiments</h2>
        <button className="link-button" onClick={() => go("experiments")}>
          All experiments <ArrowRight size={12} />
        </button>
      </div>
      <div className="card-grid">
        {FEATURED.map(({ id, blurb }) => {
          const p = pageInfo(id);
          return (
            <button key={id} className="card" onClick={() => go(id)}>
              <span className="card-head">
                <p.icon size={16} /> {p.title}
              </span>
              <p>{blurb}</p>
              <FidelityBadges items={p.fidelity} />
            </button>
          );
        })}
      </div>

      <div className="home-columns">
        <div>
          <div className="section-title">
            <h2>Continue learning</h2>
            <span>
              {started.length
                ? `${started.filter((l) => progress.lessons[l.id].completed).length} of ${LESSONS.length} complete`
                : "No lessons started yet"}
            </span>
          </div>
          <div className="list-panel">
            {LESSONS.map((l) => {
              const state = progress.lessons[l.id];
              return (
                <button key={l.id} className="list-row" onClick={() => go("learn", l.id)}>
                  {state?.completed ? (
                    <CheckCircle2 size={15} color="var(--success)" />
                  ) : (
                    <Circle size={15} color={state ? "var(--accent-primary)" : "var(--text-muted)"} />
                  )}
                  <span>
                    {l.title}
                    <small>{l.chapter}</small>
                  </span>
                  <ArrowRight size={13} />
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <div className="section-title">
            <h2>Recently used</h2>
            <span>Stored in this browser</span>
          </div>
          <div className="list-panel">
            {recent.length === 0 && <div className="nav-empty">Experiments you open will appear here.</div>}
            {recent.map((id) => {
              const p = pageInfo(id);
              return (
                <button key={id} className="list-row" onClick={() => go(id)}>
                  <Clock size={14} color="var(--text-muted)" />
                  <span>
                    {p.title}
                    <small>{p.group}</small>
                  </span>
                  <ArrowRight size={13} />
                </button>
              );
            })}
          </div>
          <div className="section-title">
            <h2>Jump to a topic</h2>
          </div>
          <div className="topic-grid">
            {(
              [
                ["CPU execution", Code2, "codecpu"],
                ["Memory", MemoryStick, "vm"],
                ["Concurrency", Network, "race"],
                ["OS concepts", BookOpen, "concepts"],
              ] as const
            ).map(([label, Icon, id]) => (
              <button key={id} className="topic" onClick={() => go(id)}>
                <Icon size={16} /> {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

export function Experiments({ go }: { go: Go }) {
  return (
    <>
      <PageHeader
        eyebrow="Experiments"
        title="All experiments"
        description="Each experiment lists its execution model. Real compilation and emulation come from the local backend; everything else is a deterministic educational simulation."
      />
      {GROUPS.filter((g) => g !== "Studio").map((g) => (
        <div key={g}>
          <div className="section-title">
            <h2>{g}</h2>
          </div>
          <div className="card-grid">
            {PAGES.filter((p) => p.group === g).map((p) => (
              <button key={p.id} className="card" onClick={() => go(p.id)}>
                <span className="card-head">
                  <p.icon size={16} /> {p.title}
                </span>
                <p>{p.description}</p>
                <FidelityBadges items={p.fidelity} />
              </button>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
