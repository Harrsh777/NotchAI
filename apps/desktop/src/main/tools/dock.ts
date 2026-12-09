import { app, BrowserWindow, Menu, screen, shell } from "electron";
import { execFile, spawn } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { store } from "../store";
import { DOCK_STYLES } from "../../shared/types";
import type { ToolArea } from "./types";

/**
 * macOS-style dock. While it is on, the Windows taskbar is set to auto-hide (so it effectively goes away) and a
 * floating dock at the bottom of the screen shows pinned + running apps. Turning it off restores the taskbar's
 * previous state. The previous state is also kept on disk so a crash can't leave the taskbar hidden for good.
 */

export interface DockApp {
  key: string;
  path: string;
  name: string;
  icon: string; // data URL
  running: boolean;
  pinned: boolean;
  /** window handle of a running window, as a string (it can exceed 2^31) */
  hwnd?: string;
}

const MARGIN = 8;
/** Window height for an icon size: room for the magnified icons, the pill and the tooltip. */
const dockH = () => Math.round(sizeSetting() * 2.1) + 64;

let win: BrowserWindow | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;
let lastJson = "";

const markerFile = () => join(app.getPath("userData"), "taskbar-state.json");

/* ---------- Windows taskbar auto-hide ---------- */

const APPBAR_CS = `
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class AB {
  [StructLayout(LayoutKind.Sequential)] public struct APPBARDATA { public int cbSize; public IntPtr hWnd; public uint uCallbackMessage; public uint uEdge; public int l,t,r,b; public IntPtr lParam; }
  [DllImport("shell32.dll")] static extern UIntPtr SHAppBarMessage(uint msg, ref APPBARDATA d);
  public static int Get(){ var d=new APPBARDATA(); d.cbSize=Marshal.SizeOf(d); return (int)SHAppBarMessage(4,ref d).ToUInt32(); }
  public static void Set(int s){ var d=new APPBARDATA(); d.cbSize=Marshal.SizeOf(d); d.lParam=(IntPtr)s; SHAppBarMessage(10,ref d); }
}
'@
`;

function ps(script: string, timeout = 8000): Promise<string> {
  return new Promise((resolve) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, timeout, maxBuffer: 4_000_000 }, (_e, out) => resolve(out ?? ""));
  });
}

async function hideTaskbar() {
  if (process.platform !== "win32") return;
  // ABM_GETSTATE bit 0 = auto-hide, bit 1 = always-on-top. Remember the original once.
  if (!existsSync(markerFile())) {
    const cur = Number((await ps(`${APPBAR_CS}[AB]::Get()`)).trim());
    writeFileSync(markerFile(), JSON.stringify({ state: Number.isFinite(cur) ? cur : 2 }));
  }
  await ps(`${APPBAR_CS}$s=[AB]::Get(); [AB]::Set($s -bor 1)`);
}

async function restoreTaskbar() {
  if (process.platform !== "win32" || !existsSync(markerFile())) return;
  let state = 2;
  try {
    state = Number(JSON.parse(readFileSync(markerFile(), "utf8")).state);
  } catch {
    /* default: visible, always on top */
  }
  await ps(`${APPBAR_CS}[AB]::Set(${Number.isFinite(state) ? state & 3 : 2})`);
  try {
    unlinkSync(markerFile());
  } catch {
    /* already gone */
  }
}

/** Synchronous version for app quit: the process may exit before an async call finishes. */
function restoreTaskbarSync() {
  if (process.platform !== "win32" || !existsSync(markerFile())) return;
  let state = 2;
  try {
    state = Number(JSON.parse(readFileSync(markerFile(), "utf8")).state);
  } catch {
    /* default */
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `${APPBAR_CS}[AB]::Set(${Number.isFinite(state) ? state & 3 : 2})`], { windowsHide: true, timeout: 6000 });
    unlinkSync(markerFile());
  } catch {
    /* best effort */
  }
}

/* ---------- apps ---------- */

export interface Pin {
  k: "lnk" | "aumid";
  id: string;
  name: string;
  target: string;
}

const helperPath = () => {
  const packaged = join(process.resourcesPath, "dock-helper.ps1");
  return app.isPackaged && existsSync(packaged) ? packaged : join(app.getAppPath(), "resources", "dock-helper.ps1");
};

function helper(mode: string, arg = "", timeout = 15_000): Promise<string> {
  return new Promise((resolve) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", helperPath(), "-Mode", mode, ...(arg ? ["-Arg", arg] : [])], { windowsHide: true, timeout, maxBuffer: 20_000_000 }, (_e, out) =>
      resolve(out ?? ""),
    );
  });
}

const LIST_PS = `Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | ForEach-Object { try { [pscustomobject]@{ id=$_.Id; name=$_.ProcessName; path=$_.Path; title=$_.MainWindowTitle; hwnd=[string]$_.MainWindowHandle } } catch {} } | ConvertTo-Json -Compress`;

interface Proc {
  id: number;
  name: string;
  path: string | null;
  title: string;
  hwnd: string;
}

const HIDE_NAMES = new Set(["msedgewebview2", "electron", "textinputhost", "systemsettings", "shellexperiencehost", "searchhost", "startmenuexperiencehost", "lockapp"]);

/** The apps pinned to the Windows taskbar, in taskbar order. Re-read now and then (they rarely change). */
let pinsCache: { at: number; pins: Pin[] } = { at: 0, pins: [] };
async function readPins(): Promise<Pin[]> {
  if (Date.now() - pinsCache.at < 20_000 && pinsCache.pins.length) return pinsCache.pins;
  try {
    const raw = (await helper("pins")).trim();
    const j = raw ? JSON.parse(raw) : [];
    const pins = (Array.isArray(j) ? j : [j]).filter((p) => p && typeof p.id === "string" && (p.k === "lnk" || p.k === "aumid")) as Pin[];
    pinsCache = { at: Date.now(), pins };
  } catch {
    pinsCache = { at: Date.now(), pins: pinsCache.pins };
  }
  return pinsCache.pins;
}

const prettyName = (p: string) => {
  const b = basename(p).replace(/\.exe$/i, "");
  return b.charAt(0).toUpperCase() + b.slice(1);
};

/** Icons come from the Windows shell at 128 px, so they stay sharp when the dock magnifies them. */
const iconCache = new Map<string, string>();
async function loadIcons(wanted: { key: string; parse: string }[]) {
  const missing = wanted.filter((w) => !iconCache.has(w.key));
  if (!missing.length) return;
  const file = join(app.getPath("temp"), `notchai-dock-icons-${process.pid}.json`);
  try {
    writeFileSync(file, JSON.stringify(missing));
    const raw = (await helper("icons", file, 30_000)).trim();
    const map = (raw ? JSON.parse(raw) : {}) as Record<string, string>;
    for (const m of missing) {
      const b64 = map[m.key];
      if (b64) iconCache.set(m.key, `data:image/png;base64,${b64}`);
      else if (/\.(exe|lnk)$/i.test(m.parse)) {
        // Fallback: Electron's own (smaller) icon.
        try {
          iconCache.set(m.key, (await app.getFileIcon(m.parse, { size: "large" })).toDataURL());
        } catch {
          iconCache.set(m.key, "");
        }
      }
    }
  } catch {
    /* try again next time */
  } finally {
    try {
      unlinkSync(file);
    } catch {
      /* gone */
    }
  }
}

type Launch = { kind: "lnk" | "exe" | "aumid"; id: string };
let apps: (DockApp & { launch: Launch; folder?: string; pid?: number })[] = [];

const winDir = () => process.env.WINDIR ?? "C:\\Windows";

async function snapshot() {
  let procs: Proc[] = [];
  try {
    const raw = (await ps(LIST_PS)).trim();
    if (raw) {
      const j = JSON.parse(raw);
      procs = (Array.isArray(j) ? j : [j]) as Proc[];
    }
  } catch {
    /* pinned apps only */
  }
  const real = procs.filter((p) => p.path && p.id !== process.pid && !HIDE_NAMES.has(p.name.toLowerCase()) && p.name.toLowerCase() !== "applicationframehost");
  const frames = procs.filter((p) => p.name.toLowerCase() === "applicationframehost");
  const used = new Set<Proc>();

  const pins = await readPins();
  const entries: typeof apps = [];
  for (const p of pins) {
    let match: Proc | undefined;
    if (p.k === "lnk") {
      const target = (p.target || (/explorer/i.test(p.name) ? join(winDir(), "explorer.exe") : "")).toLowerCase();
      if (target) match = real.find((r) => r.path!.toLowerCase() === target);
    } else {
      const pkg = p.id.split("_")[0].toLowerCase();
      match = real.find((r) => r.path!.toLowerCase().includes(`\\windowsapps\\${pkg}_`)) ?? frames.find((f) => f.title.toLowerCase() === p.name.toLowerCase());
    }
    if (match) used.add(match);
    entries.push({
      key: `pin:${p.id}`,
      path: p.target || p.id,
      name: p.name,
      icon: "",
      running: !!match,
      pinned: true,
      hwnd: match?.hwnd,
      // Only a real app process can be force-quit; an ApplicationFrameHost frame is shared by every Store app.
      pid: match && !frames.includes(match) ? match.id : undefined,
      launch: p.k === "lnk" ? { kind: "lnk", id: p.id } : { kind: "aumid", id: p.id },
      folder: p.target || undefined,
    });
  }
  // Other running apps, after a divider (like the macOS dock's recent apps).
  const seen = new Set<string>();
  for (const r of real) {
    if (used.has(r)) continue;
    const key = r.path!.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ key: `run:${key}`, path: r.path!, name: prettyName(r.path!), icon: "", running: true, pinned: false, hwnd: r.hwnd, pid: r.id, launch: { kind: "exe", id: r.path! }, folder: r.path! });
  }

  await loadIcons(entries.map((e) => ({ key: e.key, parse: e.launch.kind === "aumid" ? `shell:AppsFolder\\${e.launch.id}` : e.launch.id })));
  for (const e of entries) e.icon = iconCache.get(e.key) ?? "";
  return entries;
}

const view = (a: typeof apps): DockApp[] => a.map(({ launch: _l, folder: _f, pid: _p, ...rest }) => rest);

async function refresh(force = false) {
  if (busy || !win) return;
  busy = true;
  try {
    apps = await snapshot();
    const json = JSON.stringify(view(apps));
    if (force || json !== lastJson) {
      lastJson = json;
      sendState();
    }
  } finally {
    busy = false;
  }
}

const sizeSetting = () => Math.min(72, Math.max(32, Math.round(store().getSettings().dockSize || 44)));

const styleSetting = (): string => {
  const v = store().getSettings().dockStyle;
  return (DOCK_STYLES as string[]).includes(v) ? v : "snow";
};

function sendState() {
  if (win && !win.isDestroyed()) win.webContents.send("tool:dock:state", { apps: view(apps), size: sizeSetting(), style: styleSetting() });
}

function launch(l: Launch) {
  try {
    if (l.kind === "lnk") void shell.openPath(l.id);
    else if (l.kind === "aumid") spawn("explorer.exe", [`shell:AppsFolder\\${l.id}`], { detached: true, stdio: "ignore" }).unref();
    else if (existsSync(l.id)) spawn(l.id, [], { detached: true, stdio: "ignore" }).unref();
  } catch {
    /* nothing to do */
  }
}

function byKey(key: unknown) {
  return typeof key === "string" ? apps.find((a) => a.key === key) : undefined;
}

function open(a: (typeof apps)[number], forceNew = false) {
  if (a.hwnd && !forceNew) void helper("focus", a.hwnd);
  else launch(a.launch);
}

/** End the app's whole process tree (apps that hide to the tray ignore a normal close). */
function forceQuit(a: (typeof apps)[number]) {
  if (!a.pid || a.pid === process.pid) return;
  execFile("taskkill.exe", ["/PID", String(a.pid), "/T", "/F"], { windowsHide: true }, () => void refresh(true));
}

function showMenu(a: (typeof apps)[number]) {
  const items: Electron.MenuItemConstructorOptions[] = [
    { label: a.running ? "Show" : "Open", click: () => open(a) },
    { label: "New window", click: () => open(a, true), visible: a.running },
    { type: "separator" },
    { label: "Show in folder", click: () => a.folder && shell.showItemInFolder(a.folder), visible: !!a.folder },
    { label: "Quit", click: () => a.hwnd && void helper("close", a.hwnd), visible: !!a.hwnd },
    { label: "Force quit", click: () => forceQuit(a), visible: !!a.pid },
  ];
  Menu.buildFromTemplate(items).popup({ window: win ?? undefined });
}

/* ---------- window ---------- */

let baseWidth = 480;
function place(width = baseWidth) {
  if (!win || win.isDestroyed()) return;
  baseWidth = width;
  const d = screen.getPrimaryDisplay();
  // Magnified icons make the pill wider than its resting width, so the window gets some slack.
  const w = Math.min(Math.max(160, Math.round(width + sizeSetting() * 2.4)), d.bounds.width - 20);
  const h = dockH();
  win.setBounds({ x: Math.round(d.bounds.x + (d.bounds.width - w) / 2), y: d.bounds.y + d.bounds.height - h - MARGIN, width: w, height: h });
}

function createDock() {
  win = new BrowserWindow({
    width: 480,
    height: dockH(),
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    focusable: false,
    title: "NotchAI Dock",
    webPreferences: { preload: join(__dirname, "../preload/index.js"), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.setAlwaysOnTop(true, "floating");
  win.setContentProtection(store().getSettings().hideFromCapture);
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  place();
  const dev = process.env.ELECTRON_RENDERER_URL;
  if (dev) win.loadURL(`${dev}/dock.html`);
  else win.loadFile(join(__dirname, "../renderer/dock.html"));
  win.once("ready-to-show", () => win?.showInactive());
  win.webContents.once("did-finish-load", () => void refresh(true));
  screen.on("display-metrics-changed", onDisplay);
  win.on("closed", () => {
    win = null;
  });
}

const onDisplay = () => setTimeout(() => place(), 250);

/** The icon size changed in Settings. */
export function dockConfigChanged() {
  if (!win) return;
  place();
  sendState();
}

let enabled = false;

export async function setDockEnabled(on: boolean) {
  if (on === enabled) return;
  enabled = on;
  if (on) {
    await hideTaskbar();
    if (!enabled) return restoreTaskbar();
    createDock();
    timer = setInterval(() => void refresh(), 2500);
  } else {
    if (timer) clearInterval(timer);
    timer = null;
    screen.off("display-metrics-changed", onDisplay);
    win?.destroy();
    win = null;
    lastJson = "";
    await restoreTaskbar();
  }
}

/** On quit / crash recovery: never leave the user's taskbar hidden. */
export function dockShutdown() {
  if (timer) clearInterval(timer);
  win?.destroy();
  restoreTaskbarSync();
}

/** Start-up: if a previous run died with the dock on and the setting is now off, bring the taskbar back. */
export function dockRecover(wanted: boolean) {
  if (!wanted && existsSync(markerFile())) void restoreTaskbar();
}

export const area: ToolArea = {
  register(handle) {
    handle("tool:dock:size", (_e, w: unknown) => {
      if (typeof w === "number" && Number.isFinite(w)) place(w);
    });
    handle("tool:dock:ready", () => void refresh(true));
    handle("tool:dock:open", (_e, key: unknown) => {
      const a = byKey(key);
      if (a) open(a);
    });
    handle("tool:dock:menu", (_e, key: unknown) => {
      const a = byKey(key);
      if (a) showMenu(a);
    });
  },
};
