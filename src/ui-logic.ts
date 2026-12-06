/** Framework-free UI logic shared by the app shell and lab components (unit-tested in tests/ui-logic.test.mjs). */

export const PAGE_IDS = [
  "home",
  "experiments",
  "ostep",
  "codecpu",
  "unified",
  "insights",
  "ooo",
  "branch",
  "cpu",
  "coherence",
  "multicore",
  "vm",
  "race",
  "scheduling",
  "board",
  "explorer",
  "cpu-reference",
  "learn",
  "exercises",
  "concepts",
  "reference",
] as const;
export type PageId = (typeof PAGE_IDS)[number];
export const DEFAULT_PAGE: PageId = "home";
/** Older URLs keep working after pages were renamed or split. */
const ALIASES: Record<string, PageId> = { memory: "vm", systems: "coherence" };

export function parseRoute(hash: string): PageId {
  const id = hash.replace(/^#\/?/, "").split(/[/?]/)[0];
  if (Object.prototype.hasOwnProperty.call(ALIASES, id)) return ALIASES[id];
  return (PAGE_IDS as readonly string[]).includes(id) ? (id as PageId) : DEFAULT_PAGE;
}
/** Second path segment, e.g. the lesson id in `#/learn/scheduling`. */
export function routeParam(hash: string): string | null {
  const part = hash.replace(/^#\/?/, "").split("?")[0].split("/")[1];
  return part ? decodeURIComponent(part) : null;
}
export const routeHash = (page: PageId, param?: string) =>
  `#/${page}${param ? "/" + encodeURIComponent(param) : ""}`;

/** Case-insensitive subsequence-aware search score; 0 means no match. */
export function searchScore(query: string, ...fields: string[]): number {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  let best = 0;
  fields.forEach((field, rank) => {
    const text = field.toLowerCase();
    const weight = 1 / (rank + 1);
    if (text === q) best = Math.max(best, 100 * weight);
    else if (text.startsWith(q)) best = Math.max(best, 60 * weight);
    else if (text.split(/[^a-z0-9+]+/).some((w) => w.startsWith(q))) best = Math.max(best, 40 * weight);
    else if (text.includes(q)) best = Math.max(best, 20 * weight);
  });
  return best;
}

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
