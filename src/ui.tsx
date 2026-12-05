import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  ChevronFirst,
  ChevronLast,
  Info,
  Keyboard,
  Pause,
  Play,
  RotateCcw,
  StepBack,
  StepForward,
} from "lucide-react";
import { applyAction, keyToAction, type PlaybackAction } from "./ui-logic";
import { useSettings } from "./store";
import "./ui.css";

/** False for labs that stay mounted (to keep their state) but are not on screen. */
export const LabActiveContext = createContext(true);
export const useLabActive = () => useContext(LabActiveContext);

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

/** Global playback shortcuts, ignored while typing, inside dialogs, or when the lab is hidden. */
export function usePlaybackKeys(onAction: (action: PlaybackAction) => void, enabled = true) {
  const active = useLabActive();
  const handler = useRef(onAction);
  handler.current = onAction;
  useEffect(() => {
    if (!enabled || !active) return;
    const listener = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target)) return;
      if ([...document.querySelectorAll('[aria-modal="true"]')].some((m) => !m.closest("[hidden]"))) return;
      const action = keyToAction(e);
      if (!action) return;
      if (action === "toggle" && e.target instanceof HTMLButtonElement) return;
      e.preventDefault();
      handler.current(action);
    };
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [enabled, active]);
}

type PlaybackProps = {
  position: number;
  max: number;
  onChange: (position: number) => void;
  unit: string;
  onReset?: () => void;
  resetLabel?: string;
  keyboard?: boolean;
  canPlay?: boolean;
  speedMs?: number;
  sticky?: boolean;
  disabled?: boolean;
  children?: React.ReactNode;
};

/** Shared transport bar: start/back/play/next/end, timeline scrubber, live status and keyboard shortcuts. */
export function Playback({
  position,
  max,
  onChange,
  unit,
  onReset,
  resetLabel = "Reset",
  keyboard = true,
  canPlay = true,
  speedMs = 450,
  sticky = false,
  disabled = false,
  children,
}: PlaybackProps) {
  const [playing, setPlaying] = useState(false);
  const active = useLabActive();
  const { speed } = useSettings();
  const interval = speedMs / speed;
  const latest = useRef({ position, onChange });
  latest.current = { position, onChange };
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
  const act = useCallback(
    (action: PlaybackAction) => {
      if (disabled) return;
      if (action === "toggle") {
        if (!canPlay || max === 0) return;
        if (!playing && position >= max) onChange(0);
        setPlaying((v) => !v);
        return;
      }
      setPlaying(false);
      onChange(applyAction(position, max, action));
    },
    [disabled, canPlay, playing, position, max, onChange],
  );
  usePlaybackKeys(act, keyboard);
  const atStart = position <= 0,
    atEnd = position >= max;
  const lower = unit.toLowerCase();
  return (
    <div
      className={"playback" + (sticky ? " playback-sticky" : "")}
      role="group"
      aria-label={`${unit} controls`}
    >
      <div className="playback-row">
        <div className="playback-buttons">
          <button
            className="icon-only"
            aria-label="Go to start"
            title="Go to start (Home)"
            disabled={disabled || atStart}
            onClick={() => act("start")}
          >
            <ChevronFirst size={16} />
          </button>
          <button
            className="icon-only"
            aria-label={`Previous ${lower}`}
            title={`Previous ${lower} (←)`}
            disabled={disabled || atStart}
            onClick={() => act("back")}
          >
            <StepBack size={16} />
          </button>
          {canPlay && (
            <button
              aria-label={playing ? "Pause" : "Play"}
              title="Play / pause (Space)"
              disabled={disabled || max === 0}
              onClick={() => act("toggle")}
            >
              {playing ? <Pause size={16} /> : <Play size={16} />} {playing ? "Pause" : "Play"}
            </button>
          )}
          <button
            className="primary"
            title={`Next ${lower} (→)`}
            disabled={disabled || atEnd}
            onClick={() => act("next")}
          >
            <StepForward size={16} /> Next {lower}
          </button>
          <button
            className="icon-only"
            aria-label="Go to end"
            title="Go to end (End)"
            disabled={disabled || atEnd}
            onClick={() => act("end")}
          >
            <ChevronLast size={16} />
          </button>
          {onReset && (
            <button
              onClick={() => {
                setPlaying(false);
                onReset();
              }}
            >
              <RotateCcw size={15} /> {resetLabel}
            </button>
          )}
          {children}
        </div>
        <span className="playback-status" aria-live="polite" aria-atomic="true">
          {unit} <b>{position}</b> / {max}
        </span>
      </div>
      <input
        type="range"
        aria-label={`${unit} position`}
        min={0}
        max={max}
        value={Math.min(position, max)}
        disabled={disabled || max === 0}
        onChange={(e) => {
          setPlaying(false);
          onChange(Number(e.target.value));
        }}
      />
      {keyboard && (
        <div className="playback-hint">
          <Keyboard size={13} /> <kbd>←</kbd> <kbd>→</kbd> step · <kbd>Space</kbd> play · <kbd>Home</kbd>{" "}
          <kbd>End</kbd> jump
        </div>
      )}
    </div>
  );
}

export type StatusTone = "live" | "model" | "online" | "offline" | "checking";
export function LabHeader({
  eyebrow,
  title,
  description,
  status,
}: {
  eyebrow: React.ReactNode;
  title: React.ReactNode;
  description: React.ReactNode;
  status?: { label: string; tone: StatusTone; title?: string };
}) {
  return (
    <div className="lab-head">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {status && (
        <span className={`status status-${status.tone}`} title={status.title} role="status">
          <span className="dot" /> {status.label}
        </span>
      )}
    </div>
  );
}

export function Panel({
  title,
  icon,
  meta,
  className = "",
  children,
}: {
  title: React.ReactNode;
  icon?: React.ReactNode;
  meta?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={"panel " + className}>
      <div className="panel-title">
        <span>
          {icon}
          {title}
        </span>
        {meta !== undefined && <span className="mono dim">{meta}</span>}
      </div>
      {children}
    </section>
  );
}

export function Field({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="field">
      <span className="field-name">{label}</span>
      {children}
    </label>
  );
}

export function StatGrid({ items }: { items: [React.ReactNode, React.ReactNode][] }) {
  return (
    <div className="stat-grid">
      {items.map(([label, value], i) => (
        <div className="stat" key={i}>
          <span>{label}</span>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}

/** Collapsible model-fidelity notes, so disclaimers stay available without dominating the page. */
export function ModelNotes({
  title = "About this model",
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <details className="model-notes">
      <summary>
        <Info size={14} /> {title}
      </summary>
      <div className="model-notes-body">{children}</div>
    </details>
  );
}

export function EmptyState({ icon, children }: { icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="empty-state">
      {icon}
      <p>{children}</p>
    </div>
  );
}

export type BackendStatus = "checking" | "online" | "offline";
export type BackendInfo = { ok: boolean; compiler: boolean; standalone: boolean; tracer: string };
/** Polls a health endpoint while the owning lab is visible. */
export function useBackendStatus(healthUrl: string, intervalMs = 15000) {
  const active = useLabActive();
  const [status, setStatus] = useState<BackendStatus>("checking");
  const [info, setInfo] = useState<BackendInfo | null>(null);
  const check = useCallback(async () => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 2500);
    try {
      const response = await fetch(healthUrl, { signal: controller.signal });
      setInfo(response.ok ? await response.json() : null);
      setStatus("online");
    } catch {
      setInfo(null);
      try {
        // Older backends have no CORS-enabled health route; an opaque reply still proves reachability.
        await fetch(healthUrl, { mode: "no-cors", signal: controller.signal });
        setStatus("online");
      } catch {
        setStatus("offline");
      }
    } finally {
      window.clearTimeout(timeout);
    }
  }, [healthUrl]);
  useEffect(() => {
    if (!active) return;
    void check();
    const id = window.setInterval(check, intervalMs);
    return () => window.clearInterval(id);
  }, [active, check, intervalMs]);
  return { status, info, recheck: check };
}

export const BACKEND_URL: string =
  (import.meta as ImportMeta & { env?: Record<string, string> }).env?.VITE_OSLAB_BACKEND ??
  "http://127.0.0.1:8765";
/** One shared poller (owned by the shell) so every screen agrees on backend availability. */
export const BackendContext = createContext<ReturnType<typeof useBackendStatus>>({
  status: "checking",
  info: null,
  recheck: async () => {},
});
export const useBackend = () => useContext(BackendContext);
