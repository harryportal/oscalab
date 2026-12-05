/** Framework-free UI logic shared by the app shell and lab components (unit-tested in tests/ui-logic.test.mjs). */

export const PAGE_IDS = [
  "board",
  "codecpu",
  "cpu",
  "scheduling",
  "race",
  "memory",
  "multicore",
  "ooo",
  "systems",
] as const;
export type PageId = (typeof PAGE_IDS)[number];
export const DEFAULT_PAGE: PageId = "board";

export function parseRoute(hash: string): PageId {
  const id = hash.replace(/^#\/?/, "").split(/[/?]/)[0];
  return (PAGE_IDS as readonly string[]).includes(id) ? (id as PageId) : DEFAULT_PAGE;
}
export const routeHash = (page: PageId) => `#/${page}`;

export type PlaybackAction = "next" | "back" | "start" | "end" | "toggle";

/** Maps a keyboard event to a playback action; modifier combos are left to the browser. */
export function keyToAction(e: {
  key: string;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}): PlaybackAction | null {
  if (e.altKey || e.ctrlKey || e.metaKey) return null;
  switch (e.key) {
    case "ArrowRight":
      return "next";
    case "ArrowLeft":
      return "back";
    case "Home":
      return "start";
    case "End":
      return "end";
    case " ":
      return "toggle";
    default:
      return null;
  }
}

export function applyAction(
  position: number,
  max: number,
  action: Exclude<PlaybackAction, "toggle">,
): number {
  const target =
    action === "next" ? position + 1 : action === "back" ? position - 1 : action === "start" ? 0 : max;
  return Math.max(0, Math.min(max, target));
}

/** Registers whose value differs from the previous captured frame. */
export function changedKeys(
  current: Record<string, string> | undefined,
  previous: Record<string, string> | undefined,
): Set<string> {
  const out = new Set<string>();
  if (!current || !previous) return out;
  for (const [key, value] of Object.entries(current)) if (previous[key] !== value) out.add(key);
  return out;
}
