import { test } from "node:test";
import assert from "node:assert/strict";
import { collectDue, isDue, nextOcc, snoozed, soonest, until, type Reminder } from "../src/renderer/src/notch/tools/reminders-logic";

const R = (o: Partial<Reminder> = {}): Reminder => ({ id: "x", title: "T", note: "", time: "10:30", repeat: "daily", icon: "bell", on: true, ...o });
// 2026-12-09 is a Wednesday; 2026-12-12 a Saturday.
const at = (day: number, h: number, m: number, s = 0) => new Date(2026, 11, day, h, m, s);

test("nextOcc: later today, else tomorrow", () => {
  assert.deepEqual(nextOcc(R(), at(9, 9, 0)), at(9, 10, 30));
  assert.deepEqual(nextOcc(R(), at(9, 10, 30)), at(10, 10, 30));
  assert.equal(nextOcc(R({ on: false }), at(9, 9, 0)), null);
});
test("nextOcc: weekdays skip the weekend, snooze wins", () => {
  assert.deepEqual(nextOcc(R({ repeat: "weekdays" }), at(11, 12, 0)), at(14, 10, 30)); // Fri noon -> Mon
  const s = at(9, 9, 5).getTime();
  assert.deepEqual(nextOcc(R({ snooze: s }), at(9, 9, 0)), new Date(s));
});
test("isDue: fires in its minute, within grace, not before, not after grace", () => {
  assert.equal(isDue(R(), at(9, 10, 29, 59)), null);
  assert.equal(isDue(R(), at(9, 10, 30)), "time");
  assert.equal(isDue(R(), at(9, 10, 32)), "time");
  assert.equal(isDue(R(), at(9, 10, 40)), null);
});
test("isDue: never twice, weekdays skip weekends, off never fires", () => {
  assert.equal(isDue(R({ last: at(9, 0, 0).toDateString() }), at(9, 10, 31)), null);
  assert.equal(isDue(R({ last: at(8, 0, 0).toDateString() }), at(9, 10, 31)), "time");
  assert.equal(isDue(R({ repeat: "weekdays" }), at(12, 10, 30)), null);
  assert.equal(isDue(R({ on: false }), at(9, 10, 30)), null);
});
test("collectDue: marks last, switches once-reminders off, no double fire", () => {
  const list = [R({ id: "a" }), R({ id: "b", repeat: "once" }), R({ id: "c", time: "12:00" })];
  const now = at(9, 10, 30, 2);
  const r1 = collectDue(list, now);
  assert.deepEqual(r1.fired.map((x) => x.id), ["a", "b"]);
  assert.equal(r1.list[1].on, false);
  assert.equal(r1.list[0].on, true);
  const r2 = collectDue(r1.list, at(9, 10, 30, 3));
  assert.equal(r2.fired.length, 0);
  assert.equal(r2.list, r1.list);
});
test("snooze: rings again after 5 minutes, once", () => {
  const s = snoozed(R({ last: at(9, 0, 0).toDateString() }), at(9, 10, 30).getTime());
  assert.equal(isDue(s, at(9, 10, 34)), null);
  const r = collectDue([s], at(9, 10, 35, 1));
  assert.equal(r.fired.length, 1);
  assert.equal(r.list[0].snooze, 0);
  assert.equal(collectDue(r.list, at(9, 10, 36)).fired.length, 0);
});
test("soonest and until", () => {
  const b = soonest([R({ id: "a", time: "12:00" }), R({ id: "b", time: "11:00" })], at(9, 9, 0));
  assert.equal(b?.r.id, "b");
  const n = at(9, 9, 0).getTime();
  assert.equal(until(at(9, 9, 20), n), "in 20m");
  assert.equal(until(at(9, 11, 5), n), "in 2h 5m");
  assert.equal(until(at(11, 9, 0), n), "in 2d");
});
