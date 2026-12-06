/** Tiny persisted global stores shared across workspaces (no external state library). */
import { useSyncExternalStore } from "react";
import type { TraceFrame } from "./unified-engine";
import type { PageId } from "./ui-logic";

function createStore<T>(initial: T, storageKey?: string, storageType: "local" | "session" = "local") {
  let state = initial;
  const storage = () => storageType === "session" ? sessionStorage : localStorage;
  if (storageKey) {
    try {
      const raw = storage().getItem(storageKey);
      if (raw) state = { ...initial, ...JSON.parse(raw) };
    } catch {
      // Corrupt or unavailable storage: fall back to defaults.
    }
  }
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(update: Partial<T> | ((s: T) => Partial<T>)) {
      state = { ...state, ...(typeof update === "function" ? update(state) : update) };
      let persisted = true;
      if (storageKey) {
        try {
          storage().setItem(storageKey, JSON.stringify(state));
        } catch {
          persisted = false;
          try { storage().removeItem(storageKey); } catch {}
        }
      }
      listeners.forEach((l) => l());
      return persisted;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
function useStore<T>(store: ReturnType<typeof createStore<T>>) {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

export type Settings = {
  density: "comfortable" | "compact";
  speed: 0.5 | 1 | 2;
  reducedMotion: boolean;
  sidebarCollapsed: boolean;
  collapsedGroups: string[];
};
export const settingsStore = createStore<Settings>(
  { density: "comfortable", speed: 1, reducedMotion: false, sidebarCollapsed: false, collapsedGroups: [] },
  "oslab.settings",
);
export const useSettings = () => useStore(settingsStore);

export const recentStore = createStore<{ pages: PageId[] }>({ pages: [] }, "oslab.recent");
export const useRecent = () => useStore(recentStore).pages;
export function pushRecent(page: PageId) {
  recentStore.set((s) => ({ pages: [page, ...s.pages.filter((p) => p !== page)].slice(0, 6) }));
}

export type LessonProgress = { answers: Record<string, number>; done: string[]; completed: boolean };
export const progressStore = createStore<{ lessons: Record<string, LessonProgress>; last?: string }>(
  { lessons: {} },
  "oslab.progress",
);
export const useProgress = () => useStore(progressStore);
export function updateLesson(id: string, update: (p: LessonProgress) => Partial<LessonProgress>) {
  progressStore.set((s) => {
    const current = s.lessons[id] ?? { answers: {}, done: [], completed: false };
    return { last: id, lessons: { ...s.lessons, [id]: { ...current, ...update(current) } } };
  });
}

export type AssemblyLine = {
  address: string;
  instruction: string;
  bytes?: string | null;
  line?: number | null;
};
export type MicroEntry = {
  step: number;
  instruction: string;
  unit: string;
  latency: number;
  fetch: number;
  decode: number;
  rename: number;
  issue: number;
  complete: number;
  retire: number;
  robSlot: number;
};
export type CompiledTrace = {
  trace: (TraceFrame & { memory?: { base: string; bytes: string } | null })[];
  assembly: AssemblyLine[];
  source: string;
  optimization: string;
  standard?: string;
  diagnostics?: string;
  truncated?: boolean;
  microarchitecture?: { model: string; entries: MicroEntry[] };
  backend?: string;
  compiledAt: number;
};
export const workbenchStore = createStore<{ source: string | null; optimization: string; standard: string; step: number }>(
  { source: null, optimization: "0", standard: "20", step: 0 }, "oslab.workbench", "session",
);
/** The most recent compilation is shared across workspaces and retained for this browser tab. */
export const traceStore = createStore<{ compiled: CompiledTrace | null }>({ compiled: null }, "oslab.trace", "session");
export const useCompiledTrace = () => useStore(traceStore).compiled;
