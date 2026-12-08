import { app, BrowserWindow, dialog, shell, type IpcMainInvokeEvent } from "electron";
import { mkdir, readFile, rename, rm, stat, writeFile, copyFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { getNotch } from "../../windows";
import { sanitizeName } from "../../drop/paths";

/** Voice memos live in userData/voice-memos/<id>.webm with an index.json (name, length, date). */

export interface Memo {
  id: string;
  name: string;
  dur: number;
  at: number;
  size: number;
  ext: string;
}

export const MAX_MEMO_BYTES = 200 * 1024 ** 2;
const dir = () => join(app.getPath("userData"), "voice-memos");
const indexFile = () => join(dir(), "index.json");
const fileOf = (m: Memo) => join(dir(), `${m.id}.${m.ext}`);

let memos: Memo[] | null = null;
let chain: Promise<unknown> = Promise.resolve();
const serial = <T>(fn: () => Promise<T>): Promise<T> => {
  const p = chain.then(fn, fn);
  chain = p.catch(() => undefined);
  return p;
};

async function load(): Promise<Memo[]> {
  if (memos) return memos;
  try {
    const raw = JSON.parse(await readFile(indexFile(), "utf8"));
    memos = Array.isArray(raw) ? raw.filter((m) => m && typeof m.id === "string" && existsSync(fileOf(m))) : [];
  } catch {
    memos = [];
  }
  return memos;
}
async function save() {
  await mkdir(dir(), { recursive: true });
  const tmp = indexFile() + ".tmp";
  await writeFile(tmp, JSON.stringify(memos ?? []), "utf8");
  await rename(tmp, indexFile());
}

export const list = async () => (await load()).slice();
const find = async (id: unknown) => (typeof id === "string" ? (await load()).find((m) => m.id === id) : undefined);

export function saveMemo(bytes: Uint8Array | ArrayBuffer, durSeconds: number, ext: string): Promise<Memo | { error: string }> {
  return serial(async () => {
    const buf = Buffer.from(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes);
    if (!buf.length) return { error: "The recording was empty." };
    if (buf.length > MAX_MEMO_BYTES) return { error: "That recording is too big to keep (200 MB limit)." };
    const cur = await load();
    const m: Memo = {
      id: randomUUID(),
      name: `Memo ${cur.length + 1}`,
      dur: Math.max(0, Math.min(24 * 3600, Number.isFinite(durSeconds) ? durSeconds : 0)),
      at: Date.now(),
      size: buf.length,
      ext: /^(webm|ogg|mp4|wav)$/.test(ext) ? ext : "webm",
    };
    await mkdir(dir(), { recursive: true });
    await writeFile(fileOf(m), buf);
    cur.unshift(m);
    await save();
    return m;
  });
}

export const read = async (id: string): Promise<Buffer | null> => {
  const m = await find(id);
  return m ? readFile(fileOf(m)) : null;
};

export const rename_ = (id: string, name: string) =>
  serial(async () => {
    const m = await find(id);
    const n = name.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 80);
    if (!m || !n) return false;
    m.name = n;
    await save();
    return true;
  });

export const remove = (id: string) =>
  serial(async () => {
    const cur = await load();
    const i = cur.findIndex((m) => m.id === id);
    if (i < 0) return false;
    const [m] = cur.splice(i, 1);
    await rm(fileOf(m), { force: true }).catch(() => undefined);
    await save();
    return true;
  });

export async function reveal(id: string) {
  const m = await find(id);
  if (m) shell.showItemInFolder(fileOf(m));
  return !!m;
}

export async function exportAs(e: IpcMainInvokeEvent, id: string): Promise<string | null> {
  const m = await find(id);
  if (!m) return null;
  const { canceled, filePath } = await dialog.showSaveDialog((BrowserWindow.fromWebContents(e.sender) ?? getNotch())!, {
    title: "Save voice memo",
    defaultPath: sanitizeName(`${m.name}.${m.ext}`),
    filters: [{ name: m.ext.toUpperCase(), extensions: [m.ext] }],
  });
  if (canceled || !filePath) return null;
  await copyFile(fileOf(m), filePath);
  return filePath;
}

export const memoFile = async (id: string) => {
  const m = await find(id);
  if (!m) return null;
  try {
    await stat(fileOf(m));
    return { path: fileOf(m), name: sanitizeName(`${m.name}.${m.ext}`) };
  } catch {
    return null;
  }
};
