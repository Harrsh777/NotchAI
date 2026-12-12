import { test } from "node:test";
import assert from "node:assert/strict";
import { moveOnto, moveToPage, nudge, pageIndex, pagesOf, toLayout, visibleKeys } from "../src/shared/tileorder";
import { TILE_CATALOG } from "../src/shared/tiles";

const unit = () => 1;
const keys = (n: number) => Array.from({ length: n }, (_, i) => `t${i}`);

test("pages hold 14 cells and wide or big tiles use more", () => {
  assert.deepEqual(pagesOf(keys(30), unit).map((p) => p.length), [14, 14, 2]);
  const cells = (k: string) => (k === "big" ? 4 : 1);
  const pages = pagesOf([...keys(12), "big", "x"], cells);
  assert.deepEqual(pages.map((p) => p.length), [12, 2]); // 12 + 4 > 14, so "big" starts page 2
});

test("the real catalogue fills the notch's default pages", () => {
  const pages = pagesOf(TILE_CATALOG.map((t) => t.key));
  assert.equal(pages.length, 4);
  assert.deepEqual(pages[0], ["teleprompter", "weather", "pet", "textgrab", "reminders", "timer", "color"]);
});

test("moving a tile forward lands after the target, backward lands before it", () => {
  assert.deepEqual(moveOnto(["a", "b", "c", "d"], "a", "c"), ["b", "c", "a", "d"]);
  assert.deepEqual(moveOnto(["a", "b", "c", "d"], "d", "b"), ["a", "d", "b", "c"]);
  assert.deepEqual(moveOnto(["a", "b"], "a", "a"), ["a", "b"]);
  assert.deepEqual(moveOnto(["a", "b"], "zzz", "a"), ["a", "b"]);
});

test("nudge moves one step and stops at the ends", () => {
  assert.deepEqual(nudge(["a", "b", "c"], "b", -1), ["b", "a", "c"]);
  assert.deepEqual(nudge(["a", "b", "c"], "a", -1), ["a", "b", "c"]);
  assert.deepEqual(nudge(["a", "b", "c"], "c", 1), ["a", "b", "c"]);
});

test("a tile from page 3 can be sent to the first page", () => {
  const all = keys(30);
  const out = moveToPage(all, "t25", 0, unit);
  assert.equal(out[0], "t25");
  assert.equal(pageIndex(out, "t25", unit), 0);
  assert.equal(out.length, 30);
  assert.equal(new Set(out).size, 30);
});

test("sending a tile to page 2 puts it first on that page", () => {
  const out = moveToPage(keys(30), "t0", 1, unit);
  // t0 is removed first, so page 2 begins at t15 in the shortened list; t0 goes right before it
  assert.equal(pageIndex(out, "t0", unit), 1);
  assert.equal(pagesOf(out, unit)[1][0], "t0");
});

test("a page past the end appends the tile", () => {
  assert.deepEqual(moveToPage(["a", "b", "c"], "a", 9, unit), ["b", "c", "a"]);
});

test("visibleKeys honours the order, hides removed tiles and appends unplaced ones", () => {
  assert.deepEqual(visibleKeys(["a", "b", "c", "d"], { order: ["c", "a"], hidden: ["b"] }), ["c", "a", "d"]);
  assert.deepEqual(visibleKeys(["a", "b"], undefined), ["a", "b"]);
  assert.deepEqual(visibleKeys(["a", "b"], { order: ["gone", "b"], hidden: [] }), ["b", "a"]);
});

test("toLayout keeps removed tiles at the end and never lists a tile twice", () => {
  assert.deepEqual(toLayout(["a", "c"], ["b", "a", "b"]), { order: ["a", "c", "b"], hidden: ["b"] });
});
