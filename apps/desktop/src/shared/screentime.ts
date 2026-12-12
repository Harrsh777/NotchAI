/**
 * Screen time: which app had the focus, and for browsers which tab (by its title), and for how long.
 * Pure logic shared by the main process (which records) and the tile (which shows). Nothing here touches the disk or the network.
 */

export interface AppDay {
  /** Seconds this app was in front. */
  s: number;
  /** Seconds per browser tab title (only for browsers, only while tab titles are on). */
  t?: Record<string, number>;
}
/** day (YYYY-MM-DD, local time) -> app name -> time */
export type Days = Record<string, Record<string, AppDay>>;

export interface ScreenData {
  v: 1;
  days: Days;
}

export interface ScreenConfig {
  /** Tracking is off until the user turns it on. */
  on: boolean;
  /** Keep browser tab titles. Off = browsers show as one app. */
  titles: boolean;
  /** Stop counting after this many minutes without keyboard or mouse input. */
  idleMin: number;
  /** Apps that are never recorded. */
  ignored: string[];
  /** Daily limit in minutes; 0 = no limit. */
  limitMin: number;
  /** When today reaches the limit: show a heads-up in the notch / a Windows notification. */
  alertNotch: boolean;
  alertNotify: boolean;
}

export const DEFAULT_CONFIG: ScreenConfig = { on: false, titles: true, idleMin: 5, ignored: [], limitMin: 0, alertNotch: true, alertNotify: true };
export const LIMIT_STEP = 15;
export const LIMIT_MAX = 16 * 60;
export const LIMIT_PRESETS = [60, 120, 240, 480];
export const IDLE_CHOICES = [1, 2, 5, 10, 15, 30];
export const KEEP_DAYS = 90;
const MAX_TABS_PER_APP_DAY = 60;
const OTHER_TABS = "Other tabs";
export const MAX_IGNORED = 100;

export function sanitizeConfig(c: unknown): ScreenConfig {
  const o = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
  const idle = typeof o.idleMin === "number" && IDLE_CHOICES.includes(o.idleMin) ? o.idleMin : DEFAULT_CONFIG.idleMin;
  const ignored = Array.isArray(o.ignored) ? [...new Set(o.ignored.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 120))].slice(0, MAX_IGNORED) : [];
  const lim = typeof o.limitMin === "number" && Number.isFinite(o.limitMin) ? Math.round(o.limitMin) : 0;
  const limitMin = lim <= 0 ? 0 : Math.min(LIMIT_MAX, Math.max(LIMIT_STEP, lim));
  return { on: o.on === true, titles: o.titles !== false, idleMin: idle, ignored, limitMin, alertNotch: o.alertNotch !== false, alertNotify: o.alertNotify !== false };
}

export function sanitizeData(d: unknown): ScreenData {
  const out: ScreenData = { v: 1, days: {} };
  const days = (d as { days?: unknown } | null)?.days;
  if (!days || typeof days !== "object") return out;
  for (const [day, apps] of Object.entries(days as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !apps || typeof apps !== "object") continue;
    const clean: Record<string, AppDay> = {};
    for (const [app, v] of Object.entries(apps as Record<string, unknown>)) {
      const a = v as { s?: unknown; t?: unknown };
      if (typeof a?.s !== "number" || !(a.s >= 0) || !Number.isFinite(a.s)) continue;
      const entry: AppDay = { s: a.s };
      if (a.t && typeof a.t === "object") {
        const t: Record<string, number> = {};
        for (const [title, sec] of Object.entries(a.t as Record<string, unknown>)) if (typeof sec === "number" && sec >= 0 && Number.isFinite(sec)) t[title] = sec;
        if (Object.keys(t).length) entry.t = t;
      }
      clean[app] = entry;
    }
    if (Object.keys(clean).length) out.days[day] = clean;
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** Local calendar day, so "today" rolls over at midnight where the user is. */
export const dayKey = (ts: number): string => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export function lastDays(n: number, now = Date.now()): string[] {
  const out: string[] = [];
  const d = new Date(now);
  for (let i = 0; i < n; i++) {
    out.push(dayKey(d.getTime()));
    d.setDate(d.getDate() - 1);
  }
  return out;
}

// ---------------- naming ----------------

const BROWSERS = new Set(["chrome", "msedge", "firefox", "brave", "opera", "opera_gx", "vivaldi", "arc", "chromium", "iexplore"]);
export const isBrowser = (proc: string) => BROWSERS.has(proc.toLowerCase());

/** Processes that mean "nobody is at the PC" (lock screen, sign-in). */
const AWAY = new Set(["lockapp", "logonui", "consent"]);
export const isAway = (proc: string) => AWAY.has(proc.toLowerCase());

const titleCase = (s: string) => s.replace(/[-_.]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim();

const BROWSER_SUFFIX = /\s[-–—]\s(Google Chrome|Microsoft\s*.?\s*Edge|Mozilla Firefox|Brave|Opera|Opera GX|Vivaldi|Arc|Chromium)(\s[-–—]\s.*)?$/i;

/** "YouTube - Google Chrome" -> "YouTube"; "(3) Inbox - Gmail" -> "Inbox - Gmail". */
export function cleanTab(title: string): string {
  const t = title
    .replace(BROWSER_SUFFIX, "")
    .replace(/^\(\d+\+?\)\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return "New tab";
  return t.length > 100 ? `${t.slice(0, 99)}…` : t;
}

/** The name shown for an app: its file description ("Google Chrome"), else the process name. Windows Store apps all run inside one host, so they are named by their window. */
export function appName(proc: string, desc: string, title: string): string {
  if (proc.toLowerCase() === "applicationframehost") return cleanTab(title) === "New tab" ? "Windows app" : cleanTab(title).slice(0, 60);
  const d = desc.trim();
  const generic = !d || d.length > 60 || /^(host process|application)/i.test(d);
  return generic ? titleCase(proc).slice(0, 60) || "Unknown" : d;
}

// ---------------- recording ----------------

/** The seconds to credit for a sample that arrived `now - last` ms after the previous one. A long gap means the PC slept or the helper stalled: count nothing. */
export function elapsedSeconds(last: number, now: number, maxGapMs = 10_000): number {
  const gap = now - last;
  if (!(gap > 0) || gap > maxGapMs) return 0;
  return gap / 1000;
}

export function addTime(data: ScreenData, app: string, tab: string | null, seconds: number, now: number): void {
  if (!(seconds > 0)) return;
  const day = (data.days[dayKey(now)] ??= {});
  const a = (day[app] ??= { s: 0 });
  a.s += seconds;
  if (tab == null) return;
  const t = (a.t ??= {});
  const key = tab in t || Object.keys(t).length < MAX_TABS_PER_APP_DAY ? tab : OTHER_TABS;
  t[key] = (t[key] ?? 0) + seconds;
}

export function prune(data: ScreenData, now: number, keep = KEEP_DAYS): void {
  const oldest = lastDays(keep, now).at(-1)!;
  for (const d of Object.keys(data.days)) if (d < oldest) delete data.days[d];
}

/** Removes everything recorded for one app (used when the user stops tracking it). */
export function removeApp(data: ScreenData, app: string): void {
  for (const [d, apps] of Object.entries(data.days)) {
    delete apps[app];
    if (!Object.keys(apps).length) delete data.days[d];
  }
}

export function stripTitles(data: ScreenData): void {
  for (const apps of Object.values(data.days)) for (const a of Object.values(apps)) delete a.t;
}

// ---------------- reading ----------------

export interface AppRow {
  app: string;
  s: number;
  tabs: { t: string; s: number }[];
}
export interface Summary {
  total: number;
  rows: AppRow[];
}

/** Adds up several days into one list, biggest first. */
export function summarize(days: Days, keys: string[]): Summary {
  const map = new Map<string, { s: number; t: Map<string, number> }>();
  for (const k of keys) {
    for (const [app, v] of Object.entries(days[k] ?? {})) {
      const e = map.get(app) ?? { s: 0, t: new Map() };
      e.s += v.s;
      for (const [t, s] of Object.entries(v.t ?? {})) e.t.set(t, (e.t.get(t) ?? 0) + s);
      map.set(app, e);
    }
  }
  const rows: AppRow[] = [...map.entries()]
    .map(([app, e]) => ({ app, s: e.s, tabs: [...e.t.entries()].map(([t, s]) => ({ t, s })).sort((a, b) => b.s - a.s) }))
    .sort((a, b) => b.s - a.s);
  return { total: rows.reduce((n, r) => n + r.s, 0), rows };
}

/** Seconds recorded on one day, all apps together. */
export const dayTotal = (days: Days, key: string): number => Object.values(days[key] ?? {}).reduce((n, a) => n + a.s, 0);

/** "1h", "45m", "1h 30m" for a limit given in minutes. */
export const fmtLimit = (min: number) => (min % 60 === 0 ? `${min / 60}h` : min < 60 ? `${min}m` : `${Math.floor(min / 60)}h ${min % 60}m`);

export function fmtDuration(sec: number): string {
  const m = Math.round(sec / 60);
  if (sec < 60) return sec < 1 ? "0m" : "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
}

/** What gets written to disk: seconds rounded to a tenth. */
export const serialize = (d: ScreenData) => JSON.stringify(d, (_k, v) => (typeof v === "number" ? Math.round(v * 10) / 10 : v));
