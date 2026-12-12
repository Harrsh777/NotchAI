import { BrowserWindow, screen, shell, type Display } from "electron";
import { join } from "node:path";
import { store } from "./store";
import type { DisplayInfo, NotchCommand, StudioSection } from "../shared/types";

/**
 * The notch is a transparent, frameless, always-on-top canvas pinned to the top-centre of the screen
 * that has the webcam. It is click-through everywhere except the visible notch shape: the renderer tells us
 * when the pointer is over the shape (mouse-move events are forwarded even while ignoring clicks).
 */

export const NOTCH_CANVAS = { width: 1100, height: 760 };

let notch: BrowserWindow | null = null;
let studio: BrowserWindow | null = null;
let notchHidden = false;

const preload = join(__dirname, "../preload/index.js");

function load(win: BrowserWindow, page: "notch" | "studio", query = "") {
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) win.loadURL(`${devUrl}/${page}.html${query}`);
  else win.loadFile(join(__dirname, `../renderer/${page}.html`), { search: query.replace(/^\?/, "") });
}

function hardenWebContents(win: BrowserWindow) {
  // Never let the UI navigate away or open windows; external links go to the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  // The UI is a single page: in-page navigation isn't used, so any navigation (e.g. a file dropped outside
  // NotchDrop's drop zone, which Chromium would open) is blocked.
  win.webContents.on("will-navigate", (e) => e.preventDefault());
}

// ---------- displays ----------

export function listDisplays(): DisplayInfo[] {
  const primaryId = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id,
    label: d.label || `Display ${i + 1}`,
    internal: d.internal,
    primary: d.id === primaryId,
    bounds: d.bounds,
    scaleFactor: d.scaleFactor,
  }));
}

/** The built-in laptop screen is where the webcam is. Fall back to the primary display on desktops. */
export function targetDisplay(): Display {
  const { displayId } = store().getSettings();
  const all = screen.getAllDisplays();
  return (
    (displayId !== null && all.find((d) => d.id === displayId)) ||
    all.find((d) => d.internal) ||
    screen.getPrimaryDisplay()
  );
}

export function positionNotch() {
  if (!notch || notch.isDestroyed()) return;
  const d = targetDisplay();
  const cal = store().getSettings().calibration[String(d.id)] ?? { x: 0, y: 0 };
  const x = Math.round(d.bounds.x + (d.bounds.width - NOTCH_CANVAS.width) / 2 + cal.x);
  const y = Math.round(d.bounds.y + cal.y);
  notch.setBounds({ x, y, width: NOTCH_CANVAS.width, height: NOTCH_CANVAS.height });
  notch.webContents.send("notch:geometry", notchGeometry());
}

/** Where the notch window sits on its display; the Liquid Glass shader uses it to sample the right pixels. */
export function notchGeometry() {
  const d = targetDisplay();
  return { display: d.bounds, window: notch && !notch.isDestroyed() ? notch.getBounds() : { x: 0, y: 0, width: 0, height: 0 } };
}

// ---------- notch window ----------

export function createNotchWindow(): BrowserWindow {
  const settings = store().getSettings();
  notch = new BrowserWindow({
    ...NOTCH_CANVAS,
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
    focusable: true,
    title: "NotchAI",
    webPreferences: { preload, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  // 'screen-saver' keeps us above full-screen apps and the taskbar.
  notch.setAlwaysOnTop(true, "screen-saver");
  notch.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // WDA_EXCLUDEFROMCAPTURE on Windows 10 2004+: invisible to screen share, recordings and screenshots.
  notch.setContentProtection(settings.hideFromCapture);
  notch.setIgnoreMouseEvents(true, { forward: true });
  ignoring = true;
  watchCursor();
  hardenWebContents(notch);
  positionNotch();
  load(notch, "notch");
  notch.once("ready-to-show", () => {
    if (!notchHidden) notch?.showInactive();
  });

  // Keep the notch glued to the camera when displays change (dock/undock, resolution, scaling).
  const reposition = () => setTimeout(positionNotch, 250);
  screen.on("display-added", reposition);
  screen.on("display-removed", reposition);
  screen.on("display-metrics-changed", reposition);
  notch.on("closed", () => {
    screen.off("display-added", reposition);
    screen.off("display-removed", reposition);
    screen.off("display-metrics-changed", reposition);
    notch = null;
    if (watchTimer) clearInterval(watchTimer);
    watchTimer = null;
  });
  return notch;
}

export function getNotch() {
  return notch && !notch.isDestroyed() ? notch : null;
}

// ---------- click-through + NotchDrop drag detection ----------
//
// The window ignores the mouse except over the visible notch. Windows' drag-and-drop never targets a window that
// ignores the mouse, and no mouse-move events are forwarded during a drag, so the renderer can't notice a file being
// dragged onto the notch by itself. Instead, the main process watches the cursor and makes the window hit-testable
// whenever the cursor is over the notch's visible shape (which the renderer reports). Outside that shape the
// renderer's own preference applies, so clicks still pass through to apps underneath.

let rendererInteractive = false;
let shape = { width: 200, height: 32 };
let ignoring = true;
let watchTimer: NodeJS.Timeout | null = null;

function applyIgnore(ignore: boolean) {
  const win = getNotch();
  if (!win || ignore === ignoring) return;
  ignoring = ignore;
  if (ignore) win.setIgnoreMouseEvents(true, { forward: true });
  else win.setIgnoreMouseEvents(false);
}

function overShape() {
  const win = getNotch();
  if (!win || notchHidden || !win.isVisible()) return false;
  const b = win.getBounds();
  const p = screen.getCursorScreenPoint();
  // A little extra on each side: the ears and a margin so a fast drag doesn't skip over the shape.
  const half = shape.width / 2 + 16;
  const cx = b.x + b.width / 2;
  return p.x >= cx - half && p.x <= cx + half && p.y >= b.y && p.y <= b.y + shape.height + 10;
}

function watchCursor() {
  if (watchTimer) return;
  watchTimer = setInterval(() => applyIgnore(!(rendererInteractive || overShape())), 80);
}

export function setNotchShape(rect: { width: number; height: number }) {
  const w = Number(rect?.width);
  const h = Number(rect?.height);
  if (Number.isFinite(w) && Number.isFinite(h)) shape = { width: Math.max(80, Math.min(NOTCH_CANVAS.width, w)), height: Math.max(20, Math.min(NOTCH_CANVAS.height, h)) };
}

export function setNotchInteractive(interactive: boolean) {
  rendererInteractive = interactive;
  applyIgnore(!(interactive || overShape()));
}

export function focusNotch() {
  const win = getNotch();
  if (!win) return;
  rendererInteractive = true;
  applyIgnore(false);
  win.focus();
  win.webContents.focus();
}

export function sendNotchCommand(cmd: NotchCommand) {
  const win = getNotch();
  if (!win) return;
  if (notchHidden) setNotchVisible(true);
  win.webContents.send("notch:command", cmd);
}

export function setNotchVisible(visible: boolean) {
  const win = getNotch();
  notchHidden = !visible;
  if (!win) return;
  if (visible) {
    positionNotch();
    win.showInactive();
    win.setAlwaysOnTop(true, "screen-saver");
  } else win.hide();
}

export function isNotchVisible() {
  return !notchHidden;
}

export function applyCaptureProtection(enabled: boolean) {
  getNotch()?.setContentProtection(enabled);
}

// ---------- studio window ----------

export function openStudio(section: StudioSection = "scripts", extra?: Record<string, string>) {
  if (studio && !studio.isDestroyed()) {
    studio.webContents.send("studio:navigate", { section, ...extra });
    if (studio.isMinimized()) studio.restore();
    studio.show();
    studio.focus();
    return studio;
  }
  studio = new BrowserWindow({
    width: 1120,
    height: 740,
    minWidth: 860,
    minHeight: 560,
    show: false,
    title: "NotchAI Studio",
    backgroundColor: "#0b0b0c",
    icon: join(__dirname, "../../resources/icon.png"),
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#0b0b0c", symbolColor: "#a1a1a6", height: 44 },
    autoHideMenuBar: true,
    webPreferences: { preload, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  hardenWebContents(studio);
  const params = new URLSearchParams({ section, ...extra });
  load(studio, "studio", `?${params}`);
  studio.once("ready-to-show", () => studio?.show());
  studio.on("closed", () => (studio = null));
  return studio;
}

export function allWindows(): BrowserWindow[] {
  return [notch, studio].filter((w): w is BrowserWindow => !!w && !w.isDestroyed());
}
