import test from "node:test";
import assert from "node:assert/strict";
import { addTime, appName, cleanTab, dayKey, dayTotal, elapsedSeconds, fmtDuration, fmtLimit, isAway, isBrowser, lastDays, prune, removeApp, sanitizeConfig, sanitizeData, serialize, stripTitles, summarize } from "../src/shared/screentime";
import { parseSample } from "../src/main/tools/screentime-parse";

const b = (s: string) => Buffer.from(s).toString("base64");
const T = new Date(2026, 5, 15, 12, 0, 0).getTime();

test("tab titles are cleaned of the browser name and unread counts", () => {
  assert.equal(cleanTab("YouTube - Google Chrome"), "YouTube");
  assert.equal(cleanTab("(3) Inbox - me@x.com - Gmail - Google Chrome"), "Inbox - me@x.com - Gmail");
  assert.equal(cleanTab("Docs - Google Chrome - Work"), "Docs");
  assert.equal(cleanTab("News - Mozilla Firefox"), "News");
  assert.equal(cleanTab(""), "New tab");
  assert.equal(cleanTab("x".repeat(300)).length, 100);
});

test("app names", () => {
  assert.equal(appName("chrome", "Google Chrome", "t"), "Google Chrome");
  assert.equal(appName("foo-bar", "", "t"), "Foo Bar");
  assert.equal(appName("ApplicationFrameHost", "Application Frame Host", "Calculator"), "Calculator");
  assert.ok(isBrowser("msedge") && !isBrowser("code"));
  assert.ok(isAway("LockApp"));
});

test("gaps from sleep are not counted", () => {
  assert.equal(elapsedSeconds(0, 2000), 2);
  assert.equal(elapsedSeconds(0, 60_000), 0);
  assert.equal(elapsedSeconds(5000, 4000), 0);
});

test("time adds up per app and tab, with a cap on distinct tabs", () => {
  const d = { v: 1 as const, days: {} };
  addTime(d, "Code", null, 10, T);
  addTime(d, "Code", null, 5, T);
  addTime(d, "Chrome", "A", 3, T);
  addTime(d, "Chrome", "A", 2, T);
  for (let i = 0; i < 80; i++) addTime(d, "Chrome", `tab${i}`, 1, T);
  const day = d.days[dayKey(T)];
  assert.equal(day.Code.s, 15);
  assert.equal(day.Chrome.t!.A, 5);
  assert.ok(Object.keys(day.Chrome.t!).length <= 61);
  assert.ok(day.Chrome.t!["Other tabs"] > 0);
  addTime(d, "Code", null, 0, T);
  addTime(d, "Code", null, -4, T);
  assert.equal(day.Code.s, 15);
});

test("summaries merge days and sort", () => {
  const d = { v: 1 as const, days: {} };
  addTime(d, "A", "x", 100, T);
  addTime(d, "B", null, 300, T);
  addTime(d, "A", "x", 50, T - 86_400_000);
  const s = summarize(d.days, lastDays(2, T));
  assert.equal(s.rows[0].app, "B");
  assert.equal(s.rows[1].s, 150);
  assert.deepEqual(s.rows[1].tabs, [{ t: "x", s: 150 }]);
  assert.equal(s.total, 450);
});

test("prune, remove, strip", () => {
  const d = { v: 1 as const, days: {} };
  addTime(d, "A", "t", 10, T);
  addTime(d, "A", "t", 10, T - 200 * 86_400_000);
  prune(d, T);
  assert.equal(Object.keys(d.days).length, 1);
  stripTitles(d);
  assert.equal(d.days[dayKey(T)].A.t, undefined);
  removeApp(d, "A");
  assert.equal(Object.keys(d.days).length, 0);
});

test("stored data and config are sanitized", () => {
  assert.deepEqual(sanitizeData("junk"), { v: 1, days: {} });
  const bad = sanitizeData({ days: { "2026-01-01": { A: { s: 5, t: { x: 2, y: "no" } }, B: { s: -1 }, C: "no" }, nope: {} } });
  assert.deepEqual(bad.days, { "2026-01-01": { A: { s: 5, t: { x: 2 } } } });
  assert.deepEqual(sanitizeConfig({ on: "yes", idleMin: 7, ignored: ["a", "a", 3] }), { on: false, titles: true, idleMin: 5, ignored: ["a"], limitMin: 0, alertNotch: true, alertNotify: true });
  assert.equal(serialize({ v: 1, days: { "2026-01-01": { A: { s: 1.23456 } } } }), '{"v":1,"days":{"2026-01-01":{"A":{"s":1.2}}}}');
});

test("limits are clamped and formatted", () => {
  assert.equal(sanitizeConfig({ limitMin: 5 }).limitMin, 15);
  assert.equal(sanitizeConfig({ limitMin: 99999 }).limitMin, 960);
  assert.equal(sanitizeConfig({ limitMin: -3 }).limitMin, 0);
  assert.equal(sanitizeConfig({ limitMin: "x" }).limitMin, 0);
  assert.equal(sanitizeConfig({ alertNotch: false }).alertNotch, false);
  assert.equal(fmtLimit(60), "1h");
  assert.equal(fmtLimit(45), "45m");
  assert.equal(fmtLimit(90), "1h 30m");
});

test("day totals", () => {
  const d = { v: 1 as const, days: {} };
  addTime(d, "A", null, 30, T);
  addTime(d, "B", "t", 70, T);
  assert.equal(dayTotal(d.days, dayKey(T)), 100);
  assert.equal(dayTotal(d.days, "2000-01-01"), 0);
});

test("helper line with a file path", () => {
  const s = parseSample(`7|${b("code")}|${b("Visual Studio Code")}|${b("x")}|${b("C:\\Apps\\Code.exe")}`);
  assert.equal(s?.path, "C:\\Apps\\Code.exe");
});

test("durations", () => {
  assert.equal(fmtDuration(0), "0m");
  assert.equal(fmtDuration(30), "<1m");
  assert.equal(fmtDuration(600), "10m");
  assert.equal(fmtDuration(3600), "1h");
  assert.equal(fmtDuration(3900), "1h 5m");
});

test("helper lines parse, including non-English titles", () => {
  const s = parseSample(`42|${b("chrome")}|${b("Google Chrome")}|${b("日本語 - Google Chrome")}`);
  assert.deepEqual(s, { pid: 42, proc: "chrome", desc: "Google Chrome", title: "日本語 - Google Chrome", path: "" });
  assert.equal(parseSample("garbage"), null);
  assert.equal(parseSample(`x|${b("a")}|${b("")}|${b("")}`), null);
});
