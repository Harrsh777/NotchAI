/**
 * Meeting detection logic with no Electron or OS calls, so it is unit-tested. The main process feeds it a snapshot
 * (visible window titles + which programs are using the microphone) and gets back whether a call is going on.
 */

export interface WinInfo {
  /** Process name without ".exe", any case. */
  proc: string;
  /** Window title. */
  title: string;
}

export interface MeetSnapshot {
  windows: WinInfo[];
  /** Names of programs the microphone is currently in use by (process or package names). */
  mic: string[];
}

export interface MeetingInfo {
  app: "Google Meet" | "Microsoft Teams" | "Zoom" | "Webex" | "Call";
  /** A short label for the UI, e.g. "Meet - abc-defg-hij". */
  title: string;
}

const BROWSER = /^(chrome|msedge|firefox|brave|opera|vivaldi|arc|iexplore)$/i;
const TEAMS_PROC = /^(ms-?teams|teams|msteams)/i;
const ZOOM_PROC = /^zoom/i;
const WEBEX_PROC = /^(webex|ciscocollab|atmgr|CiscoCollabHost)/i;

const micBy = (mic: string[], re: RegExp) => mic.some((m) => re.test(m));

/** Browser title of a live Meet tab: "Meet - abc-defg-hij - Google Chrome". The landing page is just "Google Meet". */
const MEET_TITLE = /^meet\s*[-–—]\s*([a-z]{3,4}-[a-z]{3,4}-[a-z]{3,4}|\S.*)/i;
const MEET_CODE_ANYWHERE = /\b[a-z]{3}-[a-z]{4}-[a-z]{3}\b/i;

/** Returns the call that is going on, or null. Prefers the most specific app. */
export function detectMeeting(s: MeetSnapshot): MeetingInfo | null {
  const mic = s.mic.map((m) => m.toLowerCase());
  const browserMic = micBy(mic, /chrome|msedge|edge|firefox|brave|opera|vivaldi|arc/);

  // Zoom: its meeting window is called "Zoom Meeting"; the home window is "Zoom Workplace".
  for (const w of s.windows) {
    if (ZOOM_PROC.test(w.proc) && /zoom meeting|zoom webinar/i.test(w.title)) return { app: "Zoom", title: w.title };
  }
  for (const w of s.windows) {
    if (WEBEX_PROC.test(w.proc) && /meeting|webex/i.test(w.title) && micBy(mic, /webex|cisco|atmgr/)) return { app: "Webex", title: w.title };
  }

  // Teams (desktop): the app is always open, so a meeting means the microphone is in use or the title says so.
  const teamsMic = micBy(mic, /teams/);
  for (const w of s.windows) {
    if (!TEAMS_PROC.test(w.proc)) continue;
    const meetingTitle = /\b(meeting|call|meet now|huddle)\b/i.test(w.title) && !/^(chat|calendar|activity|teams|files|apps)\b.*\|/i.test(w.title);
    if (teamsMic || (meetingTitle && /teams/i.test(w.title))) return { app: "Microsoft Teams", title: w.title.replace(/\s*\|\s*Microsoft Teams.*$/i, "") || "Teams call" };
  }
  if (teamsMic) return { app: "Microsoft Teams", title: "Teams call" };

  // Browsers: Meet and Teams on the web.
  for (const w of s.windows) {
    if (!BROWSER.test(w.proc)) continue;
    const m = MEET_TITLE.exec(w.title);
    if (m && (MEET_CODE_ANYWHERE.test(w.title) || browserMic)) return { app: "Google Meet", title: w.title.replace(/\s*[-–—]\s*(Google Chrome|Microsoft.? Edge|Mozilla Firefox|Brave|Opera|Vivaldi).*$/i, "") };
  }
  for (const w of s.windows) {
    if (!BROWSER.test(w.proc)) continue;
    if (/microsoft teams/i.test(w.title) && browserMic) return { app: "Microsoft Teams", title: w.title.replace(/\s*[-–—|]\s*(Google Chrome|Microsoft.? Edge|Mozilla Firefox|Brave).*$/i, "") };
  }

  // The microphone is held by a browser but the call tab is in the background: still a call.
  if (browserMic) {
    const meet = s.windows.find((w) => BROWSER.test(w.proc) && MEET_CODE_ANYWHERE.test(w.title));
    if (meet) return { app: "Google Meet", title: meet.title };
    return { app: "Call", title: "Call in your browser" };
  }
  if (micBy(mic, /zoom/)) return { app: "Zoom", title: "Zoom call" };
  return null;
}

/**
 * A call must be seen on two checks in a row before it is announced, and must be gone for a few checks before it
 * is called over, so a brief title change (switching tabs, a mute click) doesn't flap the state.
 */
export class MeetingTracker {
  private seen = 0;
  private missed = 0;
  current: (MeetingInfo & { since: number }) | null = null;

  constructor(
    private rise = 2,
    private fall = 3,
  ) {}

  /** Feed one detection result; returns true when the announced state changed. */
  update(found: MeetingInfo | null, now: number): boolean {
    if (found) {
      this.missed = 0;
      this.seen++;
      if (this.current) {
        // Same call, maybe a better title: keep `since`.
        const changed = this.current.app !== found.app;
        this.current = { ...found, since: changed ? now : this.current.since };
        return changed;
      }
      if (this.seen >= this.rise) {
        this.current = { ...found, since: now };
        return true;
      }
      return false;
    }
    this.seen = 0;
    if (!this.current) return false;
    this.missed++;
    if (this.missed >= this.fall) {
      this.current = null;
      this.missed = 0;
      return true;
    }
    return false;
  }
}

/** Normalises what the PowerShell probe printed (a single object is not wrapped in an array by ConvertTo-Json). */
export function parseSnapshot(raw: string): MeetSnapshot | null {
  let j: unknown;
  try {
    j = JSON.parse(raw.trim());
  } catch {
    return null;
  }
  if (!j || typeof j !== "object") return null;
  const o = j as { w?: unknown; mic?: unknown };
  const arr = (v: unknown) => (Array.isArray(v) ? v : v == null ? [] : [v]);
  const windows: WinInfo[] = [];
  for (const x of arr(o.w)) {
    const r = x as { n?: unknown; t?: unknown };
    if (typeof r?.n === "string" && typeof r?.t === "string" && r.t) windows.push({ proc: r.n, title: r.t });
  }
  const mic = arr(o.mic).filter((m): m is string => typeof m === "string");
  return { windows, mic };
}
