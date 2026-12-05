import { useEffect, useState, type ReactNode } from "react";
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  GraduationCap,
  Lightbulb,
  ListChecks,
  Target,
} from "lucide-react";
import { LESSONS, lessonById } from "./lessons";
import { page as pageInfo } from "./nav";
import { updateLesson, useProgress } from "./store";
import { CompactContext, Dock, Split, useMediaQuery } from "./workspace";
import type { PageId } from "./ui-logic";
import "./learn.css";

type Go = (id: PageId, param?: string) => void;

export default function Learn({
  go,
  lessonId,
  renderLab,
}: {
  go: Go;
  lessonId: string | null;
  renderLab: (id: PageId) => ReactNode;
}) {
  const progress = useProgress();
  const narrow = useMediaQuery("(max-width: 1100px)");
  const lesson = lessonById(lessonId) ?? lessonById(progress.last ?? null) ?? LESSONS[0];
  const [mode, setMode] = useState<"guided" | "explore">("guided");
  const [mobileTab, setMobileTab] = useState<"lesson" | "lab">("lesson");
  const state = progress.lessons[lesson.id] ?? { answers: {}, done: [], completed: false };
  const answer = state.answers.prediction;
  const index = LESSONS.indexOf(lesson);
  useEffect(() => {
    updateLesson(lesson.id, () => ({}));
  }, [lesson.id]);
  const toggle = (id: string) =>
    updateLesson(lesson.id, (p) => ({
      done: p.done.includes(id) ? p.done.filter((x) => x !== id) : [...p.done, id],
    }));
  const lab = pageInfo(lesson.lab);

  const lessonPane = (
    <Dock title="Lesson" icon={<GraduationCap size={13} />} meta={`${index + 1} / ${LESSONS.length}`}>
      <nav className="lesson-nav" aria-label="Lessons">
        {LESSONS.map((l) => {
          const s = progress.lessons[l.id];
          return (
            <button
              key={l.id}
              aria-current={l.id === lesson.id ? "page" : undefined}
              onClick={() => go("learn", l.id)}
              title={l.title}
            >
              {s?.completed ? <CheckCircle2 size={13} color="var(--success)" /> : <Circle size={13} />}
              <span>{l.title}</span>
            </button>
          );
        })}
      </nav>
      <article className="lesson">
        <div className="eyebrow">{lesson.chapter}</div>
        <h1>{lesson.title}</h1>
        <p className="lesson-summary">{lesson.summary}</p>
        <section className="lesson-box">
          <h3>
            <Target size={14} /> Learning objectives
          </h3>
          <ul>
            {lesson.objectives.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        </section>
        {lesson.sections.map((s) => (
          <section key={s.heading}>
            <h2>{s.heading}</h2>
            {s.body.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
            {s.code && <pre className="lesson-code">{s.code}</pre>}
          </section>
        ))}
        <section className="lesson-box predict">
          <h3>
            <Lightbulb size={14} /> Predict before you run
          </h3>
          <p>{lesson.prediction.question}</p>
          <div className="lesson-options" role="radiogroup" aria-label="Prediction">
            {lesson.prediction.options.map((o, i) => (
              <button
                key={o}
                role="radio"
                aria-checked={answer === i}
                className={
                  answer === undefined
                    ? ""
                    : i === lesson.prediction.answer
                      ? "right"
                      : answer === i
                        ? "wrong"
                        : ""
                }
                onClick={() => updateLesson(lesson.id, (p) => ({ answers: { ...p.answers, prediction: i } }))}
              >
                {o}
              </button>
            ))}
          </div>
          {answer !== undefined && (
            <p
              className={"lesson-feedback " + (answer === lesson.prediction.answer ? "right" : "wrong")}
              role="status"
            >
              {answer === lesson.prediction.answer ? "Correct. " : "Not quite. "}
              {lesson.prediction.explanation}
            </p>
          )}
        </section>
        <section className="lesson-box">
          <h3>
            <ListChecks size={14} /> In the experiment
          </h3>
          {lesson.steps.map((s) => (
            <label key={s.id} className="lesson-check">
              <input type="checkbox" checked={state.done.includes(s.id)} onChange={() => toggle(s.id)} />
              <span>{s.text}</span>
            </label>
          ))}
          <p className="dim" style={{ fontSize: 11 }}>
            Ticks are your own record; OS Lab does not check them automatically.
          </p>
        </section>
        <section className="lesson-box">
          <h3>
            <BookOpen size={14} /> Exercises
          </h3>
          {lesson.exercises.map((e) => (
            <label key={e.id} className="lesson-check">
              <input type="checkbox" checked={state.done.includes(e.id)} onChange={() => toggle(e.id)} />
              <span>
                {e.prompt}
                <small>Hint: {e.hint}</small>
              </span>
            </label>
          ))}
        </section>
        <div className="lesson-footer">
          <button
            className="tb-btn"
            disabled={index === 0}
            onClick={() => go("learn", LESSONS[index - 1]?.id)}
          >
            <ChevronLeft size={13} /> Previous
          </button>
          <button
            className={"tb-btn" + (state.completed ? "" : " primary")}
            onClick={() => updateLesson(lesson.id, (p) => ({ completed: !p.completed }))}
          >
            {state.completed ? <CheckCircle2 size={13} /> : null}{" "}
            {state.completed ? "Completed" : "Mark lesson complete"}
          </button>
          <button
            className="tb-btn"
            disabled={index === LESSONS.length - 1}
            onClick={() => go("learn", LESSONS[index + 1]?.id)}
          >
            Next <ChevronRight size={13} />
          </button>
        </div>
      </article>
    </Dock>
  );
  const labPane = (
    <CompactContext.Provider value={mode === "guided"}>
      <div className={"lesson-lab" + (lab.layout === "page" ? " page" : "")}>
        {lab.layout === "page" ? (
          <div className="page-container">{renderLab(lesson.lab)}</div>
        ) : (
          renderLab(lesson.lab)
        )}
      </div>
    </CompactContext.Provider>
  );
  return (
    <div className="ws">
      <div className="ws-toolbar">
        <span className="ws-title">
          <GraduationCap size={16} /> Guided Lessons
        </span>
        <span className="segmented">
          <button className={mode === "guided" ? "selected" : ""} onClick={() => setMode("guided")}>
            Guided
          </button>
          <button className={mode === "explore" ? "selected" : ""} onClick={() => setMode("explore")}>
            Explore freely
          </button>
        </span>
        <span className="tb-readout">
          Experiment: <b>{lab.title}</b>
        </span>
        <button className="tb-btn" onClick={() => go(lesson.lab)}>
          Open full experiment <ChevronRight size={13} />
        </button>
        <span className="spacer" />
      </div>
      <div className="ws-body">
        {mode === "explore" ? (
          labPane
        ) : narrow ? (
          <Dock
            tabs={[
              { id: "lesson" as const, label: "Lesson" },
              { id: "lab" as const, label: lab.title },
            ]}
            tab={mobileTab}
            onTab={setMobileTab}
            flush
          >
            <div className="dock-fill">{mobileTab === "lesson" ? lessonPane : labPane}</div>
          </Dock>
        ) : (
          <Split size={460} min={340} storageKey="learn-left" label="lesson">
            {lessonPane}
            {labPane}
          </Split>
        )}
      </div>
    </div>
  );
}
