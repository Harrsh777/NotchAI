import { app, BrowserWindow, Menu, screen, shell } from "electron";
import { execFile, spawn } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { store } from "../store";
import type { ToolArea } from "./types";

/**
 * macOS-style dock. While it is on, the Windows taskbar is set to auto-hide (so it effectively goes away) and a
 * floating dock at the bottom of the screen shows pinned + running apps. Turning it off restores the taskbar's
 * previous state. The previous state is also kept on disk so a crash can't leave the taskbar hidden for good.
 */

export interface DockApp {
  path: string;
  name: string;
  icon: string; // data URL
  running: boolean;
  pinned: boolean;
  /** window handle of a running window, as a string (it can exceed 2^31) */
  hwnd?: string;
}

const DOCK_H = 104;
const MARGIN = 6;

let win: BrowserWindow | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;
let lastJson = "";

const iconCache = new Map<string, string>();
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

const LIST_PS = `Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | ForEach-Object { try { [pscustomobject]@{ id=$_.Id; name=$_.ProcessName; path=$_.Path; title=$_.MainWindowTitle; hwnd=[string]$_.MainWindowHandle } } catch {} } | ConvertTo-Json -Compress`;

interface Proc {
  id: number;
  name: string;
  path: string | null;
  title: string;
  hwnd: string;
}

const HIDE_NAMES = new Set(["applicationframehost", "textinputhost", "systemsettings", "shellexperiencehost", "searchhost", "startmenuexperiencehost"]);

function defaultPins(): string[] {
  const win = process.env.WINDIR ?? "C:\\Windows";
  const pf = process.env["ProgramFiles"] ?? "C:\\Program Files";
  const pf86 = process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
  return [
    join(win, "explorer.exe"),
    join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
    join(pf, "Google", "Chrome", "Application", "chrome.exe"),
    join(pf, "Mozilla Firefox", "firefox.exe"),
    join(win, "System32", "notepad.exe"),
    join(win, "System32", "calc.exe"),
  ].filter((p) => existsSync(p));
}

const pins = (): string[] => {
  const p = store().getSettings().dockPinned;
  return p && p.length ? p : defaultPins();
};

const prettyName = (p: string) => {
  const b = basename(p).replace(/\.exe$/i, "");
  return b.charAt(0).toUpperCase() + b.slice(1);
};

async function iconFor(path: string): Promise<string> {
  const hit = iconCache.get(path);
  if (hit) return hit;
  let url = "";
  try {
    url = (await app.getFileIcon(path, { size: "large" })).toDataURL();
  } catch {
    /* no icon */
  }
  iconCache.set(path, url);
  return url;
}

async function snapshot(): Promise<DockApp[]> {
  let procs: Proc[] = [];
  try {
    const raw = (await ps(LIST_PS)).trim();
    if (raw) {
      const j = JSON.parse(raw);
      procs = (Array.isArray(j) ? j : [j]) as Proc[];
    }
  } catch {
    /* keep going with pinned apps only */
  }
  const running = new Map<string, Proc>();
  for (const p of procs) {
    if (!p.path || p.id === process.pid || HIDE_NAMES.has(p.name.toLowerCase())) continue;
    const key = p.path.toLowerCase();
    if (!running.has(key)) running.set(key, p);
  }
  const pinned = pins();
  const out: DockApp[] = [];
  const seen = new Set<string>();
  for (const path of pinned) {
    const key = path.toLowerCase();
    seen.add(key);
    const r = running.get(key);
    out.push({ path, name: prettyName(path), icon: await iconFor(path), running: !!r, pinned: true, hwnd: r?.hwnd });
  }
  for (const [key, r] of running) {
    if (seen.has(key)) continue;
    out.push({ path: r.path!, name: prettyName(r.path!), icon: await iconFor(r.path!), running: true, pinned: false, hwnd: r.hwnd });
  }
  return out;
}

async function refresh(force = false) {
  if (busy || !win) return;
  busy = true;
  try {
    const apps = await snapshot();
    const json = JSON.stringify(apps);
    if (force || json !== lastJson) {
      lastJson = json;
      if (win && !win.isDestroyed()) win.webContents.send("tool:dock:apps", apps);
    }
  } finally {
    busy = false;
  }
}

function focusWindow(hwnd: string) {
  if (!/^\d{1,20}$/.test(hwnd)) return;
  const script = `Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h,int c); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);' -Name W -Namespace N; $h=[IntPtr]${hwnd}; if([N.W]::IsIconic($h)){[void][N.W]::ShowWindowAsync($h,9)}; [void][N.W]::SetForegroundWindow($h)`;
  void ps(script);
}

function launch(path: string) {
  if (!existsSync(path)) return;
  if (/explorer\.exe$/i.test(path)) {
    void shell.openPath(process.env.USERPROFILE ?? "C:\\");
    return;
  }
  try {
    spawn(path, [], { detached: true, stdio: "ignore", windowsHide: false }).unref();
  } catch {
    void shell.openPath(path);
  }
}

function setPins(list: string[]) {
  store().updateSettings({ dockPinned: list });
  void refresh(true);
}

/** The path must be one the dock itself listed; the renderer can't make us launch or pin arbitrary files. */
const isKnown = (path: unknown): path is string => typeof path === "string" && lastJson.includes(JSON.stringify(path).slice(1, -1));

function showMenu(path: string, hwnd: string | undefined, pinned: boolean) {
  const items: Electron.MenuItemConstructorOptions[] = [
    { label: "Open", click: () => (hwnd ? focusWindow(hwnd) : launch(path)) },
    { label: "Open new window", click: () => launch(path), visible: !!hwnd },
    { type: "separator" },
    pinned
      ? { label: "Remove from Dock", click: () => setPins(pins().filter((p) => p.toLowerCase() !== path.toLowerCase())) }
      : { label: "Keep in Dock", click: () => setPins([...pins(), path]) },
    { label: "Show in folder", click: () => shell.showItemInFolder(path) },
  ];
  Menu.buildFromTemplate(items).popup({ window: win ?? undefined });
}

/* ---------- window ---------- */

function place(width: number) {
  if (!win || win.isDestroyed()) return;
  const d = screen.getPrimaryDisplay();
  const w = Math.min(Math.max(120, Math.round(width)), d.bounds.width - 40);
  win.setBounds({
    x: Math.round(d.bounds.x + (d.bounds.width - w) / 2),
    y: d.bounds.y + d.bounds.height - DOCK_H - MARGIN,
    width: w,
    height: DOCK_H,
  });
}

function createDock() {
  win = new BrowserWindow({
    width: 480,
    height: DOCK_H,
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
  place(480);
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

const onDisplay = () => setTimeout(() => place(win?.getBounds().width ?? 480), 250);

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
    handle("tool:dock:open", (_e, path: unknown, hwnd: unknown) => {
      if (!isKnown(path)) return;
      if (typeof hwnd === "string" && hwnd) focusWindow(hwnd);
      else launch(path);
    });
    handle("tool:dock:menu", (_e, path: unknown, hwnd: unknown, pinned: unknown) => {
      if (!isKnown(path)) return;
      showMenu(path, typeof hwnd === "string" ? hwnd : undefined, pinned === true);
    });
  },
};
