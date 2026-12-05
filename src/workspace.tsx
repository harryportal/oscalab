import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronFirst, ChevronLast, ChevronUp, Pause, Play, RotateCcw, StepBack, StepForward } from "lucide-react";
import { FIDELITY_LABEL, type Fidelity } from "./nav";
import { settingsStore, useSettings } from "./store";
import { useLabActive, usePlaybackKeys } from "./ui";
import { applyAction, type PlaybackAction } from "./ui-logic";

export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** True when a workspace is embedded in a narrow host (e.g. beside a lesson), regardless of viewport width. */
export const CompactContext = createContext(false);
export function useNarrow(query = "(max-width: 1180px)") {
  return useMediaQuery(query) || useContext(CompactContext);
}

function readSize(key: string | undefined, fallback: number) {
  if (!key) return fallback;
  const stored = Number(localStorage.getItem(`oslab.split.${key}`));
  return Number.isFinite(stored) && stored > 0 ? stored : fallback;
}

/** Two panes with a draggable, keyboard-adjustable divider. `size` (px) applies to the `fixed` pane. */
export function Split({
  direction = "horizontal",
  size: initial,
  min = 160,
  fixed = "first",
  storageKey,
  label,
  collapsedSize,
  children,
}: {
  direction?: "horizontal" | "vertical";
  size: number;
  min?: number;
  fixed?: "first" | "last";
  storageKey?: string;
  label: string;
  /** When set, the fixed pane is pinned to this size and the divider is hidden. */
  collapsedSize?: number;
  children: [React.ReactNode, React.ReactNode];
}) {
  const [size, setSize] = useState(() => readSize(storageKey, initial));
  const [dragging, setDragging] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const vertical = direction === "vertical";
  const clamp = useCallback(
    (value: number) => {
      const rect = container.current?.getBoundingClientRect();
      const total = rect ? (vertical ? rect.height : rect.width) : Infinity;
      return Math.round(Math.max(min, Math.min(total - min, value)));
    },
    [min, vertical],
  );
  useEffect(() => {
    if (storageKey) localStorage.setItem(`oslab.split.${storageKey}`, String(size));
  }, [size, storageKey]);
  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragging || !container.current) return;
    const rect = container.current.getBoundingClientRect();
    const offset = vertical ? e.clientY - rect.top : e.clientX - rect.left;
    const total = vertical ? rect.height : rect.width;
    setSize(clamp(fixed === "first" ? offset : total - offset));
  };
  const step = (delta: number) => setSize((s) => clamp(s + (fixed === "first" ? delta : -delta)));
  const style = { [vertical ? "height" : "width"]: collapsedSize ?? size, flex: "none" } as React.CSSProperties;
  const [a, b] = children;
  return (
    <div ref={container} className={"split" + (vertical ? " vertical" : "")}>
      <div
        className={"pane" + (fixed === "first" ? "" : " grow")}
        style={fixed === "first" ? style : undefined}
      >
        {a}
      </div>
      <button
        type="button"
        className={"split-handle" + (dragging ? " dragging" : "")}
        hidden={collapsedSize !== undefined}
        role="separator"
        aria-orientation={vertical ? "horizontal" : "vertical"}
        aria-label={`Resize ${label}`}
        aria-valuenow={size}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        onKeyDown={(e) => {
          const back = vertical ? "ArrowUp" : "ArrowLeft",
            forward = vertical ? "ArrowDown" : "ArrowRight";
          if (e.key === back || e.key === forward) {
            e.preventDefault();
            step((e.key === forward ? 1 : -1) * (e.shiftKey ? 64 : 16));
          }
        }}
      />
      <div
        className={"pane" + (fixed === "last" ? "" : " grow")}
        style={fixed === "last" ? style : undefined}
      >
        {b}
      </div>
    </div>
  );
}

export type DockTab<T extends string> = { id: T; label: string };
/** Extra controls a parent injects into the head of the next Dock down the tree. */
const DockAction = createContext<React.ReactNode>(null);

/** Main content above a bottom panel that collapses to its header; the open state persists. */
export function BottomPanel({
  storageKey,
  size,
  min,
  label,
  children,
}: {
  storageKey: string;
  size: number;
  min: number;
  label: string;
  children: [React.ReactNode, React.ReactNode];
}) {
  const key = `oslab.open.${storageKey}`;
  const [open, setOpen] = useState(() => localStorage.getItem(key) === "true");
  useEffect(() => localStorage.setItem(key, String(open)), [key, open]);
  const [main, panel] = children;
  return (
    <Split
      direction="vertical"
      size={size}
      min={min}
      fixed="last"
      storageKey={storageKey}
      label={label}
      collapsedSize={open ? undefined : 41}
    >
      {main}
      <DockAction.Provider
        value={
          <button
            className="tb-btn icon dock-toggle"
            aria-expanded={open}
            aria-label={open ? `Collapse ${label}` : `Expand ${label}`}
            title={open ? `Collapse ${label}` : `Expand ${label}`}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </button>
        }
      >
        {panel}
      </DockAction.Provider>
    </Split>
  );
}

/** A titled (optionally tabbed) region of a workspace. */
export function Dock<T extends string>({
  title,
  icon,
  tabs,
  tab,
  onTab,
  meta,
  flush,
  children,
}: {
  title?: string;
  icon?: React.ReactNode;
  tabs?: DockTab<T>[];
  tab?: T;
  onTab?: (t: T) => void;
  meta?: React.ReactNode;
  flush?: boolean;
  children: React.ReactNode;
}) {
  const action = useContext(DockAction);
  return (
    <section className="dock" aria-label={title ?? tabs?.find((t) => t.id === tab)?.label}>
      <div className="dock-head" role={tabs ? "tablist" : undefined}>
        {title && (
          <span className="dock-title">
            {icon}
            {title}
          </span>
        )}
        {tabs?.map((t) => (
          <button
            key={t.id}
            role="tab"
            className="dock-tab"
            aria-selected={t.id === tab}
            onClick={() => onTab?.(t.id)}
          >
            {t.label}
          </button>
        ))}
        {meta !== undefined && <span className="dock-meta">{meta}</span>}
        {action && <span className="dock-actions">{action}</span>}
      </div>
      <div className={"dock-body" + (flush ? " flush" : "")}>
        <DockAction.Provider value={null}>{children}</DockAction.Provider>
      </div>
    </section>
  );
}

const SHORT: Record<Fidelity, string> = {
  real: "Real",
  emulated: "Emulated",
  simulated: "Simulated",
  illustrative: "Illustrative",
  reference: "Reference",
};
export function FidelityBadges({ items, compact }: { items: Fidelity[]; compact?: boolean }) {
  return (
    <div className="badges">
      {items.map((f) => (
        <span key={f} className={`badge badge-${f}`} title={FIDELITY_LABEL[f]}>
          <i /> {compact ? SHORT[f] : FIDELITY_LABEL[f]}
        </span>
      ))}
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  fidelity,
  actions,
}: {
  eyebrow: string;
  title: string;
  description?: React.ReactNode;
  fidelity?: Fidelity[];
  actions?: React.ReactNode;
}) {
  return (
    <header className="page-head">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      <div style={{ display: "grid", gap: 8, justifyItems: "end" }}>
        {fidelity && fidelity.length > 0 && <FidelityBadges items={fidelity} />}
        {actions}
      </div>
    </header>
  );
}

export function Unavailable({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="unavailable" role="note">
      <b>{title}</b>
      <span>{children}</span>
    </div>
  );
}

/** Playback state machine shared by every execution toolbar: play/pause, stepping and global speed. */
export function usePlayer({
  position,
  max,
  onChange,
  baseMs = 450,
  keyboard = true,
  disabled = false,
}: {
  position: number;
  max: number;
  onChange: (p: number) => void;
  baseMs?: number;
  keyboard?: boolean;
  disabled?: boolean;
}) {
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const active = useLabActive();
  const { speed } = useSettings();
  const latest = useRef({ position, onChange });
  latest.current = { position, onChange };
  const interval = baseMs / speed;
  useEffect(() => {
    if (!playing || !active || disabled) return;
    const id = window.setInterval(() => {
      const { position: p, onChange: change } = latest.current;
      if (p >= max) setPlaying(false);
      else change(p + 1);
    }, interval);
    return () => window.clearInterval(id);
  }, [playing, active, disabled, max, interval]);
  useEffect(() => {
    if (position >= max) setPlaying(false);
  }, [position, max]);
  useEffect(() => {
    if (!active) setPlaying(false);
  }, [active]);
  const act = useCallback(
    (action: PlaybackAction) => {
      if (disabled) return;
      if (action === "toggle") {
        if (max === 0) return;
        if (!playing && position >= max) onChange(0);
        setPaused(playing);
        setPlaying((v) => !v);
        return;
      }
      setPlaying(false);
      setPaused(false);
      onChange(applyAction(position, max, action));
    },
    [disabled, playing, position, max, onChange],
  );
  usePlaybackKeys(act, keyboard && !disabled);
  return { playing, paused, act, stop: () => (setPlaying(false), setPaused(false)) };
}

/** The global execution toolbar group: start/back/run-pause/step/end, speed, position and status. */
export function ExecControls({
  player,
  position,
  max,
  unit,
  onReset,
  status,
  disabled,
  runPrimary = true,
}: {
  player: ReturnType<typeof usePlayer>;
  position: number;
  max: number;
  unit: string;
  onReset?: () => void;
  status?: { label: string; tone?: "idle" | "running" | "error" };
  disabled?: boolean;
  /** False when another toolbar button is the screen's primary action. */
  runPrimary?: boolean;
}) {
  const settings = useSettings();
  const { act, playing } = player;
  const off = disabled || max === 0;
  return (
    <>
      <div role="group" aria-label={`${unit} execution controls`} style={{ display: "flex", gap: 4 }}>
        <button
          className="tb-btn icon"
          title="Go to start (Home)"
          aria-label="Go to start"
          disabled={off || position === 0}
          onClick={() => act("start")}
        >
          <ChevronFirst size={15} />
        </button>
        <button
          className="tb-btn icon"
          title={`Step back (←)`}
          aria-label={`Previous ${unit}`}
          disabled={off || position === 0}
          onClick={() => act("back")}
        >
          <StepBack size={15} />
        </button>
        <button
          className={"tb-btn" + (runPrimary ? " primary" : "")}
          title="Run / pause (Space)"
          disabled={off}
          onClick={() => act("toggle")}
        >
          {playing ? <Pause size={14} /> : <Play size={14} />}
          {playing ? "Pause" : player.paused && position < max ? "Resume" : "Run"}
        </button>
        <button
          className="tb-btn icon"
          title={`Step forward (→)`}
          aria-label={`Next ${unit}`}
          disabled={off || position >= max}
          onClick={() => act("next")}
        >
          <StepForward size={15} />
        </button>
        <button
          className="tb-btn icon"
          title="Go to end (End)"
          aria-label="Go to end"
          disabled={off || position >= max}
          onClick={() => act("end")}
        >
          <ChevronLast size={15} />
        </button>
        {onReset && (
          <button
            className="tb-btn"
            title="Reset"
            onClick={() => {
              player.stop();
              onReset();
            }}
          >
            <RotateCcw size={13} /> Reset
          </button>
        )}
      </div>
      <select
        className="tb-select"
        aria-label="Playback speed"
        value={settings.speed}
        onChange={(e) => settingsStore.set({ speed: Number(e.target.value) as 0.5 | 1 | 2 })}
      >
        <option value={0.5}>0.5×</option>
        <option value={1}>1×</option>
        <option value={2}>2×</option>
      </select>
      <span className="tb-readout" aria-live="polite" aria-atomic="true">
        {unit} <b>{position}</b> / {max}
      </span>
      {status && (
        <span className={"tb-status " + (status.tone ?? "idle")}>
          <i /> {status.label}
        </span>
      )}
    </>
  );
}
