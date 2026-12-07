import { test } from "node:test";
import assert from "node:assert/strict";
import { parseIcs } from "../src/main/ics";

const ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//EN
X-WR-CALNAME:Work
BEGIN:VTIMEZONE
TZID:Asia/Kolkata
BEGIN:STANDARD
DTSTART:19700101T000000
TZOFFSETFROM:+0530
TZOFFSETTO:+0530
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
UID:standup
DTSTART;TZID=Asia/Kolkata:20261207T100000
DTEND;TZID=Asia/Kolkata:20261207T101500
RRULE:FREQ=DAILY;COUNT=5
SUMMARY:Standup
END:VEVENT
BEGIN:VEVENT
UID:standup
RECURRENCE-ID;TZID=Asia/Kolkata:20261209T100000
DTSTART;TZID=Asia/Kolkata:20261209T110000
DTEND;TZID=Asia/Kolkata:20261209T111500
SUMMARY:Standup (moved)
END:VEVENT
BEGIN:VEVENT
UID:standup
RECURRENCE-ID;TZID=Asia/Kolkata:20261210T100000
DTSTART;TZID=Asia/Kolkata:20261210T100000
DTEND;TZID=Asia/Kolkata:20261210T101500
STATUS:CANCELLED
SUMMARY:Standup
END:VEVENT
BEGIN:VEVENT
UID:offsite
DTSTART;VALUE=DATE:20261208
DTEND;VALUE=DATE:20261209
SUMMARY:Offsite
LOCATION:Goa
END:VEVENT
BEGIN:VEVENT
UID:old
DTSTART:20250101T090000Z
DTEND:20250101T100000Z
SUMMARY:Last year
END:VEVENT
END:VCALENDAR`;

test("expands recurrences, applies exceptions, drops cancelled and out-of-range events", () => {
  const from = new Date("2026-12-07T00:00:00+05:30");
  const to = new Date("2026-12-14T00:00:00+05:30");
  const { name, events } = parseIcs(ICS, 0, from, to);
  assert.equal(name, "Work");
  const standups = events.filter((e) => e.title.startsWith("Standup")).sort((a, b) => a.start - b.start);
  assert.equal(standups.length, 4); // 5 occurrences, one cancelled
  assert.equal(new Date(standups[0].start).toISOString(), "2026-12-07T04:30:00.000Z"); // 10:00 IST
  const moved = standups.find((e) => e.title === "Standup (moved)");
  assert.ok(moved);
  assert.equal(new Date(moved.start).toISOString(), "2026-12-09T05:30:00.000Z");
  const offsite = events.find((e) => e.title === "Offsite");
  assert.ok(offsite?.allDay);
  assert.equal(offsite?.location, "Goa");
  assert.ok(!events.some((e) => e.title === "Last year"));
});
