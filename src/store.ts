/** Tiny persisted global stores shared across workspaces (no external state library). */
import { useSyncExternalStore } from "react";
import type { TraceFrame } from "./unified-engine";
import type { PageId } from "./ui-logic";

function createStore<T>(initial: T, storageKey?: string) {
  let state = initial;
  if (storageKey) {
    try {
      const raw = localStorage.getItem(storageKey);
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
      if (storageKey) {
        try {
          localStorage.setItem(storageKey, JSON.stringify(state));
        } catch {
          // Storage full or disabled; state still lives in memory.
        }
      }
      listeners.forEach((l) => l());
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
export type CompiledTrace = {
  trace: (TraceFrame & { memory?: { base: string; bytes: string } | null })[];
  assembly: AssemblyLine[];
  source: string;
  optimization: string;
  backend?: string;
  compiledAt: number;
};
/** The most recent real compilation, shared by the workbench, Unified Execution and Insights (not persisted). */
export const traceStore = createStore<{ compiled: CompiledTrace | null }>({ compiled: null });
export const useCompiledTrace = () => useStore(traceStore).compiled;
