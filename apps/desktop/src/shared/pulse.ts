/**
 * Pulse: the things that make the notch feel alive. News peeks, event-based weather and "take a break" nudges.
 * Everything in this file is pure (no Electron, no network) so it can be tested.
 */

// ---------------- settings ----------------

export type PulseTopic = "ai" | "tech" | "startups" | "india" | "science" | "space" | "cricket" | "weird";

export interface PulseCity {
  name: string;
  lat: number;
  lon: number;
}

export interface PulseSettings {
  /** Show a news headline in the notch every `everyMin` minutes. */
  news: boolean;
  topics: PulseTopic[];
  everyMin: 2 | 5 | 15 | 30;
  /** Only peek while you are not typing or clicking. */
  onlyIdle: boolean;
  /** Weather alerts, only for events (rain soon, bad air, sunset). */
  weather: boolean;
  /** "Take a break" after an hour of work. */
  breaks: boolean;
  city: PulseCity;
}

export const LUCKNOW: PulseCity = { name: "Lucknow", lat: 26.8467, lon: 80.9462 };

export const DEFAULT_PULSE: PulseSettings = {
  news: true,
  topics: ["ai", "tech"],
  everyMin: 15,
  onlyIdle: false,
  weather: true,
  breaks: true,
  city: LUCKNOW,
};

export const EVERY_OPTIONS = [2, 5, 15, 30] as const;

export interface TopicDef {
  id: PulseTopic;
  label: string;
  feeds: string[];
  /** Keep only items matching this (used when a general feed covers several topics). */
  filter?: RegExp;
  /** Pull Hacker News too: `true` for any top story, or a pattern to match. */
  hn?: true | RegExp;
}

const AI_RE = /\b(ai|a\.i\.|artificial intelligence|openai|anthropic|claude|gpt|chatgpt|gemini|llm|deepmind|machine learning|neural|chatbot|copilot|agents?|nvidia|robot(s|ics)?)\b/i;
const STARTUP_RE = /\b(startups?|raises?|raised|funding|valuation|series [a-d]|seed round|acquires?|acquired|acquisition|ipo|unicorn|y combinator|venture|founder)\b/i;

const VERGE = "https://www.theverge.com/rss/index.xml";
const ARS = "https://feeds.arstechnica.com/arstechnica/index";
const WIRED = "https://www.wired.com/feed/rss";

export const TOPICS: TopicDef[] = [
  { id: "ai", label: "AI", feeds: [VERGE, ARS, WIRED], filter: AI_RE, hn: AI_RE },
  { id: "tech", label: "Tech", feeds: [VERGE, ARS, WIRED], hn: true },
  { id: "startups", label: "Startups", feeds: [VERGE, ARS, WIRED], filter: STARTUP_RE, hn: STARTUP_RE },
  { id: "india", label: "India", feeds: ["https://www.thehindu.com/news/national/feeder/default.rss", "https://timesofindia.indiatimes.com/rssfeedstopstories.cms", "https://feeds.feedburner.com/ndtvnews-top-stories"] },
  { id: "science", label: "Science", feeds: ["https://www.sciencedaily.com/rss/top/science.xml", "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml"] },
  { id: "space", label: "Space", feeds: ["https://www.nasa.gov/feed/", "https://www.space.com/feeds/all"] },
  { id: "cricket", label: "Cricket", feeds: ["https://www.espncricinfo.com/rss/content/story/feeds/0.xml"] },
  { id: "weird", label: "Weird but true", feeds: ["https://www.atlasobscura.com/feeds/latest", "https://www.livescience.com/feeds/all"] },
];

export const topicLabel = (t: string) => TOPICS.find((x) => x.id === t)?.label ?? t;
export const isTopic = (t: unknown): t is PulseTopic => typeof t === "string" && TOPICS.some((x) => x.id === t);

/** Keeps only valid values, so a hand-edited or old settings file can never break the scheduler. */
export function sanitizePulse(p: Partial<PulseSettings> | undefined): PulseSettings {
  const d = DEFAULT_PULSE;
  const c = p?.city;
  const validCity = c && typeof c.name === "string" && Number.isFinite(c.lat) && Number.isFinite(c.lon) && Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180;
  return {
    news: p?.news ?? d.news,
    topics: Array.isArray(p?.topics) ? [...new Set(p.topics.filter(isTopic))] : d.topics,
    everyMin: (EVERY_OPTIONS as readonly number[]).includes(p?.everyMin as number) ? (p!.everyMin as PulseSettings["everyMin"]) : d.everyMin,
    onlyIdle: p?.onlyIdle === true,
    weather: p?.weather !== false,
    breaks: p?.breaks !== false,
    city: validCity ? { name: c.name.slice(0, 60), lat: c.lat, lon: c.lon } : d.city,
  };
}

// ---------------- feeds ----------------

export interface FeedItem {
  title: string;
  link: string;
  /** ms since epoch, 0 when the feed gave no date. */
  date: number;
  summary: string;
  source: string;
  /** Hacker News points, when the item came from there. */
  points?: number;
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', ndash: "-", mdash: "-", hellip: "..." };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}

export const cleanText = (s: string) =>
  decodeEntities(
    s
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();

const tag = (block: string, name: string) => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(block);
  return m ? m[1] : "";
};

/** Reads both RSS (<item>) and Atom (<entry>). Tolerates a truncated document: it keeps the complete items. */
export function parseFeed(xml: string, source: string): FeedItem[] {
  const out: FeedItem[] = [];
  const re = /<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) && out.length < 60) {
    const b = m[2];
    const title = cleanText(tag(b, "title"));
    let link = cleanText(tag(b, "link"));
    if (!link) {
      const h = /<link[^>]*\bhref=["']([^"']+)["'][^>]*>/i.exec(b);
      if (h) link = decodeEntities(h[1]);
    }
    if (!link) link = cleanText(tag(b, "guid"));
    const when = cleanText(tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || tag(b, "dc:date"));
    const t = when ? Date.parse(when) : NaN;
    const summary = cleanText(tag(b, "description") || tag(b, "summary") || tag(b, "content:encoded") || tag(b, "content")).slice(0, 400);
    if (!title || !/^https?:\/\//i.test(link)) continue;
    out.push({ title, link, date: Number.isFinite(t) ? t : 0, summary, source });
  }
  return out;
}

// ---------------- picking the stories worth a peek ----------------

export interface Story {
  id: string;
  topic: PulseTopic;
  title: string;
  /** One line for the notch. */
  headline: string;
  url: string;
  source: string;
  date: number;
  summary: string;
  /** 0-100: how much this deserves a peek. */
  wow: number;
}

const WOW_WORDS = /\b(breakthrough|first[- ]ever|first time|record|discover(?:s|ed|y)?|billion|trillion|launch(?:es|ed)?|unveil(?:s|ed)?|reveal(?:s|ed)?|massive|hack(?:ed)?|breach|outage|banned?|wins?|beats?|surpass(?:es|ed)?|rare|mystery|never before|largest|smallest|fastest|cheapest|leak(?:s|ed)?|collapses?|soars?|plunges?)\b/i;
const CLICKBAIT = /(you won'?t believe|shocking|what happens next|this is why|here'?s why|will blow your mind|jaw[- ]dropping|\bgoes viral\b|!!+|\bomg\b)/i;
const BIG = /\b(breaking|live:|just in|announced|earthquake|crash|elected|resigns?)\b/i;
/** Graphic or upsetting stories are not something to flash next to someone's webcam. */
const GRIM = /\b(rape[ds]?|raping|murder(?:ed|s)?|sexual(?:ly)? (?:assault|abuse)|molest\w*|suicide|massacre|beheaded|shot dead|stabbed|lynch\w*|killed|dies|dead|death toll|terror(?:ist|ism)?|abducted|kidnapp\w*)\b/i;

/** Cut at a word boundary for a one-line headline. */
export function oneLine(title: string, max = 92): string {
  const t = title.replace(/\s+/g, " ").replace(/\s*[|–—-]\s*(The Hindu|Times of India|NDTV|ESPNcricinfo|The Verge|Ars Technica|WIRED|Space\.com|NASA)\s*$/i, "").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:-]+$/, "")}…`;
}

export function wowScore(i: FeedItem, topic: PulseTopic, now: number): number {
  let s = 38;
  const ageH = i.date ? (now - i.date) / 3_600_000 : 24;
  if (ageH < 2) s += 16;
  else if (ageH < 6) s += 11;
  else if (ageH < 24) s += 5;
  else if (ageH > 72) s -= 22;
  else if (ageH > 36) s -= 10;
  s += Math.min(20, ((i.title.match(new RegExp(WOW_WORDS.source, "gi")) ?? []).length) * 8);
  if (i.points) s += Math.min(24, i.points / 40);
  if (BIG.test(i.title)) s += 10;
  if (topic === "weird") s += 6;
  if (CLICKBAIT.test(i.title)) s -= 28;
  if (GRIM.test(i.title)) s -= 40;
  if (i.title.length < 22) s -= 10;
  if (i.title.length > 150) s -= 8;
  if (/\b(sponsored|advertis|deal|discount|coupon|sale|best .* (to buy|of 20\d\d)|review:)\b/i.test(i.title)) s -= 20;
  return Math.max(0, Math.min(100, Math.round(s)));
}

/** FNV-1a: a short stable id from a URL. */
export function hashId(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

export function toStory(i: FeedItem, topic: PulseTopic, now: number): Story {
  return { id: hashId(i.link), topic, title: i.title, headline: oneLine(i.title), url: i.link, source: i.source, date: i.date, summary: i.summary, wow: wowScore(i, topic, now) };
}

export interface Taste {
  /** How many times the user said "less like this", per topic and per source. */
  topics: Record<string, number>;
  sources: Record<string, number>;
}

export const BREAKING_AT = 88;
export const MAX_BREAKING_PER_DAY = 2;

export interface PickState {
  seen: ReadonlySet<string>;
  taste: Taste;
  /** Topics currently chosen in settings. */
  topics: readonly PulseTopic[];
  now: number;
  /** "Breaking" labels already used today. */
  breakingToday: number;
}

export function adjustedWow(s: Story, taste: Taste): number {
  const penalty = Math.min(40, (taste.topics[s.topic] ?? 0) * 8 + (taste.sources[s.source] ?? 0) * 6);
  return s.wow - penalty;
}

/** The best unseen story: highest adjusted wow score, with a floor so a quiet news hour does not produce filler. */
export function pickStory(pool: readonly Story[], st: PickState, floor = 45): (Story & { breaking: boolean }) | null {
  const ranked = pool
    .filter((s) => !st.seen.has(s.id) && st.topics.includes(s.topic))
    .map((s) => ({ s, w: adjustedWow(s, st.taste) }))
    .sort((a, b) => b.w - a.w);
  const top = ranked[0];
  if (!top || top.w < floor) return null;
  const breaking = top.s.wow >= BREAKING_AT && st.breakingToday < MAX_BREAKING_PER_DAY && st.now - top.s.date < 6 * 3_600_000;
  return { ...top.s, breaking };
}

/** Applies an AI pass ([{i, w, h}] over the first N stories). Any malformed part is ignored and the local score stands. */
export function applyAiScores(stories: Story[], text: string): Story[] {
  const m = /\[[\s\S]*\]/.exec(text);
  if (!m) return stories;
  let arr: unknown;
  try {
    arr = JSON.parse(m[0]);
  } catch {
    return stories;
  }
  if (!Array.isArray(arr)) return stories;
  const out = stories.map((s) => ({ ...s }));
  for (const x of arr as { i?: unknown; w?: unknown; h?: unknown }[]) {
    const s = typeof x?.i === "number" ? out[x.i] : undefined;
    if (!s) continue;
    if (typeof x.w === "number" && Number.isFinite(x.w)) {
      // Blend rather than replace: the model can be wrong, and clickbait is already penalised locally.
      s.wow = Math.max(0, Math.min(100, Math.round(s.wow * 0.4 + x.w * 0.6)));
    }
    if (typeof x.h === "string") {
      const h = x.h.replace(/\s+/g, " ").trim();
      if (h.length >= 12 && h.length <= 110 && !CLICKBAIT.test(h)) s.headline = h;
    }
  }
  return out;
}

// ---------------- weather events ----------------

export interface WxInput {
  /** Seconds to add to UTC to get the city's local time (Open-Meteo `utc_offset_seconds`). */
  utcOffsetSec: number;
  now: number;
  /** Local ISO strings like "2026-12-09T18:00", paired with `precip` (%) and `code`. */
  hourly: { time: string[]; precip: (number | null)[]; code: number[] };
  currentCode: number;
  /** Local ISO sunset for today, if known. */
  sunset?: string;
  aqi?: number | null;
}

export interface WxEvent {
  key: string;
  kind: "rain" | "aqi" | "sunset";
  title: string;
  sub: string;
}

const RAIN_CODES = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]);
/** "2026-12-09T18:00" in the city's local time -> ms since epoch. */
export const localToMs = (iso: string, offsetSec: number) => Date.parse(`${iso.length === 16 ? `${iso}:00` : iso}Z`) - offsetSec * 1000;

export function aqiBand(a: number): string {
  return a >= 300 ? "hazardous" : a >= 200 ? "very unhealthy" : a >= 150 ? "unhealthy" : a >= 100 ? "poor for sensitive people" : "fair";
}

export function weatherEvents(w: WxInput, city: string): WxEvent[] {
  const out: WxEvent[] = [];
  const day = new Date(w.now + w.utcOffsetSec * 1000).toISOString().slice(0, 10);

  // Rain starting within the next ~75 minutes, when it is not already raining.
  if (!RAIN_CODES.has(w.currentCode)) {
    for (let i = 0; i < w.hourly.time.length; i++) {
      const at = localToMs(w.hourly.time[i], w.utcOffsetSec);
      const mins = Math.round((at - w.now) / 60_000);
      if (mins < -20) continue;
      if (mins > 75) break;
      const p = w.hourly.precip[i] ?? 0;
      if (p >= 60 || (RAIN_CODES.has(w.hourly.code[i]) && p >= 40)) {
        const m = Math.max(10, Math.round(mins / 5) * 5);
        out.push({ key: `rain:${day}:${w.hourly.time[i]}`, kind: "rain", title: `Rain in ${city} in about ${m} min`, sub: `${p}% chance. Take an umbrella.` });
        break;
      }
    }
  }

  if (typeof w.aqi === "number" && w.aqi >= 200) {
    out.push({ key: `aqi:${day}:${Math.floor(w.aqi / 100)}`, kind: "aqi", title: `Air quality in ${city}: AQI ${Math.round(w.aqi)}`, sub: `That is ${aqiBand(w.aqi)}. Keep the windows closed.` });
  }

  if (w.sunset) {
    const mins = Math.round((localToMs(w.sunset, w.utcOffsetSec) - w.now) / 60_000);
    if (mins >= 0 && mins <= 12) {
      const t = w.sunset.slice(11, 16);
      out.push({ key: `sunset:${day}`, kind: "sunset", title: `Sunset in ${Math.max(1, mins)} min`, sub: `${t} in ${city}. Worth a look outside.` });
    }
  }
  return out;
}

// ---------------- take a break ----------------

export const BREAK_AFTER_MS = 60 * 60_000;
/** This long without touching the PC counts as a real break and resets the clock. */
export const AWAY_RESET_S = 5 * 60;
/** Idle longer than this and the minutes are not counted as work. */
const STILL_WORKING_S = 2 * 60;

/** Counts minutes of actual activity. Feed it `tick(now, idleSeconds)` every few seconds. */
export class ActivityClock {
  activeMs = 0;
  private last = 0;
  private snoozedUntil = 0;

  tick(now: number, idleSec: number): boolean {
    const dt = this.last ? Math.min(now - this.last, 90_000) : 0;
    this.last = now;
    if (idleSec >= AWAY_RESET_S) this.activeMs = 0;
    else if (idleSec < STILL_WORKING_S) this.activeMs += dt;
    return this.due(now);
  }

  due(now: number) {
    return this.activeMs >= BREAK_AFTER_MS && now >= this.snoozedUntil;
  }

  /** The user took the break (or dismissed the nudge): start counting again. */
  reset() {
    this.activeMs = 0;
    this.snoozedUntil = 0;
  }

  snooze(now: number, ms = 5 * 60_000) {
    this.snoozedUntil = now + ms;
  }
}

// ---------------- when to stay quiet ----------------

export interface QuietProbe {
  mic: boolean;
  cam: boolean;
  /** Windows SHQueryUserNotificationState (0 when unknown). */
  state: number;
}

/**
 * State 1 = screen locked, 2 = busy (a fullscreen app), 3 = Direct3D fullscreen (a game), 4 = presentation mode,
 * 6 = Quiet Hours. A microphone or camera in use means a call or a recording.
 */
export function quietReason(p: QuietProbe): string | null {
  if (p.cam) return "camera in use";
  if (p.mic) return "microphone in use";
  if (p.state === 1) return "screen locked";
  if (p.state === 2) return "fullscreen app";
  if (p.state === 3) return "fullscreen game";
  if (p.state === 4) return "presenting";
  if (p.state === 6) return "quiet hours";
  return null;
}

// ---------------- what the main process sends to the notch ----------------

export type Peek =
  | {
      kind: "news";
      id: string;
      topic: PulseTopic;
      tag: string;
      headline: string;
      title: string;
      url: string;
      source: string;
      date: number;
      summary: string;
      breaking: boolean;
      /** Updates that were held back while you were on a call, presenting or in a fullscreen app. */
      held: number;
    }
  | { kind: "weather"; icon: WxEvent["kind"]; title: string; sub: string }
  /** A heads-up from Signals: another app's notification, an important email, battery, Wi-Fi or a plan change. */
  | { kind: "toast"; src: "notif" | "mail" | "battery" | "wifi" | "plan" | "meeting" | "screentime"; level: string; app?: string; title: string; sub: string; at: number; id?: string }
  | { kind: "break"; minutes: number };
