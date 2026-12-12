import { app, clipboard, ClipboardItem, nativeImage, powerSaveBlocker } from "electron";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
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
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const THUMB_HEIGHT = 120;

interface Clip {
  id: string;
  t: string;
  at: number;
  /** Set for image items: the PNG is kept on disk as `<id>.png`. */
  img?: { h: string; w: number; ht: number; bytes: number };
}
interface ClipFile {
  paused: boolean;
  items: Clip[];
}

let clips: Clip[] = [];
let paused = false;
let lastSeen = "";
/** Text that must never enter the history (a password copied out of the vault). */
let ignoreClip: string | null = null;
export function ignoreClipboardText(t: string | null) {
  ignoreClip = t;
  if (t !== null) lastSeen = t;
}
let pollTimer: NodeJS.Timeout | null = null;
let saveTimer: NodeJS.Timeout | null = null;
let dirty = false;

const clipFile = () => join(app.getPath("userData"), "clipboard-history.json");
const imgDir = () => join(app.getPath("userData"), "clipboard-images");
const imgPath = (id: string) => join(imgDir(), `${id}.png`);
const thumbs = new Map<string, string>();

function dropImage(c: Clip) {
  if (!c.img) return;
  thumbs.delete(c.id);
  try {
    unlinkSync(imgPath(c.id));
  } catch {
    /* already gone */
  }
}

/** Keep the newest MAX_ITEMS and delete the files of anything that fell off. */
function setClips(next: Clip[]) {
  const keep = next.slice(0, MAX_ITEMS);
  const ids = new Set(keep.map((c) => c.id));
  for (const c of clips) if (c.img && !ids.has(c.id)) dropImage(c);
  clips = keep;
}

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
        .filter(
          (c): c is Clip =>
            !!c &&
            typeof c.id === "string" &&
            /^[\w-]{1,64}$/.test(c.id) &&
            typeof c.t === "string" &&
            c.t.length <= MAX_CHARS &&
            typeof c.at === "number" &&
            (c.img === undefined || (typeof c.img.h === "string" && existsSync(imgPath(c.id)))),
        )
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

function thumbOf(c: Clip): string {
  let u = thumbs.get(c.id);
  if (u === undefined) {
    try {
      const im = nativeImage.createFromPath(imgPath(c.id));
      u = im.resize({ height: Math.min(THUMB_HEIGHT, im.getSize().height) }).toDataURL();
    } catch {
      u = "";
    }
    thumbs.set(c.id, u);
  }
  return u;
}

const clipView = () => ({
  paused,
  items: clips.map((c) =>
    c.img
      ? { id: c.id, t: "", len: 0, at: c.at, image: { thumb: thumbOf(c), w: c.img.w, h: c.img.ht, bytes: c.img.bytes } }
      : { id: c.id, t: c.t.length > PREVIEW_CHARS ? c.t.slice(0, PREVIEW_CHARS) : c.t, len: c.t.length, at: c.at },
  ),
});

function pushClips() {
  const w = getNotch();
  if (w) w.webContents.send("tool:productivity:clipboard-changed", clipView());
}

function addClip(t: string) {
  setClips([{ id: randomUUID(), t, at: Date.now() }, ...clips.filter((c) => c.img || c.t !== t)]);
  scheduleSave();
  pushClips();
}

function addImage(png: Buffer, w: number, ht: number, h: string) {
  const id = randomUUID();
  try {
    mkdirSync(imgDir(), { recursive: true });
    writeFileSync(imgPath(id), png);
  } catch {
    return;
  }
  const same = clips.filter((c) => c.img?.h === h);
  setClips([{ id, t: "", at: Date.now(), img: { h, w, ht, bytes: png.length } }, ...clips.filter((c) => !same.includes(c))]);
  for (const c of same) dropImage(c);
  scheduleSave();
  pushClips();
}

/** Returns a change key plus the PNG when the clipboard holds an image and no text. */
async function readImage(): Promise<{ key: string; png: Buffer; w: number; h: number } | null> {
  try {
    if (!(await clipboard.has("image/png"))) return null;
    for (const item of await clipboard.read()) {
      if (!item.types.includes("image/png")) continue;
      const png = Buffer.from(await (await item.getType("image/png")).arrayBuffer());
      if (!png.length) return null;
      const { width, height } = nativeImage.createFromBuffer(png).getSize();
      return { key: "img:" + createHash("sha1").update(png).digest("hex"), png, w: width, h: height };
    }
  } catch {
    /* unreadable: ignore */
  }
  return null;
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
  const im = t.trim() ? null : await readImage();
  polling = false;
  if (paused) return;
  if (ignoreClip !== null && t === ignoreClip) {
    lastSeen = t;
    return;
  }
  if (im) {
    if (im.key === lastSeen) return;
    lastSeen = im.key;
    const hash = im.key.slice(4);
    if (im.png.length > MAX_IMAGE_BYTES || clips[0]?.img?.h === hash) return;
    addImage(im.png, im.w, im.h, hash);
    return;
  }
  if (t === lastSeen) return;
  lastSeen = t;
  if (!t.trim() || t.length > MAX_CHARS || looksSecret(t)) return;
  if (clips[0]?.t === t) return;
  addClip(t);
}

function startPolling() {
  if (pollTimer) return;
  void readClipboard().then(async (t) => {
    const k = t.trim() ? t : ((await readImage())?.key ?? t);
    if (!paused && pollTimer) lastSeen = k;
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
      setClips(clips.filter((c) => c.id !== id));
      scheduleSave();
      pushClips();
      return clipView();
    });
    handle("tool:productivity:clipboard-clear", () => {
      setClips([]);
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
    handle("tool:productivity:clipboard-copy", async (_e, id: unknown) => {
      if (!isId(id)) return false;
      const c = clips.find((x) => x.id === id);
      if (!c) return false;
      if (c.img) {
        let png: Buffer;
        try {
          png = readFileSync(imgPath(c.id));
        } catch {
          return false;
        }
        await clipboard.write([new ClipboardItem({ "image/png": new Blob([new Uint8Array(png)], { type: "image/png" }) })]);
        lastSeen = "img:" + c.img.h;
      } else {
        await clipboard.writeText(c.t);
        lastSeen = c.t;
      }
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
