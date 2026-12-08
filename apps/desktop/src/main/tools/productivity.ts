import { app, clipboard, powerSaveBlocker } from "electron";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getNotch } from "../windows";
import type { ToolArea } from "./types";

/** Reminders, to-do, clipboard, keep-awake, media: main-process side. */

/* ---------------- keep awake (coffee) ---------------- */

let blockerId: number | null = null;

const coffeeOn = () => blockerId !== null && powerSaveBlocker.isStarted(blockerId);

function setCoffee(on: boolean) {
  if (on && !coffeeOn()) blockerId = powerSaveBlocker.start("prevent-display-sleep");
  else if (!on && blockerId !== null) {
    if (powerSaveBlocker.isStarted(blockerId)) powerSaveBlocker.stop(blockerId);
    blockerId = null;
  }
  return coffeeOn();
}

/* ---------------- clipboard history ---------------- */

const MAX_ITEMS = 50;
const MAX_CHARS = 20_000;
const POLL_MS = 700;
const PREVIEW_CHARS = 600;

interface Clip {
  id: string;
  t: string;
  at: number;
}
interface ClipFile {
  paused: boolean;
  items: Clip[];
}

let clips: Clip[] = [];
let paused = false;
let lastSeen = "";
let pollTimer: NodeJS.Timeout | null = null;
let saveTimer: NodeJS.Timeout | null = null;
let dirty = false;

const clipFile = () => join(app.getPath("userData"), "clipboard-history.json");

/** Things that are almost certainly credentials: never written down. */
const SECRET = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /^(sk|pk|rk)[-_][A-Za-z0-9_-]{20,}$/,
  /^(ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{20,}$/,
  /^xox[abprs]-[A-Za-z0-9-]{10,}$/,
  /^AKIA[0-9A-Z]{16}$/,
  /^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/,
];
const looksSecret = (t: string) => SECRET.some((r) => r.test(t.trim()));

function loadClips() {
  try {
    const f = clipFile();
    if (!existsSync(f)) return;
    const j = JSON.parse(readFileSync(f, "utf8")) as Partial<ClipFile>;
    paused = j.paused === true;
    if (Array.isArray(j.items))
      clips = j.items
        .filter((c): c is Clip => !!c && typeof c.id === "string" && typeof c.t === "string" && c.t.length <= MAX_CHARS && typeof c.at === "number")
        .slice(0, MAX_ITEMS);
  } catch {
    /* corrupt file: start empty */
  }
}

function scheduleSave() {
  dirty = true;
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (!dirty) return;
    dirty = false;
    const data: ClipFile = { paused, items: clips };
    void writeFile(clipFile() + ".tmp", JSON.stringify(data), "utf8")
      .then(() => renameSync(clipFile() + ".tmp", clipFile()))
      .catch(() => undefined);
  }, 600);
  saveTimer.unref?.();
}

function flushClips() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (!dirty) return;
  dirty = false;
  try {
    writeFileSync(clipFile(), JSON.stringify({ paused, items: clips } satisfies ClipFile), "utf8");
  } catch {
    /* nothing to do on quit */
  }
}

const clipView = () => ({
  paused,
  items: clips.map((c) => ({ id: c.id, t: c.t.length > PREVIEW_CHARS ? c.t.slice(0, PREVIEW_CHARS) : c.t, len: c.t.length, at: c.at })),
});

function pushClips() {
  const w = getNotch();
  if (w) w.webContents.send("tool:productivity:clipboard-changed", clipView());
}

function addClip(t: string) {
  clips = [{ id: randomUUID(), t, at: Date.now() }, ...clips.filter((c) => c.t !== t)].slice(0, MAX_ITEMS);
  scheduleSave();
  pushClips();
}

async function readClipboard(): Promise<string> {
  try {
    return await clipboard.readText();
  } catch {
    return "";
  }
}

let polling = false;
async function poll() {
  if (paused || polling) return;
  polling = true;
  const t = await readClipboard();
  polling = false;
  if (paused || t === lastSeen) return;
  lastSeen = t;
  if (!t.trim() || t.length > MAX_CHARS || looksSecret(t)) return;
  if (clips[0]?.t === t) return;
  addClip(t);
}

function startPolling() {
  if (pollTimer) return;
  void readClipboard().then((t) => {
    if (!paused && pollTimer) lastSeen = t;
  });
  pollTimer = setInterval(() => void poll(), POLL_MS);
  pollTimer.unref?.();
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 64;

export const area: ToolArea = {
  register(handle) {
    // Keep-awake: get with no argument, set with a boolean. Always off at launch.
    handle("tool:productivity:coffee", (_e, on?: unknown) => {
      if (typeof on === "boolean") return setCoffee(on);
      return coffeeOn();
    });

    loadClips();
    if (!paused) startPolling();

    handle("tool:productivity:clipboard-list", () => clipView());
    handle("tool:productivity:clipboard-remove", (_e, id: unknown) => {
      if (!isId(id)) return clipView();
      clips = clips.filter((c) => c.id !== id);
      scheduleSave();
      pushClips();
      return clipView();
    });
    handle("tool:productivity:clipboard-clear", () => {
      clips = [];
      scheduleSave();
      pushClips();
      return clipView();
    });
    handle("tool:productivity:clipboard-pause", (_e, on: unknown) => {
      if (typeof on !== "boolean") return clipView();
      paused = on;
      if (on) stopPolling();
      else startPolling(); // what was copied while paused is not captured
      scheduleSave();
      pushClips();
      return clipView();
    });
    handle("tool:productivity:clipboard-copy", (_e, id: unknown) => {
      if (!isId(id)) return false;
      const c = clips.find((x) => x.id === id);
      if (!c) return false;
      clipboard.writeText(c.t);
      lastSeen = c.t;
      clips = [c, ...clips.filter((x) => x !== c)];
      scheduleSave();
      pushClips();
      return true;
    });

    app.on("will-quit", () => {
      setCoffee(false);
      stopPolling();
      flushClips();
    });
  },
  shortcuts: [],
};
