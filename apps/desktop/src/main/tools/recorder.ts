import { app, BrowserWindow, desktopCapturer, session, screen, shell, type Display } from "electron";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync, type WriteStream } from "node:fs";
import { basename, join } from "node:path";
import { getNotch } from "../windows";
import { QUALITY_HEIGHT, sanitizeRecorderOptions, DEFAULT_REC, type RecInput, type RecorderOptions, type RecorderStatus, type RecordingInfo } from "../../shared/recorder";
import type { ToolArea } from "./types";

/**
 * Smart screen recording (main-process side).
 *
 * Capture and "virtual camera" are separate: a hidden recorder window captures the screen (getDisplayMedia) and
 * records the untouched stream, while it also renders the camera-framed version to a canvas and records that.
 * This process only supplies the inputs the camera reacts to (pointer position, clicks, scrolling, "a key was
 * pressed" without which key) and writes the files. Both files are kept, so the original can always be exported.
 */

const PARTITION = "persist:notchai-recorder";
const dir = () => join(app.getPath("videos"), "NotchAI");

interface Live {
  win: BrowserWindow;
  display: Display;
  opts: RecorderOptions;
  stamp: string;
  cin: WriteStream | null;
  raw: WriteStream | null;
  cinPath: string;
  rawPath: string;
  helper: ChildProcessWithoutNullStreams | null;
  poll: ReturnType<typeof setInterval> | null;
  lastPos: { u: number; v: number };
  events: { t: number; e: RecInput }[];
  t0: number;
  finish: (() => void) | null;
  stopping: boolean;
}

let live: Live | null = null;
let lastOptions: RecorderOptions = DEFAULT_REC;
let status: RecorderStatus = { state: "idle", nativeHeight: 1080 };
let sessionReady = false;

const pad = (n: number) => String(n).padStart(2, "0");
const stampNow = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
};

function setStatus(patch: Partial<RecorderStatus>) {
  status = { ...status, ...patch };
  getNotch()?.webContents.send("tool:recorder:status", status);
}

/** The screen being recorded: the one the pointer is on right now. */
function recordedDisplay(): Display {
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
}
const nativeHeightOf = (d: Display) => Math.round(d.size.height * d.scaleFactor);

function helperPath() {
  const packaged = join(process.resourcesPath, "input-helper.ps1");
  return app.isPackaged && existsSync(packaged) ? packaged : join(app.getAppPath(), "resources", "input-helper.ps1");
}

/** Only our recorder window may capture, and only the screen it was started for. */
function prepareSession() {
  if (sessionReady) return;
  sessionReady = true;
  const ses = session.fromPartition(PARTITION);
  ses.setPermissionRequestHandler((wc, permission, cb) => cb(!!live && wc === live.win.webContents && (permission === "display-capture" || permission === "media")));
  ses.setPermissionCheckHandler(() => false);
  ses.setDisplayMediaRequestHandler(
    async (request, callback) => {
      if (!live || request.frame !== live.win.webContents.mainFrame) return callback({});
      const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
      const src = sources.find((s) => s.display_id === String(live!.display.id)) ?? sources[0];
      callback(src ? { video: src } : {});
    },
    { useSystemPicker: false },
  );
}

function feed(l: Live, e: RecInput) {
  if (l.stopping) return;
  const t = Date.now() - l.t0;
  // Keep a light-weight trail next to the video (pointer moves thinned to ~20 per second).
  if (e.k !== "m" || !l.events.length || t - l.events[l.events.length - 1].t >= 50) l.events.push({ t, e });
  if (!l.win.isDestroyed()) l.win.webContents.send("tool:recorder:input", e);
}

function normalized(l: Live, dipX: number, dipY: number) {
  const b = l.display.bounds;
  return { u: Math.min(1, Math.max(0, (dipX - b.x) / b.width)), v: Math.min(1, Math.max(0, (dipY - b.y) / b.height)) };
}

function startInput(l: Live) {
  // Pointer position: sampled at 60 Hz.
  l.poll = setInterval(() => {
    const p = screen.getCursorScreenPoint();
    const b = l.display.bounds;
    if (p.x < b.x || p.y < b.y || p.x >= b.x + b.width || p.y >= b.y + b.height) return; // pointer is on another screen
    const n = normalized(l, p.x, p.y);
    l.lastPos = n;
    feed(l, { k: "m", ...n });
  }, 16);

  // Clicks, scrolling and "a key was pressed" come from a small low-level hook helper (Windows).
  if (process.platform !== "win32") return;
  try {
    const h = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", helperPath()], { windowsHide: true });
    l.helper = h;
    let buf = "";
    h.stdout.on("data", (d: Buffer) => {
      buf += d.toString();
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        const p = line.split(" ");
        if (p[0] === "K") feed(l, { k: "k" });
        else if (p.length >= 3 && (p[0] === "D" || p[0] === "U" || p[0] === "W")) {
          const dip = screen.screenToDipPoint({ x: Number(p[1]), y: Number(p[2]) });
          if (!Number.isFinite(dip.x) || !Number.isFinite(dip.y)) continue;
          const n = normalized(l, dip.x, dip.y);
          if (p[0] === "W") feed(l, { k: "w", ...n, d: Number(p[3]) || 0 });
          else feed(l, { k: p[0] === "D" ? "d" : "u", ...n, b: p[3] === "R" || p[3] === "M" ? p[3] : "L" });
        }
      }
    });
    h.on("error", () => {});
  } catch {
    /* clicks fall back to pointer-only tracking */
  }
}

function stopInput(l: Live) {
  if (l.poll) clearInterval(l.poll);
  l.poll = null;
  try {
    l.helper?.kill();
  } catch {
    /* already gone */
  }
  l.helper = null;
}

function ensureDir() {
  const d = dir();
  mkdirSync(d, { recursive: true });
  return d;
}

async function start(optsIn: unknown): Promise<RecorderStatus> {
  if (live) return status;
  const opts = sanitizeRecorderOptions(optsIn);
  lastOptions = opts;
  prepareSession();
  const display = recordedDisplay();
  const nativeH = nativeHeightOf(display);
  const outH = Math.min(QUALITY_HEIGHT[opts.quality], nativeH);
  setStatus({ state: "starting", error: undefined, nativeHeight: nativeH, startedAt: undefined });

  const win = new BrowserWindow({
    width: 480,
    height: 270,
    show: false,
    frame: false,
    skipTaskbar: true,
    focusable: false,
    webPreferences: { preload: join(__dirname, "../preload/index.js"), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, partition: PARTITION },
  });
  win.setContentProtection(true); // never part of the recording itself
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());

  const stamp = stampNow();
  const l: Live = {
    win,
    display,
    opts,
    stamp,
    cin: null,
    raw: null,
    cinPath: "",
    rawPath: "",
    helper: null,
    poll: null,
    lastPos: { u: 0.5, v: 0.5 },
    events: [],
    t0: 0,
    finish: null,
    stopping: false,
  };
  live = l;
  win.on("closed", () => {
    if (live === l) void teardown(l, "The recorder stopped unexpectedly.");
  });

  const query = new URLSearchParams({ o: Buffer.from(JSON.stringify({ opts, outH, native: { w: Math.round(display.size.width * display.scaleFactor), h: nativeH } })).toString("base64url") });
  const dev = process.env.ELECTRON_RENDERER_URL;
  if (dev) await win.loadURL(`${dev}/recorder.html?${query}`);
  else await win.loadFile(join(__dirname, "../renderer/recorder.html"), { search: query.toString() });
  return status;
}

async function stop(): Promise<RecorderStatus> {
  const l = live;
  if (!l || l.stopping) return status;
  l.stopping = true;
  stopInput(l);
  setStatus({ state: "saving" });
  const done = new Promise<void>((resolve) => {
    l.finish = resolve;
    setTimeout(resolve, 20_000); // never hang if the page dies
  });
  if (!l.win.isDestroyed()) l.win.webContents.send("tool:recorder:stop");
  await done;
  await teardown(l);
  return status;
}

async function teardown(l: Live, error?: string) {
  if (live !== l) return;
  live = null;
  stopInput(l);
  const close = (s: WriteStream | null) => new Promise<void>((r) => (s ? s.end(() => r()) : r()));
  await Promise.all([close(l.cin), close(l.raw)]);
  if (!l.win.isDestroyed()) l.win.destroy();
  let last: string | undefined;
  if (l.cinPath && existsSync(l.cinPath) && statSync(l.cinPath).size > 0) {
    last = l.cinPath;
    try {
      writeFileSync(l.cinPath.replace(/\.(mp4|webm)$/i, ".events.json"), JSON.stringify({ display: { w: l.display.size.width, h: l.display.size.height }, options: l.opts, events: l.events }));
    } catch {
      /* the video is what matters */
    }
  } else if (!error) {
    error = "Nothing was recorded.";
  }
  setStatus({ state: "idle", startedAt: undefined, error, lastFile: last });
}

// ---------------- recordings on disk ----------------

const NAME_RE = /^NotchAI Recording [\d-]+ [\d-]+( \(original\))?\.(mp4|webm)$/;

function list(): RecordingInfo[] {
  const d = dir();
  if (!existsSync(d)) return [];
  const files = readdirSync(d);
  const out: RecordingInfo[] = [];
  for (const f of files) {
    if (!NAME_RE.test(f) || f.includes("(original)")) continue;
    const st = statSync(join(d, f));
    const orig = f.replace(/\.(mp4|webm)$/, " (original).$1");
    out.push({ name: f, at: st.mtimeMs, size: st.size, original: files.includes(orig) ? orig : undefined });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, 30);
}

const safe = (n: unknown) => (typeof n === "string" && NAME_RE.test(n) && basename(n) === n ? join(dir(), n) : null);

export function recorderShutdown() {
  if (!live) return;
  stopInput(live);
  try {
    live.win.destroy();
  } catch {
    /* ignore */
  }
  live.cin?.end();
  live.raw?.end();
  live = null;
}

const toggle = () => (live ? void stop() : void start(lastOptions));

export const area: ToolArea = {
  register(handle) {
    handle("tool:recorder:status", () => ({ ...status, nativeHeight: status.state === "idle" ? nativeHeightOf(recordedDisplay()) : status.nativeHeight }));
    handle("tool:recorder:options", (_e, o: unknown) => {
      lastOptions = sanitizeRecorderOptions(o);
    });
    handle("tool:recorder:start", (_e, o: unknown) => start(o));
    handle("tool:recorder:stop", () => stop());
    handle("tool:recorder:list", () => list());
    handle("tool:recorder:reveal", (_e, name: unknown) => {
      const p = safe(name);
      if (p && existsSync(p)) shell.showItemInFolder(p);
    });
    handle("tool:recorder:open", async (_e, name: unknown) => {
      const p = safe(name);
      if (p && existsSync(p)) await shell.openPath(p);
    });
    handle("tool:recorder:delete", (_e, name: unknown) => {
      const p = safe(name);
      if (!p) return;
      for (const f of [p, p.replace(/\.(mp4|webm)$/, " (original).$1"), p.replace(/\.(mp4|webm)$/, ".events.json")]) {
        try {
          if (existsSync(f)) unlinkSync(f);
        } catch {
          /* in use */
        }
      }
    });

    // ---- called by the recorder page ----
    handle("tool:recorder:ready", (e, ext: unknown, hasOriginal: unknown) => {
      if (!live || e.sender !== live.win.webContents) throw new Error("No recording in progress");
      const l = live;
      const x = ext === "webm" ? "webm" : "mp4";
      const d = ensureDir();
      l.cinPath = join(d, `NotchAI Recording ${l.stamp}.${x}`);
      l.cin = createWriteStream(l.cinPath);
      if (hasOriginal === true) {
        l.rawPath = join(d, `NotchAI Recording ${l.stamp} (original).${x}`);
        l.raw = createWriteStream(l.rawPath);
      }
      l.t0 = Date.now();
      startInput(l);
      setStatus({ state: "recording", startedAt: l.t0 });
    });
    handle("tool:recorder:chunk", (e, kind: unknown, data: unknown) => {
      if (!live || e.sender !== live.win.webContents) return;
      const s = kind === "raw" ? live.raw : live.cin;
      if (s && data instanceof ArrayBuffer && data.byteLength < 200 * 1024 * 1024) s.write(Buffer.from(data));
    });
    handle("tool:recorder:done", (e) => {
      if (!live || e.sender !== live.win.webContents) return;
      live.finish?.();
      live.finish = null;
    });
    handle("tool:recorder:error", (e, msg: unknown) => {
      if (!live || e.sender !== live.win.webContents) return;
      const l = live;
      void teardown(l, typeof msg === "string" ? msg.slice(0, 200) : "Screen capture failed.");
    });
  },
  shortcuts: [{ accelerator: "Control+Alt+R", label: "Start / stop screen recording", run: toggle }],
};
