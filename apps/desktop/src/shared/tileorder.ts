import { sanitizeTiles, type TileLayout } from "./tiles";

/**
 * Ordering of the home-screen tiles, shared by the notch (drag to rearrange) and Studio → Settings → Notch.
 * Pure functions on lists of tile keys, so they can be tested.
 */

export const CELLS_PER_PAGE = 14;

/** Cells a tile takes on the grid: wide = 2, big = 4, everything else 1. Mirrors the `span` of each tile in the notch registry. */
export const TILE_CELLS: Record<string, number> = {
  teleprompter: 2,
  weather: 2,
  pet: 4,
  reminders: 2,
  timer: 2,
  media: 2,
  clipboard: 4,
  clock: 4,
  space: 2,
  todo: 2,
  links: 2,
  convert: 2,
  screentime: 2,
  sysmon: 2,
  drop: 2,
};
export const cellsFor = (key: string) => TILE_CELLS[key] ?? 1;

/** The visible tiles in display order: the user's order first, then any tile they never placed, minus removed ones. */
export function visibleKeys(all: readonly string[], layout: Partial<TileLayout> | undefined): string[] {
  const { order, hidden } = sanitizeTiles(layout);
  const hide = new Set(hidden);
  const known = new Set(all);
  const placed = order.filter((k) => known.has(k) && !hide.has(k));
  const seen = new Set(placed);
  return [...placed, ...all.filter((k) => !hide.has(k) && !seen.has(k))];
}

/** Packs keys into pages the same way the notch does: a tile that does not fit starts the next page. */
export function pagesOf(keys: readonly string[], cells: (k: string) => number = cellsFor): string[][] {
  const pages: string[][] = [[]];
  let used = 0;
  for (const k of keys) {
    const c = cells(k);
    if (used + c > CELLS_PER_PAGE && pages[pages.length - 1].length) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1].push(k);
    used += c;
  }
  return pages;
}

/** Moves `key` so it sits where `target` is. Dragging forward lands after the target, dragging back lands before it. */
export function moveOnto(keys: readonly string[], key: string, target: string): string[] {
  const from = keys.indexOf(key);
  const to = keys.indexOf(target);
  if (from < 0 || to < 0 || from === to) return [...keys];
  const out = keys.filter((k) => k !== key);
  const at = out.indexOf(target);
  out.splice(from < to ? at + 1 : at, 0, key);
  return out;
}

/** Moves `key` one step up or down the list. */
export function nudge(keys: readonly string[], key: string, dir: -1 | 1): string[] {
  const i = keys.indexOf(key);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= keys.length) return [...keys];
  const out = [...keys];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/** Puts `key` first on page `page` (0-based). A page past the end means "a new last page". */
export function moveToPage(keys: readonly string[], key: string, page: number, cells: (k: string) => number = cellsFor): string[] {
  const rest = keys.filter((k) => k !== key);
  const pages = pagesOf(rest, cells);
  if (page < 0) page = 0;
  if (page >= pages.length) return [...rest, key];
  const first = pages.slice(0, page).reduce((n, p) => n + p.length, 0);
  const out = [...rest];
  out.splice(first, 0, key);
  return out;
}

/** The page (0-based) a key lands on. */
export function pageIndex(keys: readonly string[], key: string, cells: (k: string) => number = cellsFor): number {
  return Math.max(0, pagesOf(keys, cells).findIndex((p) => p.includes(key)));
}

/** The layout to save: visible tiles in order, removed tiles kept at the end so they can be brought back. */
export function toLayout(visible: readonly string[], hidden: readonly string[]): TileLayout {
  const h = [...new Set(hidden)].filter((k) => !visible.includes(k));
  return { order: [...visible, ...h], hidden: h };
}
