import { app, BrowserWindow, dialog, nativeImage, shell, type IpcMainInvokeEvent, type NativeImage } from "electron";
import { copyFile, mkdir, readFile, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { getNotch } from "../../windows";
import { sanitizeName } from "../../drop/paths";

/**
 * Notch Space: a shelf of files kept in userData/space. Files are copied in (originals are never moved), each in its
 * own folder so the real file name survives a drag out of the notch.
 */

export interface SpaceItem {
  id: string;
  name: string;
  size: number;
  mime: string;
  added: number;
}

export const MAX_FILE = 2 * 1024 ** 3;
export const MAX_TOTAL = 8 * 1024 ** 3;
const MIN_FREE = 512 * 1024 ** 2;

const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", svg: "image/svg+xml",
  pdf: "application/pdf", txt: "text/plain", md: "text/markdown", json: "application/json", csv: "text/csv", zip: "application/zip",
  webm: "audio/webm", mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", mp4: "video/mp4", mov: "video/quicktime",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
export const mimeOf = (name: string) => MIME[extname(name).slice(1).toLowerCase()] ?? "application/octet-stream";
const THUMBABLE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp"]);

const root = () => join(app.getPath("userData"), "space");
const filesDir = () => join(root(), "files");
const thumbsDir = () => join(root(), "thumbs");
const indexFile = () => join(root(), "index.json");

let items: SpaceItem[] | null = null;
let chain: Promise<unknown> = Promise.resolve();
const serial = <T>(fn: () => Promise<T>): Promise<T> => {
  const p = chain.then(fn, fn);
  chain = p.catch(() => undefined);
  return p;
};

async function load(): Promise<SpaceItem[]> {
  if (items) return items;
  try {
    const raw = JSON.parse(await readFile(indexFile(), "utf8"));
    items = Array.isArray(raw) ? raw.filter((i) => i && typeof i.id === "string" && typeof i.name === "string" && existsSync(pathOf(i))) : [];
  } catch {
    items = [];
  }
  return items;
}
const pathOf = (i: SpaceItem) => join(filesDir(), i.id, i.name);
async function save() {
  await mkdir(root(), { recursive: true });
  const tmp = indexFile() + ".tmp";
  await writeFile(tmp, JSON.stringify(items ?? []), "utf8");
  await rename(tmp, indexFile());
}

let notify: (ev: string, payload: unknown) => void = () => undefined;
export const bindSpaceNotify = (fn: typeof notify) => (notify = fn);

export async function stats() {
  const list = await load();
  let free = 0;
  try {
    const s = await statfs(app.getPath("userData"));
    free = Number(s.bavail) * Number(s.bsize);
  } catch {
    /* unknown */
  }
  return { count: list.length, bytes: list.reduce((a, f) => a + f.size, 0), free, cap: MAX_TOTAL };
}

export const list = async () => (await load()).slice();

async function admit(size: number): Promise<string | null> {
  const st = await stats();
  if (size > MAX_FILE) return "is bigger than 2 GB";
  if (st.bytes + size > MAX_TOTAL) return "would fill Notch Space (8 GB limit)";
  if (st.free && st.free - size < MIN_FREE) return "would leave your disk almost full";
  return null;
}

export interface AddResult {
  added: SpaceItem[];
  skipped: { name: string; why: string }[];
}

/** Copy files from disk into Space. */
export function addPaths(paths: string[]): Promise<AddResult> {
  return serial(async () => {
    const out: AddResult = { added: [], skipped: [] };
    const cur = await load();
    for (const p of paths.slice(0, 200)) {
      const label = String(p).split(/[\\/]/).pop() || "file";
      try {
        const s = await stat(p);
        if (!s.isFile()) {
          out.skipped.push({ name: label, why: "is a folder (add files, not folders)" });
          continue;
        }
        const why = await admit(s.size);
        if (why) {
          out.skipped.push({ name: label, why });
          continue;
        }
        const name = sanitizeName(label);
        const id = randomUUID();
        await mkdir(join(filesDir(), id), { recursive: true });
        await copyFile(p, join(filesDir(), id, name));
        const item: SpaceItem = { id, name, size: s.size, mime: mimeOf(name), added: Date.now() };
        cur.unshift(item);
        out.added.push(item);
      } catch {
        out.skipped.push({ name: label, why: "couldn't be read" });
      }
    }
    if (out.added.length) {
      await save();
      notify("space-changed", null);
    }
    return out;
  });
}

/** Store bytes that have no file on disk (a screenshot, a voice memo). */
export function addBuffer(name: string, buf: Buffer, mime?: string): Promise<AddResult> {
  return serial(async () => {
    const cur = await load();
    const clean = sanitizeName(name);
    const why = await admit(buf.length);
    if (why) return { added: [], skipped: [{ name: clean, why }] };
    const id = randomUUID();
    await mkdir(join(filesDir(), id), { recursive: true });
    await writeFile(join(filesDir(), id, clean), buf);
    const item: SpaceItem = { id, name: clean, size: buf.length, mime: mime || mimeOf(clean), added: Date.now() };
    cur.unshift(item);
    await save();
    notify("space-changed", null);
    return { added: [item], skipped: [] };
  });
}

export function remove(id: string): Promise<boolean> {
  return serial(async () => {
    const cur = await load();
    const i = cur.findIndex((f) => f.id === id);
    if (i < 0) return false;
    cur.splice(i, 1);
    icons.delete(id);
    await rm(join(filesDir(), id), { recursive: true, force: true }).catch(() => undefined);
    await rm(join(thumbsDir(), id + ".jpg"), { force: true }).catch(() => undefined);
    await save();
    notify("space-changed", null);
    return true;
  });
}

const find = async (id: unknown) => (typeof id === "string" ? (await load()).find((f) => f.id === id) : undefined);

export async function open(id: string) {
  const f = await find(id);
  return f ? (await shell.openPath(pathOf(f))) === "" : false;
}
export async function reveal(id: string) {
  const f = await find(id);
  if (f) shell.showItemInFolder(pathOf(f));
  return !!f;
}
export async function saveAs(e: IpcMainInvokeEvent, id: string): Promise<string | null> {
  const f = await find(id);
  if (!f) return null;
  const ext = extname(f.name).slice(1);
  const { canceled, filePath } = await dialog.showSaveDialog((BrowserWindow.fromWebContents(e.sender) ?? getNotch())!, {
    title: "Save a copy",
    defaultPath: f.name,
    filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : [],
  });
  if (canceled || !filePath) return null;
  await copyFile(pathOf(f), filePath);
  return filePath;
}
export async function bytesOf(id: string): Promise<Buffer | null> {
  const f = await find(id);
  return f && f.size <= 64 * 1024 ** 2 ? readFile(pathOf(f)) : null;
}

/** 160px JPEG data URLs for image files (generated once, cached next to the index). */
export async function thumbs(ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const cur = await load();
  for (const id of ids.slice(0, 60)) {
    const f = cur.find((x) => x.id === id);
    if (!f || !THUMBABLE.has(f.mime) || f.size > 60 * 1024 ** 2) continue;
    const cache = join(thumbsDir(), id + ".jpg");
    try {
      let buf: Buffer;
      if (existsSync(cache)) buf = await readFile(cache);
      else {
        const sharp = (await import("sharp")).default;
        buf = await sharp(pathOf(f), { failOn: "none", limitInputPixels: 100_000_000 }).rotate().resize(208, 136, { fit: "cover" }).jpeg({ quality: 72 }).toBuffer();
        await mkdir(thumbsDir(), { recursive: true });
        await writeFile(cache, buf);
      }
      out[id] = `data:image/jpeg;base64,${buf.toString("base64")}`;
    } catch {
      /* unreadable image: the card falls back to its extension label */
    }
  }
  return out;
}

// ---- drag out of the notch (OS-level drag; the renderer cancels its own web drag and asks us) ----
const icons = new Map<string, NativeImage>();
let fallback: NativeImage | null = null;
function fallbackIcon() {
  if (fallback) return fallback;
  const n = 32;
  const px = Buffer.alloc(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const o = (y * n + x) * 4;
      const edge = x < 2 || y < 2 || x >= n - 2 || y >= n - 2;
      px[o] = edge ? 230 : 200; // B
      px[o + 1] = edge ? 230 : 160; // G
      px[o + 2] = edge ? 230 : 40; // R
      px[o + 3] = 230;
    }
  return (fallback = nativeImage.createFromBitmap(px, { width: n, height: n }));
}
async function warmIcon(f: SpaceItem) {
  if (icons.has(f.id)) return;
  try {
    const t = await thumbs([f.id]);
    const data = t[f.id];
    const img = data ? nativeImage.createFromDataURL(data).resize({ width: 64 }) : await app.getFileIcon(pathOf(f), { size: "large" });
    if (!img.isEmpty()) icons.set(f.id, img);
  } catch {
    /* fallback icon will do */
  }
}
export function warmIcons(list: SpaceItem[]) {
  void (async () => {
    for (const f of list.slice(0, 40)) await warmIcon(f);
  })();
}
export async function startDrag(e: IpcMainInvokeEvent, id: string): Promise<boolean> {
  const f = await find(id);
  if (!f) return false;
  try {
    e.sender.startDrag({ file: pathOf(f), icon: icons.get(id) ?? fallbackIcon() });
    return true;
  } catch {
    return false;
  }
}
