// Pure date logic for reminders (no React, no Electron): next occurrence, due checks, snooze.

export type Repeat = "once" | "daily" | "weekdays";

export interface Reminder {
  id: string;
  title: string;
  note: string;
  /** "HH:MM", 24h. */
  time: string;
  repeat: Repeat;
  icon: string;
  on: boolean;
  /** Date key (toDateString) of the last time it fired, so it never fires twice for one occurrence. */
  last?: string;
  /** Epoch ms a snoozed reminder will ring again (0 / undefined = not snoozed). */
  snooze?: number;
}

/** How long after the scheduled minute a reminder may still fire (laptop was asleep, app was busy). */
export const GRACE_MS = 3 * 60_000;
export const SNOOZE_MS = 5 * 60_000;

export const DEFAULT_REMINDERS: Reminder[] = [
  { id: "r1", title: "Maghrib", note: "It's time to pray", time: "17:48", repeat: "daily", icon: "moon", on: true },
  { id: "r2", title: "Drink water", note: "Stay hydrated", time: "11:00", repeat: "daily", icon: "drop", on: true },
  { id: "r3", title: "Team stand-up", note: "Daily sync call", time: "10:30", repeat: "weekdays", icon: "call", on: true },
];

export const dateKey = (d: Date) => d.toDateString();
const isWeekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;

export function parseTime(time: string): [number, number] | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!m) return null;
  const h = +m[1];
  const mi = +m[2];
  return h < 24 && mi < 60 ? [h, mi] : null;
}

/** The next time this reminder will ring after `from` (snooze wins), or null when it is off. */
export function nextOcc(r: Reminder, from: Date = new Date()): Date | null {
  if (!r.on) return null;
  if (r.snooze) return new Date(r.snooze);
  const t = parseTime(r.time);
  if (!t) return null;
  for (let i = 0; i < 8; i++) {
    const d = new Date(from);
    d.setDate(d.getDate() + i);
    d.setHours(t[0], t[1], 0, 0);
    if (d <= from) continue;
    if (r.repeat === "weekdays" && isWeekend(d)) continue;
    return d;
  }
  return null;
}

export const soonest = (list: Reminder[], from: Date = new Date()) => {
  let best: { r: Reminder; d: Date } | null = null;
  for (const r of list) {
    const d = nextOcc(r, from);
    if (d && (!best || d < best.d)) best = { r, d };
  }
  return best;
};

/** Is this reminder due right now? True from its minute until GRACE_MS later, once per day. */
export function isDue(r: Reminder, now: Date): "snooze" | "time" | null {
  if (!r.on) return null;
  if (r.snooze) return now.getTime() >= r.snooze ? "snooze" : null;
  const t = parseTime(r.time);
  if (!t) return null;
  if (r.repeat === "weekdays" && isWeekend(now)) return null;
  if (r.last === dateKey(now)) return null;
  const at = new Date(now);
  at.setHours(t[0], t[1], 0, 0);
  const late = now.getTime() - at.getTime();
  return late >= 0 && late <= GRACE_MS ? "time" : null;
}

/** Walk the list at `now`: returns the updated list and the reminders to ring. Same list object when nothing is due. */
export function collectDue(list: Reminder[], now: Date): { list: Reminder[]; fired: Reminder[] } {
  const fired: Reminder[] = [];
  const next = list.map((r) => {
    const why = isDue(r, now);
    if (!why) return r;
    fired.push(r);
    if (why === "snooze") return { ...r, snooze: 0 };
    return { ...r, last: dateKey(now), on: r.repeat === "once" ? false : r.on };
  });
  return fired.length ? { list: next, fired } : { list, fired };
}

export const snoozed = (r: Reminder, now = Date.now()): Reminder => ({ ...r, snooze: now + SNOOZE_MS });

export function until(d: Date, now = Date.now()) {
  const m = Math.round((d.getTime() - now) / 60000);
  return m < 1 ? "now" : m < 60 ? `in ${m}m` : m < 1440 ? `in ${Math.floor(m / 60)}h ${m % 60}m` : `in ${Math.floor(m / 1440)}d`;
}
