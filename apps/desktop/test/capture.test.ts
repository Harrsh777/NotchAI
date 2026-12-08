import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { matchPos } from "../src/shared/fuzzy";
import { cropRect } from "../src/main/tools/capture/crop";
import { IndexBuilder, queryIndex, serializeRoot, deserializeRoot, resolvePrefix, fullPathOf } from "../src/main/tools/capture/search-core";
import { crawlRoot } from "../src/main/tools/capture/crawl";

test("matchPos: contiguous beats fuzzy, prefix gets a bonus, misses are null", () => {
  const a = matchPos("rep", "report.pdf")!;
  const b = matchPos("rep", "my report.pdf")!;
  assert.deepEqual(a.pos, [0, 1, 2]);
  assert.ok(a.score > b.score);
  const f = matchPos("rpt", "report.pdf")!;
  assert.ok(f && f.score < b.score);
  assert.deepEqual(f.pos, [0, 2, 5]);
  assert.equal(matchPos("xyz", "report.pdf"), null);
  assert.equal(matchPos("tr", "rt"), null);
});

test("cropRect scales CSS px to device px and clamps", () => {
  assert.deepEqual(cropRect({ x: 10, y: 20, w: 100, h: 50 }, { w: 1000, h: 500 }, { w: 2000, h: 1000 }), { x: 20, y: 40, w: 200, h: 100 });
  // drag past the edges
  assert.deepEqual(cropRect({ x: 900, y: 450, w: 500, h: 500 }, { w: 1000, h: 500 }, { w: 1000, h: 500 }), { x: 900, y: 450, w: 100, h: 50 });
  // negative size (dragged up-left) is normalised
  assert.deepEqual(cropRect({ x: 100, y: 100, w: -50, h: -20 }, { w: 1000, h: 500 }, { w: 1000, h: 500 }), { x: 50, y: 80, w: 50, h: 20 });
  assert.equal(cropRect({ x: 0, y: 0, w: 0, h: 10 }, { w: 10, h: 10 }, { w: 10, h: 10 }), null);
  assert.equal(cropRect({ x: NaN, y: 0, w: 5, h: 5 }, { w: 10, h: 10 }, { w: 10, h: 10 }), null);
  assert.equal(cropRect({ x: 0, y: 0, w: 5, h: 5 }, { w: 0, h: 10 }, { w: 10, h: 10 }), null);
});

function sample() {
  const b = new IndexBuilder();
  const docs = b.add("Documents", -1, true);
  const work = b.add("Work", docs, true);
  b.add("Report Q3.pdf", work, false);
  b.add("notes.txt", work, false);
  b.add("Holiday report.docx", docs, false);
  b.add("Zebra", -1, true);
  return b.build("r1", "/home/u", "u");
}

test("queryIndex ranks, filters by folder prefix and lists children folders-first", () => {
  const r = sample();
  const { hits, indexed } = queryIndex([r], "report");
  assert.equal(indexed, 6);
  assert.deepEqual(hits.map((h) => h.name), ["Report Q3.pdf", "Holiday report.docx"]);
  assert.equal(hits[0].full, "/home/u/Documents/Work/Report Q3.pdf");
  assert.equal(hits[0].dir, "/home/u/Documents/Work");
  const inWork = queryIndex([r], "report", { prefix: "/home/u/Documents/Work" }).hits;
  assert.deepEqual(inWork.map((h) => h.name), ["Report Q3.pdf"]);
  const kids = queryIndex([r], "", { prefix: "/home/u/Documents" }).hits;
  assert.deepEqual(kids.map((h) => h.name), ["Work", "Holiday report.docx"]);
  assert.equal(queryIndex([r], "x", { prefix: "/elsewhere" }).hits.length, 0);
  assert.equal(resolvePrefix(r, "/HOME/u/documents/work"), 1);
  assert.equal(fullPathOf(r, 2, "\\"), ["/home/u", "Documents", "Work", "Report Q3.pdf"].join("\\"));
});

test("queryIndex keeps only the best `limit` of a huge fuzzy result set", () => {
  const b = new IndexBuilder();
  for (let i = 0; i < 5000; i++) b.add(`file-${i}-a.txt`, -1, false);
  b.add("a", -1, false);
  const { hits } = queryIndex([b.build("r", "/", "x")], "a", { limit: 10 });
  assert.equal(hits.length, 10);
  assert.equal(hits[0].name, "a");
});

test("index cache round-trips (unicode, empty)", () => {
  const r = sample();
  r.names[3] = "żółć ☃.txt";
  r.lower[3] = r.names[3].toLowerCase();
  const back = deserializeRoot(serializeRoot(r), "r1", r.path, r.name)!;
  assert.deepEqual(back.names, r.names);
  assert.deepEqual([...back.parent], [...r.parent]);
  assert.deepEqual([...back.dir], [...r.dir]);
  const empty = deserializeRoot(serializeRoot(new IndexBuilder().build("e", "/e", "e")), "e", "/e", "e")!;
  assert.equal(empty.names.length, 0);
  assert.equal(deserializeRoot(Buffer.from("garbage!"), "x", "/", "x"), null);
});

test("crawlRoot lists files, skips node_modules contents and never follows links", async () => {
  const d = mkdtempSync(join(tmpdir(), "nx-crawl-"));
  try {
    mkdirSync(join(d, "a", "b"), { recursive: true });
    mkdirSync(join(d, "node_modules", "pkg"), { recursive: true });
    writeFileSync(join(d, "a", "b", "deep.txt"), "x");
    writeFileSync(join(d, "node_modules", "pkg", "hidden.js"), "x");
    let linked = true;
    try {
      symlinkSync(d, join(d, "a", "loop"), "junction");
    } catch {
      linked = false;
    }
    const r = await crawlRoot("c", d, "d");
    const names = r.names.slice().sort();
    assert.ok(names.includes("deep.txt") && names.includes("node_modules") && names.includes("pkg") === false);
    assert.ok(!names.includes("hidden.js"));
    if (linked) assert.equal(r.names.filter((n) => n === "deep.txt").length, 1);
    const cap = await crawlRoot("c", d, "d", { max: 2 });
    assert.equal(cap.names.length, 2);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
