import { sanitizeTiles, type TileLayout } from "../../../shared/tiles";
import { cellsOf, getCustomTools, useCustomToolList, type ToolDef } from "./kit";
import { drop, luma, mirror, notes, teleprompter, timer } from "./tools/core";
import { tool as weather } from "./tools/weather";
import { tool as pet } from "./tools/pet";
import { tool as reminders } from "./tools/reminders";
import { tool as color } from "./tools/color";
import { tool as textgrab } from "./tools/textgrab";
import { tool as media } from "./tools/media";
import { tool as clipboard } from "./tools/clipboard";
import { tool as coffee } from "./tools/coffee";
import { tool as shot } from "./tools/shot";
import { tool as phone } from "./tools/phone";
import { tool as calc } from "./tools/calc";
import { tool as voice } from "./tools/voice";
import { tool as qr } from "./tools/qr";
import { tool as search } from "./tools/search";
import { tool as clock } from "./tools/clock";
import { tool as space } from "./tools/space";
import { tool as todo } from "./tools/todo";
import { tool as wallpaper } from "./tools/wallpaper";
import { tool as sysmon } from "./tools/sysmon";
import { tool as record } from "./tools/record";
import { tool as build } from "./tools/build";
import { tool as meeting } from "./tools/meeting";
import { tool as attention } from "./tools/attention";
import { tool as vault } from "./tools/vault";
import { tool as keysound } from "./tools/keysound";
import { tool as links } from "./tools/links";
import { tool as convert } from "./tools/convert";
import { tool as screentime } from "./tools/screentime";

/**
 * Every tile, in home-grid order. The grid fills pages of 14 cells in this order (wide = 2 cells, big = 4),
 * so reordering this list reorders the home screen.
 */
export const TOOLS: ToolDef[] = [
  // page 1
  teleprompter, weather, pet, textgrab, reminders, timer, color,
  // page 2
  media, clipboard, coffee, notes, shot, phone, calc, voice, qr, search,
  // page 3
  clock, space, todo, wallpaper, sysmon, record, build, meeting, attention, vault, keysound, links, convert, screentime, mirror, luma, drop,
];

export const CELLS_PER_PAGE = 14;
const byKey = new Map(TOOLS.map((t) => [t.key, t]));

export function getTool(key: string | null | undefined): ToolDef | undefined {
  if (!key) return undefined;
  return byKey.get(key) ?? getCustomTools().find((t) => t.key === key);
}

/** Built-in tiles plus the ones the user built. */
export function useAllTools(): ToolDef[] {
  const custom = useCustomToolList();
  return custom.length ? [...TOOLS, ...custom] : TOOLS;
}

/** The tiles shown on the home screen: the user's order, minus the ones they removed. */
export function arrangeTiles(tools: ToolDef[], layout: Partial<TileLayout> | undefined): ToolDef[] {
  const { order, hidden } = sanitizeTiles(layout);
  const rank = new Map(order.map((k, i) => [k, i]));
  const hide = new Set(hidden);
  const shown = tools.filter((t) => !hide.has(t.key));
  const listed = shown.filter((t) => rank.has(t.key)).sort((a, b) => rank.get(a.key)! - rank.get(b.key)!);
  return [...listed, ...shown.filter((t) => !rank.has(t.key))];
}

/** Packs tiles into pages of 14 cells; a tile that doesn't fit starts the next page. The last page is padded with "add a tile" slots. */
export function paginate(tools: ToolDef[]): (ToolDef | "ghost")[][] {
  const pages: (ToolDef | "ghost")[][] = [[]];
  let used = 0;
  for (const t of tools) {
    const c = cellsOf(t);
    if (used + c > CELLS_PER_PAGE) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1].push(t);
    used += c;
  }
  const last = pages[pages.length - 1];
  for (; used < CELLS_PER_PAGE; used++) last.push("ghost");
  return pages;
}
