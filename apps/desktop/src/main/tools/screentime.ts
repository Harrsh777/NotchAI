import { app, Notification, powerMonitor } from "electron";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ToolArea } from "./types";
import { getNotch } from "../windows";
import {
  addTime,
  dayKey,
  dayTotal,
  fmtLimit,
  appName,
  cleanTab,
  DEFAULT_CONFIG,
  elapsedSeconds,
  isAway,
  isBrowser,
  lastDays,
  MAX_IGNORED,
  prune,
  removeApp,
  sanitizeConfig,
  sanitizeData,
  serialize,
  stripTitles,
  type ScreenConfig,
  type ScreenData,
} from "../../shared/screentime";
import { parseSample } from "./screentime-parse";

/**
 * Screen time. While it is on, a small PowerShell helper reports which window has the focus every 2 seconds
 * (program name and window title). Time is added to that program for the day, and for browsers to the tab (its
 * title). Nothing is counted while you are idle, the screen is locked or the PC sleeps. Everything is stored in
 * one file on this PC and never sent anywhere. Off until the user turns it on.
 */

const POLL_MS = 2000;
const SAVE_MS = 30_000;
const FILE = () => join(app.getPath("userData"), "screentime.json");

// Reads the foreground window. Output is one line per poll: pid|base64(process)|base64(description)|base64(title)|base64(path).
const FOCUS_PS = String.raw`
$ErrorActionPreference='SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class NotchWin{
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static string Read(out int pid){
    pid = 0;
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero) return null;
    GetWindowThreadProcessId(h, out pid);
    var sb = new StringBuilder(512);
    GetWindowText(h, sb, 512);
    return sb.ToString();
  }
}
'@
function B($s){[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$s))}
$desc=@{}
while($true){
  $wp=0
  $t=[NotchWin]::Read([ref]$wp)
  if($t -ne $null -and $wp -gt 0){
    $p=Get-Process -Id $wp -ErrorAction SilentlyContinue
    if($p){
      $n=$p.ProcessName
      if(-not $desc.ContainsKey($n)){
        $d='';$f=''
        try{$d=$p.MainModule.FileVersionInfo.FileDescription;$f=$p.MainModule.FileName}catch{}
        $desc[$n]=@($d,$f)
      }
      [Console]::Out.WriteLine("$wp|$(B $n)|$(B $desc[$n][0])|$(B $t)|$(B $desc[$n][1])")
      [Console]::Out.Flush()
    }
  }
  Start-Sleep -Milliseconds ${POLL_MS}
}
`;

/** program name -> file path, so the tile can show real icons (kept across restarts). */
let paths: Record<string, string> = {};
const icons = new Map<string, string>();
let alertedDay = "";

let config: ScreenConfig = { ...DEFAULT_CONFIG };
let data: ScreenData = { v: 1, days: {} };
let dirty = false;
let lastAt = 0;
let away = false; // screen locked or PC asleep
let current: { app: string; tab: string | null } | null = null;
let child: ChildProcess | undefined;
let restart: NodeJS.Timeout | undefined;
let saveTimer: NodeJS.Timeout | undefined;

// ---------------- storage ----------------

function load() {
  const f = FILE();
  if (!existsSync(f)) return;
  try {
    const j = JSON.parse(readFileSync(f, "utf8")) as { config?: unknown; data?: unknown; paths?: unknown; alertedDay?: unknown };
    config = sanitizeConfig(j.config);
    data = sanitizeData(j.data);
    if (j.paths && typeof j.paths === "object") for (const [k, v] of Object.entries(j.paths as Record<string, unknown>)) if (typeof v === "string" && v.length < 520) paths[k] = v;
    if (typeof j.alertedDay === "string") alertedDay = j.alertedDay;
  } catch {
    // Unreadable file: keep it aside instead of overwriting it, then start fresh.
    try {
      renameSync(f, `${f}.bad`);
    } catch {
      /* ignore */
    }
  }
}

function saveNow() {
  if (!dirty) return;
  try {
    prune(data, Date.now());
    const tmp = `${FILE()}.tmp`;
    writeFileSync(tmp, `{"config":${JSON.stringify(config)},"paths":${JSON.stringify(paths)},"alertedDay":${JSON.stringify(alertedDay)},"data":${serialize(data)}}`, "utf8");
    renameSync(tmp, FILE());
    dirty = false;
  } catch {
    /* disk full / locked: try again at the next save */
  }
}

const touch = () => {
  dirty = true;
};

// ---------------- recording ----------------

function onLine(line: string) {
  const s = parseSample(line);
  const now = Date.now();
  const sec = elapsedSeconds(lastAt, now, POLL_MS * 5);
  lastAt = now;
  if (!s || !config.on || away) {
    current = null;
    return;
  }
  if (s.pid === process.pid || isAway(s.proc)) {
    current = null;
    return;
  }
  if (powerMonitor.getSystemIdleTime() >= config.idleMin * 60) {
    current = null;
    return;
  }
  const name = appName(s.proc, s.desc, s.title);
  if (config.ignored.includes(name)) {
    current = null;
    return;
  }
  const tab = config.titles && isBrowser(s.proc) ? cleanTab(s.title) : null;
  current = { app: name, tab };
  if (s.path && s.proc.toLowerCase() !== "applicationframehost" && paths[name] !== s.path && Object.keys(paths).length < 500) {
    paths[name] = s.path;
    icons.delete(name);
    touch();
  }
  if (sec > 0) {
    addTime(data, name, tab, sec, now);
    touch();
    checkLimit(now);
  }
}

/** Once a day, when the day's total reaches the limit: a heads-up in the notch and/or a Windows notification. */
function checkLimit(now: number) {
  if (!config.limitMin) return;
  const day = dayKey(now);
  if (alertedDay === day || dayTotal(data.days, day) < config.limitMin * 60) return;
  alertedDay = day;
  touch();
  const title = `You've reached your ${fmtLimit(config.limitMin)} screen time limit`;
  const sub = "That's your limit for today.";
  const w = getNotch();
  if (config.alertNotch && w) w.webContents.send("tool:pulse:peek", { kind: "toast", src: "screentime", level: "info", title, sub, at: now });
  if (config.alertNotify && Notification.isSupported()) new Notification({ title, body: sub, silent: false }).show();
}

function startHelper() {
  if (child || process.platform !== "win32" || !config.on) return;
  const path = join(app.getPath("userData"), "screentime.ps1");
  void writeFile(path, FOCUS_PS, "utf8").then(() => {
    if (child || !config.on) return;
    const c = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    child = c;
    lastAt = Date.now();
    let buf = "";
    c.stdout?.setEncoding("utf8");
    c.stdout?.on("data", (d: string) => {
      buf += d;
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) onLine(line);
      }
    });
    c.on("exit", () => {
      if (child === c) child = undefined;
      current = null;
      // If it died on its own while tracking is on, bring it back.
      if (config.on) restart = setTimeout(startHelper, 5000);
    });
  });
}

function stopHelper() {
  clearTimeout(restart);
  current = null;
  const c = child;
  child = undefined;
  try {
    c?.kill();
  } catch {
    /* already gone */
  }
}

function apply() {
  if (config.on) startHelper();
  else stopHelper();
}

// ---------------- the tile's view of it ----------------

function snapshot(days: number) {
  const n = Math.min(Math.max(Math.floor(days) || 1, 1), 90);
  const keys = lastDays(n);
  const out: ScreenData["days"] = {};
  for (const k of keys) if (data.days[k]) out[k] = data.days[k];
  return { config, supported: process.platform === "win32", running: !!child && !away, current, keys, days: out };
}

export const area: ToolArea = {
  register(handle) {
    load();
    apply();
    saveTimer = setInterval(saveNow, SAVE_MS);
    saveTimer.unref();

    powerMonitor.on("lock-screen", () => (away = true));
    powerMonitor.on("suspend", () => (away = true));
    powerMonitor.on("unlock-screen", () => {
      away = false;
      lastAt = Date.now();
    });
    powerMonitor.on("resume", () => {
      away = false;
      lastAt = Date.now();
    });

    /** Real program icons as data URLs, for the names asked for (those with a known file). */
    handle("tool:screentime:icons", async (_e, names: unknown) => {
      const out: Record<string, string> = {};
      if (!Array.isArray(names)) return out;
      for (const n of names.slice(0, 40)) {
        if (typeof n !== "string") continue;
        let url = icons.get(n);
        if (!url && paths[n]) {
          try {
            url = (await app.getFileIcon(paths[n], { size: "large" })).toDataURL();
            icons.set(n, url);
          } catch {
            /* no icon: the tile draws a letter */
          }
        }
        if (url) out[n] = url;
      }
      return out;
    });

    handle("tool:screentime:get", (_e, days: unknown) => snapshot(typeof days === "number" ? days : 1));

    handle("tool:screentime:config", (_e, patch: unknown) => {
      const p = (patch && typeof patch === "object" ? patch : {}) as Partial<ScreenConfig>;
      const next = sanitizeConfig({ ...config, ...(typeof p.on === "boolean" ? { on: p.on } : {}), ...(typeof p.titles === "boolean" ? { titles: p.titles } : {}), ...(p.idleMin !== undefined ? { idleMin: p.idleMin } : {}), ...(p.limitMin !== undefined ? { limitMin: p.limitMin } : {}), ...(typeof p.alertNotch === "boolean" ? { alertNotch: p.alertNotch } : {}), ...(typeof p.alertNotify === "boolean" ? { alertNotify: p.alertNotify } : {}) });
      if (next.limitMin !== config.limitMin) alertedDay = ""; // a new limit can be reached (and announced) again today
      if (config.titles && !next.titles) stripTitles(data); // turning titles off forgets the ones already kept
      config = next;
      touch();
      saveNow();
      apply();
      return snapshot(1).config;
    });

    /** Stop tracking one app and forget what was recorded for it. */
    handle("tool:screentime:ignore", (_e, name: unknown) => {
      if (typeof name !== "string" || !name || name.length > 120) return false;
      if (!config.ignored.includes(name) && config.ignored.length < MAX_IGNORED) config = { ...config, ignored: [...config.ignored, name] };
      removeApp(data, name);
      touch();
      saveNow();
      return true;
    });
    handle("tool:screentime:unignore", (_e, name: unknown) => {
      if (typeof name !== "string") return false;
      config = { ...config, ignored: config.ignored.filter((x) => x !== name) };
      touch();
      saveNow();
      return true;
    });

    handle("tool:screentime:clear", () => {
      data = { v: 1, days: {} };
      touch();
      saveNow();
      return true;
    });
  },
};

app.on("will-quit", () => {
  clearInterval(saveTimer);
  stopHelper();
  saveNow();
});
