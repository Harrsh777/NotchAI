import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ActivityClock,
  applyAiScores,
  BREAK_AFTER_MS,
  localToMs,
  oneLine,
  parseFeed,
  pickStory,
  quietReason,
  sanitizePulse,
  toStory,
  weatherEvents,
  wowScore,
  DEFAULT_PULSE,
  type FeedItem,
  type Story,
  type WxInput,
} from "../src/shared/pulse";

const NOW = Date.parse("2026-12-09T12:00:00Z");
const item = (title: string, hoursOld = 1, extra: Partial<FeedItem> = {}): FeedItem => ({ title, link: `https://x.com/${encodeURIComponent(title)}`, date: NOW - hoursOld * 3_600_000, summary: "", source: "T", ...extra });

test("parses RSS with CDATA, entities and dates", () => {
  const xml = `<rss><channel><item><title><![CDATA[Scientists &amp; engineers find a "rare" mineral]]></title><link>https://a.com/1</link><pubDate>Wed, 09 Dec 2026 10:00:00 GMT</pubDate><description><![CDATA[<p>Details &nbsp;here</p>]]></description></item></channel></rss>`;
  const [i] = parseFeed(xml, "A");
  assert.equal(i.title, 'Scientists & engineers find a "rare" mineral');
  assert.equal(i.link, "https://a.com/1");
  assert.equal(i.summary, "Details here");
  assert.equal(i.date, Date.parse("2026-12-09T10:00:00Z"));
});

test("parses Atom entries and a truncated document", () => {
  const xml = `<feed><entry><title>Atom story</title><link rel="alternate" href="https://v.com/a"/><updated>2026-12-09T09:00:00+00:00</updated></entry><entry><title>Cut o`;
  const out = parseFeed(xml, "V");
  assert.equal(out.length, 1);
  assert.equal(out[0].link, "https://v.com/a");
});

test("drops items without a web link and refuses javascript: links", () => {
  assert.equal(parseFeed(`<item><title>x</title><link>javascript:alert(1)</link></item>`, "S").length, 0);
});

test("fresh remarkable stories outrank old routine ones, clickbait is penalised", () => {
  const big = wowScore(item("Researchers unveil first-ever battery that charges in 1 minute", 1), "tech", NOW);
  const old = wowScore(item("Company posts quarterly update for partners", 80), "tech", NOW);
  const bait = wowScore(item("You won't believe what this phone can do now", 1), "tech", NOW);
  assert.ok(big > old + 25, `${big} vs ${old}`);
  assert.ok(bait < 45, String(bait));
});

test("graphic crime and violence stories do not get a peek", () => {
  const grim = wowScore(item("10-year-old girl raped, murdered in Pune; three arrested", 1), "india", NOW);
  const fine = wowScore(item("ISRO launches record 104 satellites on a single rocket", 1), "india", NOW);
  assert.ok(grim < 45 && fine > 55, `${grim} ${fine}`);
});

test("oneLine cuts at a word and strips the site suffix", () => {
  assert.equal(oneLine("Short headline - The Verge"), "Short headline");
  const long = oneLine("word ".repeat(40));
  assert.ok(long.length <= 92 && long.endsWith("…"));
});

const story = (title: string, topic: Story["topic"], wow: number, source = "S"): Story => ({ id: title, topic, title, headline: title, url: "https://x.com", source, date: NOW - 3_600_000, summary: "", wow });
const st = (over = {}) => ({ seen: new Set<string>(), taste: { topics: {}, sources: {} }, topics: ["ai", "tech"] as const, now: NOW, breakingToday: 0, ...over });

test("pickStory takes the best unseen story in the chosen topics", () => {
  const pool = [story("a", "ai", 70), story("b", "tech", 90), story("c", "cricket", 99), story("d", "ai", 60)];
  assert.equal(pickStory(pool, st())?.title, "b");
  assert.equal(pickStory(pool, st({ seen: new Set(["b"]) }))?.title, "a");
});

test("pickStory shows nothing when everything is below the floor", () => {
  assert.equal(pickStory([story("meh", "ai", 30)], st()), null);
});

test("Less like this lowers a topic and a source", () => {
  const pool = [story("a", "ai", 70, "X"), story("b", "tech", 66, "Y")];
  assert.equal(pickStory(pool, st())?.title, "a");
  assert.equal(pickStory(pool, st({ taste: { topics: { ai: 1 }, sources: {} } }))?.title, "b");
});

test("Breaking is rare: only huge fresh stories, at most twice a day", () => {
  const big = [story("huge", "tech", 95)];
  assert.equal(pickStory(big, st())?.breaking, true);
  assert.equal(pickStory(big, st({ breakingToday: 2 }))?.breaking, false);
  assert.equal(pickStory([story("ok", "tech", 70)], st())?.breaking, false);
});

test("AI scores blend with the local score and reject bad headlines", () => {
  const base = [{ ...story("one", "ai", 50), headline: "Original headline here" }, story("two", "ai", 50)];
  const out = applyAiScores(base, `Sure: [{"i":0,"w":90,"h":"A calm factual headline about it"},{"i":1,"w":10,"h":"You won't believe this shocking thing"},{"i":9,"w":99}]`);
  assert.equal(out[0].wow, 74);
  assert.equal(out[0].headline, "A calm factual headline about it");
  assert.equal(out[1].wow, 26);
  assert.equal(out[1].headline, "two");
  assert.equal(applyAiScores(base, "not json")[0].wow, 50);
});

test("toStory gives a stable id per link", () => {
  assert.equal(toStory(item("Same"), "ai", NOW).id, toStory(item("Same"), "tech", NOW).id);
});

// ---------- weather ----------

const IST = 19_800;
const wx = (over: Partial<WxInput> = {}): WxInput => ({
  utcOffsetSec: IST,
  now: localToMs("2026-12-09T16:00", IST),
  hourly: { time: ["2026-12-09T16:00", "2026-12-09T17:00", "2026-12-09T18:00"], precip: [5, 70, 80], code: [1, 61, 63] },
  currentCode: 1,
  ...over,
});

test("rain soon is announced once with a rounded countdown", () => {
  const e = weatherEvents(wx(), "Lucknow");
  assert.equal(e.length, 1);
  assert.equal(e[0].kind, "rain");
  assert.match(e[0].title, /Rain in Lucknow in about 60 min/);
});

test("no rain alert while it is already raining or when the chance is low", () => {
  assert.equal(weatherEvents(wx({ currentCode: 63 }), "L").length, 0);
  assert.equal(weatherEvents(wx({ hourly: { time: ["2026-12-09T17:00"], precip: [20], code: [1] } }), "L").length, 0);
});

test("bad air and sunset events", () => {
  const e = weatherEvents(wx({ hourly: { time: [], precip: [], code: [] }, aqi: 231, sunset: "2026-12-09T16:08" }), "Lucknow");
  assert.deepEqual(e.map((x) => x.kind).sort(), ["aqi", "sunset"]);
  assert.equal(weatherEvents(wx({ hourly: { time: [], precip: [], code: [] }, aqi: 120 }), "L").length, 0);
});

// ---------- breaks and quiet ----------

test("a break is due after an hour of activity, and a real break resets it", () => {
  const c = new ActivityClock();
  let t = 0;
  let due = false;
  for (let i = 0; i < 190; i++) due = c.tick((t += 20_000), 3);
  assert.ok(c.activeMs >= BREAK_AFTER_MS - 20_000);
  for (let i = 0; i < 5 && !due; i++) due = c.tick((t += 20_000), 3);
  assert.equal(due, true);
  c.snooze(t, 5 * 60_000);
  assert.equal(c.due(t + 1000), false);
  assert.equal(c.due(t + 6 * 60_000), true);
  c.tick((t += 20_000), 10 * 60); // away for ten minutes
  assert.equal(c.activeMs, 0);
});

test("long idle stretches are not counted as work", () => {
  const c = new ActivityClock();
  let t = 0;
  for (let i = 0; i < 60; i++) c.tick((t += 20_000), 150);
  assert.equal(c.activeMs, 0);
});

test("quiet during calls, presentations and fullscreen apps only", () => {
  assert.equal(quietReason({ mic: true, cam: false, state: 5 }), "microphone in use");
  assert.equal(quietReason({ mic: false, cam: true, state: 5 }), "camera in use");
  assert.equal(quietReason({ mic: false, cam: false, state: 3 }), "fullscreen game");
  assert.equal(quietReason({ mic: false, cam: false, state: 4 }), "presenting");
  assert.equal(quietReason({ mic: false, cam: false, state: 5 }), null);
});

test("settings are sanitised", () => {
  assert.deepEqual(sanitizePulse(undefined), DEFAULT_PULSE);
  const s = sanitizePulse({ everyMin: 7 as never, topics: ["ai", "nope" as never, "ai"], city: { name: "x", lat: 999, lon: 0 } });
  assert.equal(s.everyMin, 15);
  assert.deepEqual(s.topics, ["ai"]);
  assert.equal(s.city.name, "Lucknow");
});
