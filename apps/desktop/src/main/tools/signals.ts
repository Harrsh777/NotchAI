import { app, shell } from "electron";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ToolArea } from "./types";
import { store } from "../store";
import { allWindows, getNotch } from "../windows";
import { getBilling } from "../billing";
import { recentForWatch } from "./inbox";
import { SYS_PS, TOAST_PS } from "./signals-ps";
import {
  batteryEvent,
  isHotMail,
  isSettingsPage,
  parseLine,
  parseWifi,
  sanitizeSignals,
  SETTINGS_PAGES,
  worthShowing,
  type AppNotification,
  type BatteryState,
  type HotMail,
  type HudEvent,
  type SysSnapshot,
  type WifiState,
} from "../../shared/signals";
import { IMPORTANT_AT } from "../../shared/inbox";
import type { PlanId } from "../../shared/billing";

/**
 * Signals: the notch shows what is happening on the PC. Volume and brightness bars, battery, Wi-Fi, notifications
 * from other apps, important emails and plan changes. Each part runs only while its switch is on in Settings, and
 * everything is read locally; nothing here is sent anywhere.
 */

const cfg = () => sanitizeSignals(store().getSettings().signals);
const notch = () => {
  const w = getNotch();
  return w && !w.isDestroyed() ? w : null;
};
const sendNotch = (channel: string, payload: unknown) => notch()?.webContents.send(`tool:signals:${channel}`, payload);

// ---------------- state ----------------

const snap: SysSnapshot = { battery: null, wifi: { connected: false, ssid: "", signal: 0 }, volume: null, muted: false, brightness: null };
const warned = { low: false, critical: false };
let helperReadyAt = 0;
const recentToasts: AppNotification[] = [];

const push = () => sendNotch("state", snap);

// ---------------- helpers (long-lived PowerShell processes) ----------------

interface Helper {
  child: ChildProcess;
  buf: string;
}
const helpers = new Map<string, Helper>();

async function scriptFile(name: string, body: string): Promise<string> {
  const f = join(app.getPath("userData"), name);
  await writeFile(f, body, "utf8");
  return f;
}

async function startHelper(key: string, file: string, body: string, onLine: (line: string) => void) {
  if (helpers.has(key) || process.platform !== "win32") return;
  const path = await scriptFile(file, body);
  if (helpers.has(key)) return;
  const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  const h: Helper = { child, buf: "" };
  helpers.set(key, h);
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (d: string) => {
    h.buf += d;
    let i: number;
    while ((i = h.buf.indexOf("\n")) >= 0) {
      const line = h.buf.slice(0, i).trim();
      h.buf = h.buf.slice(i + 1);
      if (line) onLine(line);
    }
  });
  child.on("exit", () => {
    if (helpers.get(key) === h) helpers.delete(key);
  });
}

function stopHelper(key: string) {
  const h = helpers.get(key);
  if (!h) return;
  helpers.delete(key);
  try {
    h.child.kill();
  } catch {
    /* already gone */
  }
}

// ---------------- volume, brightness, battery ----------------

function hud(kind: HudEvent["kind"], value: number, muted: boolean) {
  const s = cfg();
  if ((kind === "volume" && !s.volume) || (kind === "brightness" && !s.brightness)) return;
  if (Date.now() < helperReadyAt) return; // the first readings are the starting state, not a change
  const e: HudEvent = { kind, value, muted, at: Date.now() };
  sendNotch("hud", e);
}

function onSysLine(line: string) {
  const l = parseLine(line);
  if (!l) return;
  if (l.k === "vol") {
    const changed = snap.volume !== l.v || snap.muted !== l.m;
    snap.volume = l.v;
    snap.muted = l.m;
    if (changed) hud("volume", l.v, l.m);
  } else if (l.k === "br") {
    const changed = snap.brightness !== l.v;
    snap.brightness = l.v;
    if (changed) hud("brightness", l.v, false);
  } else if (l.k === "nobat") {
    snap.battery = null;
  } else if (l.k === "bat") {
    const next: BatteryState = { percent: l.p, plugged: l.ac, charging: l.chg };
    const prev = snap.battery;
    snap.battery = next;
    if (cfg().battery && Date.now() >= helperReadyAt) {
      const ev = batteryEvent(prev, next, warned);
      if (ev) sendNotch("toast", { kind: "toast", src: "battery", level: ev.kind, title: ev.text, sub: "", at: Date.now() });
    } else batteryEvent(prev, next, warned); // keeps the "already warned" memory right
    push();
  }
}

// ---------------- Wi-Fi ----------------

let wifiTimer: NodeJS.Timeout | undefined;
let wifiBusy = false;
let wifiSeen = false;

function pollWifi() {
  if (wifiBusy || process.platform !== "win32") return;
  wifiBusy = true;
  execFile("netsh", ["wlan", "show", "interfaces"], { windowsHide: true, timeout: 5000 }, (err, out) => {
    wifiBusy = false;
    const next: WifiState = err ? { connected: false, ssid: "", signal: 0 } : parseWifi(String(out));
    const prev = snap.wifi;
    if (prev.connected === next.connected && prev.ssid === next.ssid && Math.abs(prev.signal - next.signal) < 10) return;
    snap.wifi = next;
    push();
    const first = !wifiSeen; // the state at start-up is not news
    wifiSeen = true;
    if (!first && cfg().wifi && (prev.connected !== next.connected || prev.ssid !== next.ssid)) {
      sendNotch("toast", next.connected ? { kind: "toast", src: "wifi", level: "up", title: `Connected to ${next.ssid}`, sub: "", at: Date.now() } : { kind: "toast", src: "wifi", level: "down", title: "Wi-Fi disconnected", sub: "Click to open Wi-Fi settings", at: Date.now() });
    }
  });
}

// ---------------- notifications from other apps ----------------

let toastDenied = false;

function onToastLine(line: string) {
  const l = parseLine(line);
  if (!l) return;
  if (l.k === "denied") {
    toastDenied = true;
    sendNotch("notif-denied", true);
    return;
  }
  if (l.k !== "toast") return;
  const n: AppNotification = { id: l.id, app: l.app || "App", title: l.t, body: l.b, at: l.at };
  if (!worthShowing(n, cfg().mutedApps)) return;
  recentToasts.unshift(n);
  recentToasts.length = Math.min(recentToasts.length, 30);
  sendNotch("toast", { kind: "toast", src: "notif", level: "info", app: n.app, title: n.title || n.app, sub: n.body, at: n.at });
  sendNotch("notifs", recentToasts);
}

// ---------------- important emails ----------------

const MAIL_EVERY_MS = 3 * 60_000;
const hotFile = () => join(app.getPath("userData"), "hot-mail.json");
let hot: HotMail[] = [];
const seenMail = new Set<string>();
let mailTimer: NodeJS.Timeout | undefined;
let mailBusy = false;
let mailSeeded = false;
let hotSave: NodeJS.Timeout | undefined;

async function loadHot() {
  try {
    const j = JSON.parse(await readFile(hotFile(), "utf8")) as { hot?: HotMail[]; seen?: string[] };
    if (Array.isArray(j.hot)) hot = j.hot.filter((m) => typeof m?.id === "string").slice(0, 30);
    if (Array.isArray(j.seen)) for (const id of j.seen.slice(-600)) if (typeof id === "string") seenMail.add(id);
    mailSeeded = seenMail.size > 0;
  } catch {
    /* first run */
  }
}
function saveHot() {
  clearTimeout(hotSave);
  hotSave = setTimeout(() => void writeFile(hotFile(), JSON.stringify({ hot, seen: [...seenMail].slice(-600) })).catch(() => {}), 1000);
}

async function pollMail() {
  if (mailBusy || !cfg().emails) return;
  mailBusy = true;
  try {
    const accounts = await recentForWatch(15);
    if (!accounts.length) return;
    const fresh: HotMail[] = [];
    const stillUnread = new Set<string>();
    for (const acct of accounts) {
      for (const m of acct.mails) {
        if (m.unread) stillUnread.add(m.id);
        if (!isHotMail(m, IMPORTANT_AT)) continue;
        const item: HotMail = {
          id: m.id,
          accountId: m.accountId,
          from: m.from.name || m.from.address,
          subject: m.subject,
          snippet: m.snippet.slice(0, 200),
          at: m.date,
          score: m.score,
          category: m.category,
          reason: m.reasons[0] ?? "",
          needsReply: m.needsReply,
        };
        const known = hot.find((h) => h.id === m.id);
        if (known) Object.assign(known, item);
        else hot.unshift(item);
        if (!seenMail.has(m.id)) fresh.push(item);
      }
      for (const m of acct.mails) seenMail.add(m.id);
    }
    // Mail that has been read (or moved) no longer needs attention.
    const fetched = new Set(accounts.flatMap((a) => a.mails.map((m) => m.id)));
    hot = hot.filter((h) => !fetched.has(h.id) || stillUnread.has(h.id)).sort((a, b) => b.at - a.at).slice(0, 30);
    saveHot();
    sendNotch("hot", hot);
    // The first pass only learns what is already in the inbox; only mail that arrives afterwards is announced.
    if (mailSeeded) {
      for (const m of fresh.filter((x) => Date.now() - x.at < 24 * 3_600_000).slice(0, 2)) {
        sendNotch("toast", { kind: "toast", src: "mail", level: m.needsReply ? "reply" : "info", app: m.from, title: m.subject, sub: m.reason || m.snippet, at: m.at, id: m.id });
      }
    }
    mailSeeded = true;
  } catch {
    /* try again next time */
  } finally {
    mailBusy = false;
  }
}

// ---------------- plan ----------------

let plan: PlanId | null = null;
let planTimer: NodeJS.Timeout | undefined;
let fastUntil = 0;

async function pollPlan(first = false) {
  const b = await getBilling();
  if (b.error) return; // signed out or offline: say nothing, keep the last known plan
  const prev = plan;
  plan = b.plan;
  if (prev === plan) return;
  for (const w of allWindows()) if (!w.isDestroyed()) w.webContents.send("tool:signals:plan", { plan, prev, renewsAt: b.renewsAt ?? null });
  if (!first && prev && cfg().plan) {
    if (plan !== "free" && prev === "free") sendNotch("toast", { kind: "toast", src: "plan", level: "pro", title: `You're on ${plan === "pro" ? "Pro" : "Enterprise"} now`, sub: "Thanks for upgrading. Every Pro feature is unlocked.", at: Date.now() });
    else if (plan === "free" && prev !== "free") sendNotch("toast", { kind: "toast", src: "plan", level: "free", title: "You're on the Free plan", sub: "Your paid plan has ended. Click to renew.", at: Date.now() });
  }
}

function schedulePlan() {
  clearTimeout(planTimer);
  const fast = Date.now() < fastUntil;
  planTimer = setTimeout(() => {
    void pollPlan().finally(schedulePlan);
  }, fast ? 4000 : 90_000);
}

/** Right after the checkout page is opened, look for the upgrade every few seconds for ten minutes. */
export function watchPlanFast() {
  fastUntil = Date.now() + 10 * 60_000;
  schedulePlan();
}

// ---------------- switching parts on and off ----------------

function apply() {
  const s = cfg();
  const wantSys = s.volume || s.brightness || s.battery;
  if (wantSys && !helpers.has("sys")) {
    helperReadyAt = Date.now() + 2500;
    void startHelper("sys", "signals-sys.ps1", SYS_PS, onSysLine);
  } else if (!wantSys) stopHelper("sys");

  if (s.notifications && !helpers.has("toast")) {
    toastDenied = false;
    void startHelper("toast", "signals-toast.ps1", TOAST_PS, onToastLine);
  } else if (!s.notifications) {
    stopHelper("toast");
    recentToasts.length = 0;
  }

  if (s.wifi || s.bluetooth) {
    if (!wifiTimer) {
      pollWifi();
      wifiTimer = setInterval(pollWifi, 8000);
    }
  } else if (wifiTimer) {
    clearInterval(wifiTimer);
    wifiTimer = undefined;
  }

  if (s.emails && !mailTimer) {
    mailTimer = setInterval(() => void pollMail(), MAIL_EVERY_MS);
    setTimeout(() => void pollMail(), 8000);
  } else if (!s.emails && mailTimer) {
    clearInterval(mailTimer);
    mailTimer = undefined;
  }
}

export const area: ToolArea = {
  register(handle) {
    void loadHot().then(() => apply());
    schedulePlan();
    setTimeout(() => void pollPlan(true), 4000);
    store().onChange(() => apply());

    handle("tool:signals:state", () => ({ snap, plan, hot, notifs: recentToasts, notifDenied: toastDenied }));
    /** Opens one Windows Settings page from a fixed list (never an arbitrary link). */
    handle("tool:signals:open-settings", (_e, page: unknown) => {
      if (!isSettingsPage(page)) return false;
      void shell.openExternal(SETTINGS_PAGES[page]);
      return true;
    });
    handle("tool:signals:dismiss-mail", (_e, id: unknown) => {
      if (typeof id !== "string") return false;
      hot = hot.filter((h) => h.id !== id);
      saveHot();
      sendNotch("hot", hot);
      return true;
    });
    handle("tool:signals:clear-notifs", () => {
      recentToasts.length = 0;
      sendNotch("notifs", recentToasts);
      return true;
    });
    /** The Settings "Preview" buttons: show what each part looks like, even if nothing has happened. */
    handle("tool:signals:test", (_e, what: unknown) => {
      const now = Date.now();
      const toast = (src: string, level: string, title: string, sub: string, app?: string) => sendNotch("toast", { kind: "toast", src, level, app, title, sub, at: now });
      if (what === "volume") sendNotch("hud", { kind: "volume", value: snap.volume ?? 60, muted: false, at: now } satisfies HudEvent);
      else if (what === "brightness") sendNotch("hud", { kind: "brightness", value: snap.brightness ?? 70, muted: false, at: now } satisfies HudEvent);
      else if (what === "battery") toast("battery", "low", `Battery ${snap.battery?.percent ?? 20}%. Plug in soon.`, "");
      else if (what === "wifi") toast("wifi", "up", snap.wifi.connected ? `Connected to ${snap.wifi.ssid}` : "Wi-Fi preview", "");
      else if (what === "mail") toast("mail", "reply", "Can you confirm the contract by Friday?", "Needs a reply", "Priya Sharma");
      else if (what === "notif") toast("notif", "info", "Rahul", "Are you free for a call in 10 minutes?", "WhatsApp");
      else if (what === "plan") toast("plan", "pro", "You're on Pro now", "Thanks for upgrading. Every Pro feature is unlocked.");
      else return false;
      return true;
    });
    handle("tool:signals:refresh-plan", async () => {
      await pollPlan();
      return plan;
    });
  },
};

app.on("will-quit", () => {
  for (const k of [...helpers.keys()]) stopHelper(k);
  clearInterval(wifiTimer);
  clearInterval(mailTimer);
  clearTimeout(planTimer);
});
