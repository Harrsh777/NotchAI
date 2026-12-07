import ICAL from "ical.js";
import type { CalendarEvent } from "../shared/types";

/** Parse an ICS document and expand events (including recurring ones) in [from, to). Exported for tests. */
export function parseIcs(text: string, feedIndex: number, from: Date, to: Date): { name: string; events: CalendarEvent[] } {
  const comp = new ICAL.Component(ICAL.parse(text));
  for (const vtz of comp.getAllSubcomponents("vtimezone")) ICAL.TimezoneService.register(new ICAL.Timezone(vtz));
  const name = String(comp.getFirstPropertyValue("x-wr-calname") ?? "Calendar");

  const vevents = comp.getAllSubcomponents("vevent");
  const masters = new Map<string, ICAL.Event>();
  const exceptions: ICAL.Component[] = [];
  for (const ve of vevents) {
    if (ve.hasProperty("recurrence-id")) exceptions.push(ve);
    else masters.set(String(ve.getFirstPropertyValue("uid") ?? Math.random()), new ICAL.Event(ve));
  }
  for (const ex of exceptions) masters.get(String(ex.getFirstPropertyValue("uid")))?.relateException(ex);

  const out: CalendarEvent[] = [];
  const push = (uid: string, start: ICAL.Time, end: ICAL.Time, summary: string, location: string, status: string) => {
    if (status.toUpperCase() === "CANCELLED") return;
    const s = start.toJSDate();
    const e = end ? end.toJSDate() : new Date(s.getTime() + 30 * 60_000);
    if (e <= from || s >= to) return;
    out.push({ id: `${feedIndex}:${uid}:${s.getTime()}`, title: summary || "(No title)", start: s.getTime(), end: e.getTime(), allDay: start.isDate, location: location || undefined, calendar: name });
  };

  for (const [uid, ev] of masters) {
    const status = String(ev.component.getFirstPropertyValue("status") ?? "");
    if (!ev.isRecurring()) {
      push(uid, ev.startDate, ev.endDate, ev.summary, ev.location, status);
      continue;
    }
    const it = ev.iterator();
    let next: ICAL.Time | null;
    let guard = 0;
    while ((next = it.next()) && guard++ < 2000) {
      if (next.toJSDate() >= to) break;
      const occ = ev.getOccurrenceDetails(next);
      const occStatus = String(occ.item.component.getFirstPropertyValue("status") ?? status);
      push(uid, occ.startDate, occ.endDate, occ.item.summary, occ.item.location, occStatus);
    }
  }
  return { name, events: out };
}
