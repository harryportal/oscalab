import { useEffect, useRef } from "react";
import { ArrowRight, CheckCircle2, Circle } from "lucide-react";
import { FIDELITY_LABEL, page as pageInfo, type Fidelity } from "./nav";
import { CONCEPTS, GLOSSARY } from "./reference-data";
import { LESSONS } from "./lessons";
import { updateLesson, useProgress } from "./store";
import { PageHeader } from "./workspace";
import type { PageId } from "./ui-logic";

type Go = (id: PageId, param?: string) => void;

export function Concepts({ go }: { go: Go }) {
  return (
    <>
      <PageHeader
        eyebrow="Learning"
        title="OSTEP concepts"
        description="The concept map of Operating Systems: Three Easy Pieces, plus the hardware topics OS Lab adds. Concepts without an experiment are marked as planned."
        fidelity={["reference"]}
      />
      <div className="concept-grid">
        {CONCEPTS.map((group) => (
          <section key={group.name} className="list-panel">
            <h3 className="list-panel-title">{group.name}</h3>
            {group.items.map((item) =>
              item.page || item.lesson ? (
                <div key={item.title} className="list-row static">
                  <span>{item.title}</span>
                  <span className="row-actions">
                    {item.lesson && (
                      <button className="pill" onClick={() => go("learn", item.lesson)}>
                        Lesson
                      </button>
                    )}
                    {item.page && (
                      <button className="pill" onClick={() => go(item.page!)}>
                        {pageInfo(item.page).title} <ArrowRight size={11} />
                      </button>
                    )}
                  </span>
                </div>
              ) : (
                <div key={item.title} className="list-row static muted">
                  <span>{item.title}</span>
                  <span className="soon-tag">Planned</span>
                </div>
              ),
            )}
          </section>
        ))}
      </div>
    </>
  );
}

const MODELS: { id: Fidelity; text: string }[] = [
  {
    id: "real",
    text: "Clang compiles your C++; the instructions, bytes and source-line mapping come from the actual object file.",
  },
  {
    id: "emulated",
    text: "On macOS the compiled bytes execute in the Unicorn x86-64 emulator; on Linux x86-64 they run natively under ptrace single-stepping. Registers and stack memory are real architectural state; there is no timing.",
  },
  {
    id: "simulated",
    text: "Pipelines, reorder buffers, caches, coherence, scheduling and paging are deterministic educational models. Their cycle counts and statistics are not hardware measurements.",
  },
  {
    id: "illustrative",
    text: "Die imagery, floorplans and motherboard layouts are conceptual. They do not represent a specific product.",
  },
];
const SHORTCUTS: [string, string][] = [
  ["Ctrl/⌘ K", "Search experiments, lessons and glossary"],
  ["Ctrl/⌘ \\", "Collapse or expand the sidebar"],
  ["← / →", "Step backward / forward in the active experiment"],
  ["Space", "Run or pause"],
  ["Home / End", "Jump to the start / end of the timeline"],
  ["Ctrl/⌘ Enter", "Compile (in the C++ editor)"],
  ["Arrow keys on a divider", "Resize panels (Shift for larger steps)"],
];

export function Reference({ focus }: { focus: string | null }) {
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => {
    target.current?.scrollIntoView({ block: "center" });
  }, [focus]);
  return (
    <>
      <PageHeader
        eyebrow="Reference"
        title="Reference"
        description="Execution models, glossary and keyboard shortcuts."
        fidelity={["reference"]}
      />
      <div className="section-title">
        <h2>Execution models</h2>
      </div>
      <div className="card-grid">
        {MODELS.map((m) => (
          <div key={m.id} className="card">
            <span className={`badge badge-${m.id}`} style={{ justifySelf: "start" }}>
              <i /> {FIDELITY_LABEL[m.id]}
            </span>
            <p>{m.text}</p>
          </div>
        ))}
      </div>
      <div className="section-title">
        <h2>Glossary</h2>
        <span>{GLOSSARY.length} terms</span>
      </div>
      <dl className="glossary">
        {GLOSSARY.map((g) => (
          <div
            key={g.term}
            ref={g.term === focus ? target : undefined}
            className={g.term === focus ? "focused" : ""}
          >
            <dt>{g.term}</dt>
            <dd>
              {g.definition}
              {g.page && <span className="glossary-link"> · {pageInfo(g.page).title}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <div className="section-title">
        <h2>Keyboard shortcuts</h2>
      </div>
      <dl className="glossary">
        {SHORTCUTS.map(([k, v]) => (
          <div key={k}>
            <dt>
              <kbd>{k}</kbd>
            </dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export function Exercises({ go }: { go: Go }) {
  const progress = useProgress();
  const total = LESSONS.reduce((n, l) => n + l.exercises.length, 0);
  const done = LESSONS.reduce(
    (n, l) => n + l.exercises.filter((e) => progress.lessons[l.id]?.done.includes(e.id)).length,
    0,
  );
  return (
    <>
      <PageHeader
        eyebrow="Learning"
        title="Exercises"
        description="Open-ended exercises from every lesson. Mark them done when you are satisfied with your answer; progress is stored in this browser only."
        actions={
          <span className="tb-readout">
            {done} / {total} marked done
          </span>
        }
      />
      {LESSONS.map((l) => (
        <section key={l.id} className="list-panel" style={{ marginBottom: 12 }}>
          <h3 className="list-panel-title">
            {l.title}
            <button className="pill" onClick={() => go("learn", l.id)}>
              Open lesson <ArrowRight size={11} />
            </button>
          </h3>
          {l.exercises.map((e) => {
            const isDone = !!progress.lessons[l.id]?.done.includes(e.id);
            return (
              <div key={e.id} className="list-row static exercise">
                <button
                  className="icon-button"
                  aria-pressed={isDone}
                  aria-label={isDone ? "Mark as not done" : "Mark as done"}
                  onClick={() =>
                    updateLesson(l.id, (p) => ({
                      done: isDone ? p.done.filter((x) => x !== e.id) : [...p.done, e.id],
                    }))
                  }
                >
                  {isDone ? <CheckCircle2 size={16} color="var(--success)" /> : <Circle size={16} />}
                </button>
                <span>
                  {e.prompt}
                  <small>Hint: {e.hint}</small>
                </span>
              </div>
            );
          })}
        </section>
      ))}
    </>
  );
}
