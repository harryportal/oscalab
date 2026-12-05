import { ArrowRight, BookOpen, Clock, Code2, Cpu } from "lucide-react";
import { GROUPS, PAGES, page as pageInfo } from "./nav";
import { LESSONS } from "./lessons";
import { useProgress, useRecent } from "./store";
import { useBackend } from "./ui";
import { FidelityBadges, PageHeader } from "./workspace";
import type { PageId } from "./ui-logic";

type Go = (id: PageId, param?: string) => void;

const FEATURED: PageId[] = ["codecpu", "ooo", "vm", "coherence"];

export function Home({ go }: { go: Go }) {
  const recent = useRecent()
    .filter((p) => p !== "home" && p !== "experiments")
    .slice(0, 3);
  const progress = useProgress();
  const backend = useBackend();
  const last = LESSONS.find((l) => l.id === progress.last);
  const done = LESSONS.filter((l) => progress.lessons[l.id]?.completed).length;
  const next = last && !progress.lessons[last.id]?.completed ? last : LESSONS.find((l) => !progress.lessons[l.id]?.completed);
  return (
    <>
      <section className="home-hero">
        <div className="home-hero-text">
          <div className="eyebrow">OS Lab Studio</div>
          <h1>Operating systems and CPU architecture, step by step.</h1>
          <p>
            Compile C++ and trace it through registers, memory and the pipeline. Every view is labelled real,
            emulated or simulated.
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
                Run <code>./start.sh</code> to compile C++.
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
        {FEATURED.map((id) => {
          const p = pageInfo(id);
          return (
            <button key={id} className="card" onClick={() => go(id)}>
              <span className="card-head">
                <p.icon size={16} /> {p.title}
              </span>
              <p>{p.description}</p>
              <FidelityBadges items={p.fidelity} compact />
            </button>
          );
        })}
      </div>

      {(next || recent.length > 0) && (
        <>
          <div className="section-title">
            <h2>Pick up where you left off</h2>
          </div>
          <div className="resume-row">
            {next && (
              <button className="card" onClick={() => go("learn", next.id)}>
                <span className="card-head">
                  <BookOpen size={16} /> {next.title}
                </span>
                <p>{next.chapter}</p>
                <span className="resume-meta">
                  Lesson · {done} of {LESSONS.length} complete
                </span>
              </button>
            )}
            {recent.map((id) => {
              const p = pageInfo(id);
              return (
                <button key={id} className="card" onClick={() => go(id)}>
                  <span className="card-head">
                    <p.icon size={16} /> {p.title}
                  </span>
                  <p>{p.description}</p>
                  <span className="resume-meta">
                    <Clock size={12} /> Recently opened
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

export function Experiments({ go }: { go: Go }) {
  return (
    <>
      <PageHeader
        eyebrow="Experiments"
        title="All experiments"
        description="Real and emulated views use the local backend; the rest are simulations."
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
                <FidelityBadges items={p.fidelity} compact />
              </button>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
