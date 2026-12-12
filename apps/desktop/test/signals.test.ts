import { test } from "node:test";
import assert from "node:assert/strict";
import { batteryEvent, isHotMail, isSettingsPage, parseLine, parseWifi, sanitizeSignals, shortAgo, worthShowing, DEFAULT_SIGNALS } from "../src/shared/signals";

const bat = (percent: number, plugged = false) => ({ percent, plugged, charging: plugged });

test("settings are sanitised and default to notifications off", () => {
  assert.equal(DEFAULT_SIGNALS.notifications, false);
  const s = sanitizeSignals({ volume: "yes" as never, mutedApps: [" Netflix ", "netflix", 5 as never, ""] });
  assert.equal(s.volume, true);
  assert.deepEqual(s.mutedApps, ["netflix"]);
  assert.equal(sanitizeSignals(undefined).emails, true);
});

test("battery: 20% and 10% warn once each, plugging in resets, plug and unplug are announced", () => {
  const w = { low: false, critical: false };
  assert.equal(batteryEvent(bat(30), bat(25), w), null);
  assert.equal(batteryEvent(bat(25), bat(20), w)?.kind, "low");
  assert.equal(batteryEvent(bat(20), bat(19), w), null);
  assert.equal(batteryEvent(bat(19), bat(10), w)?.kind, "critical");
  assert.equal(batteryEvent(bat(10), bat(9), w), null);
  assert.equal(batteryEvent(bat(9), bat(9, true), w)?.kind, "plugged");
  assert.equal(batteryEvent(bat(9, true), bat(9), w)?.kind, "critical", "warns again after a charge");
  assert.equal(batteryEvent(bat(99, true), bat(100, true), { low: false, critical: false })?.kind, "full");
  assert.equal(batteryEvent(bat(50, true), bat(50), { low: false, critical: false })?.kind, "unplugged");
});

test("wifi output is parsed", () => {
  const on = "    Name : Wi-Fi\n    State                  : connected\n    SSID                   : Harsh JioFiber 4G\n    BSSID                  : 8c:a3\n    Signal                 : 87%\n";
  assert.deepEqual(parseWifi(on), { connected: true, ssid: "Harsh JioFiber 4G", signal: 87 });
  assert.equal(parseWifi("    State : disconnected\n").connected, false);
  assert.equal(parseWifi("The Wireless AutoConfig Service (wlansvc) is not running.").connected, false);
});

test("only known Windows settings pages can be opened", () => {
  assert.equal(isSettingsPage("wifi"), true);
  assert.equal(isSettingsPage("bluetooth"), true);
  assert.equal(isSettingsPage("calc.exe"), false);
  assert.equal(isSettingsPage("__proto__"), false);
  assert.equal(isSettingsPage("toString"), false);
});

test("notifications: own app and Windows noise are skipped, muted apps too", () => {
  assert.equal(worthShowing({ app: "WhatsApp", title: "Rahul", body: "hi" }, []), true);
  assert.equal(worthShowing({ app: "NotchAI", title: "Time for a break", body: "" }, []), false);
  assert.equal(worthShowing({ app: "Windows Security", title: "x", body: "" }, []), false);
  assert.equal(worthShowing({ app: "Netflix", title: "New episode", body: "" }, ["netflix"]), false);
  assert.equal(worthShowing({ app: "WhatsApp", title: "", body: "" }, []), false);
});

test("hot mail is unread, scored high and not a promotion", () => {
  assert.equal(isHotMail({ unread: true, score: 80, category: "reply" }, 60), true);
  assert.equal(isHotMail({ unread: false, score: 80, category: "reply" }, 60), false);
  assert.equal(isHotMail({ unread: true, score: 59, category: "reply" }, 60), false);
  assert.equal(isHotMail({ unread: true, score: 90, category: "promo" }, 60), false);
});

test("helper lines are validated", () => {
  assert.deepEqual(parseLine('{"k":"vol","v":98.4,"m":false}'), { k: "vol", v: 98, m: false });
  assert.deepEqual(parseLine('{"k":"vol","v":250,"m":true}'), { k: "vol", v: 100, m: true });
  assert.equal(parseLine('{"k":"vol","v":"x"}'), null);
  assert.equal(parseLine("garbage"), null);
  assert.deepEqual(parseLine('{"k":"bat","p":87,"ac":true,"chg":true}'), { k: "bat", p: 87, ac: true, chg: true });
  assert.equal(parseLine('{"k":"toast","id":"5","app":"WhatsApp","t":"Rahul","b":"hi","at":1}')?.k, "toast");
  assert.equal(shortAgo(30_000), "now");
  assert.equal(shortAgo(5 * 60_000), "5m");
  assert.equal(shortAgo(3 * 3_600_000), "3h");
});
