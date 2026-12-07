import { getSecret, setSecret } from "./secrets";
import { parseIcs } from "./ics";
import type { CalendarEvent, CalendarFeedInfo, CalendarSnapshot } from "../shared/types";

/**
 * Calendar events from private iCal (ICS) links: Google Calendar's "secret address in iCal format",
 * Outlook's published ICS link, iCloud public calendars, etc. No sign-in or app registration needed.
 * Links are stored encrypted (they grant read access to the calendar). Fetched every 10 minutes.
 */

const SECRET = "calendar:feeds";
const REFRESH_MS = 10 * 60_000;
const DAYS_AHEAD = 7;
const MAX_BYTES = 8 * 1024 * 1024;

let snapshot: CalendarSnapshot = { events: [], feeds: [], lastSync: 0 };
let timer: NodeJS.Timeout | null = null;
const listeners = new Set<(s: CalendarSnapshot) => void>();

function normalizeUrl(raw: string) {
  const u = raw.trim().replace(/^webcals?:\/\//i, "https://");
  const url = new URL(u);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Calendar links must start with https://");
  return url.toString();
}

function mask(url: string) {
  try {
    const u = new URL(url);
    return `${u.hostname}/…${u.pathname.slice(-6)}`;
  } catch {
    return "calendar";
  }
}

async function readFeeds(): Promise<string[]> {
  const raw = await getSecret(SECRET);
  try {
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

async function fetchIcs(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { accept: "text/calendar, */*" } });
  if (!res.ok) throw new Error(res.status === 404 || res.status === 403 ? "Link not found or no longer shared" : `HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error("Calendar is too large");
  if (!text.includes("BEGIN:VCALENDAR")) throw new Error("That link isn't an iCal (.ics) calendar");
  return text;
}

export async function syncCalendars(): Promise<CalendarSnapshot> {
  const feeds = await readFeeds();
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  const to = new Date(from.getTime() + DAYS_AHEAD * 86_400_000);
  const infos: CalendarFeedInfo[] = [];
  const events: CalendarEvent[] = [];
  await Promise.all(
    feeds.map(async (url, i) => {
      try {
        const parsed = parseIcs(await fetchIcs(url), i, from, to);
        events.push(...parsed.events);
        infos[i] = { index: i, label: parsed.name, host: mask(url), ok: true, count: parsed.events.length };
      } catch (err) {
        infos[i] = { index: i, label: mask(url), host: mask(url), ok: false, error: (err as Error).message, count: 0 };
      }
    }),
  );
  events.sort((a, b) => a.start - b.start);
  snapshot = { events, feeds: infos, lastSync: Date.now() };
  for (const l of listeners) l(snapshot);
  return snapshot;
}

export async function addFeed(raw: string): Promise<{ ok: boolean; error?: string }> {
  let url: string;
  try {
    url = normalizeUrl(raw);
  } catch {
    return { ok: false, error: "That doesn't look like a valid link." };
  }
  try {
    parseIcs(await fetchIcs(url), 0, new Date(), new Date(Date.now() + 86_400_000));
  } catch (err) {
    return { ok: false, error: `Couldn't read that calendar: ${(err as Error).message}.` };
  }
  const feeds = await readFeeds();
  if (!feeds.includes(url)) await setSecret(SECRET, JSON.stringify([...feeds, url]));
  await syncCalendars();
  return { ok: true };
}

export async function removeFeed(index: number) {
  const feeds = await readFeeds();
  feeds.splice(index, 1);
  await setSecret(SECRET, JSON.stringify(feeds));
  await syncCalendars();
}

export function getCalendar() {
  return snapshot;
}

export function onCalendar(l: (s: CalendarSnapshot) => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function startCalendar() {
  void syncCalendars();
  timer = setInterval(() => void syncCalendars(), REFRESH_MS);
}

export function stopCalendar() {
  if (timer) clearInterval(timer);
}
