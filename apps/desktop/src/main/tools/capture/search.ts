import { app, BrowserWindow, dialog, shell, type IpcMainInvokeEvent } from "electron";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { getNotch } from "../../windows";
import { crawlRoot } from "./crawl";
import { deserializeRoot, queryIndex, serializeRoot, type Hit, type RootIndex } from "./search-core";

/** The user's search folders: persisted list, per-root compact index cached on disk, refreshed lazily in the background. */

export interface RootInfo {
  id: string;
  name: string;
  path: string;
  count: number;
  /** ready, indexing (first crawl or refresh), missing (drive/folder not reachable; the old index is kept). */
  state: "ready" | "indexing" | "missing";
  at: number;
}

interface Saved {
  id: string;
  name: string;
  path: string;
  count: number;
  at: number;
}

const STALE_MS = 30 * 60_000;
const dir = () => join(app.getPath("userData"), "search-index");
const rootsFile = () => join(dir(), "roots.json");
const cacheFile = (id: string) => join(dir(), `${id}.idx`);

let saved: Saved[] = [];
const indexes = new Map<string, RootIndex>();
const state = new Map<string, "indexing" | "missing">();
const progress = new Map<string, number>();
let ready: Promise<void> | null = null;
let notify: (ev: string, payload: unknown) => void = () => undefined;
export const bindSearchNotify = (fn: typeof notify) => (notify = fn);

const norm = (p: string) => resolve(p).replace(/[\\/]+$/, "").replace(/\\/g, "/").toLowerCase();

export function info(): RootInfo[] {
  return saved.map((s) => ({ ...s, count: progress.get(s.id) ?? indexes.get(s.id)?.names.length ?? s.count, state: state.get(s.id) ?? "ready" }));
}
const push = () => notify("search-roots", info());

async function persistRoots() {
  await mkdir(dir(), { recursive: true });
  const tmp = rootsFile() + ".tmp";
  await writeFile(tmp, JSON.stringify(saved), "utf8");
  await rename(tmp, rootsFile());
}

export function init(): Promise<void> {
  return (ready ??= (async () => {
    try {
      const raw = JSON.parse(await readFile(rootsFile(), "utf8"));
      saved = Array.isArray(raw) ? raw.filter((r) => r && typeof r.id === "string" && typeof r.path === "string") : [];
    } catch {
      saved = [];
    }
    for (const r of saved) {
      try {
        const idx = deserializeRoot(await readFile(cacheFile(r.id)), r.id, r.path, r.name);
        if (idx) indexes.set(r.id, idx);
      } catch {
        /* no cache yet: it will be crawled */
      }
    }
    // Background re-crawl, one folder at a time, a few seconds after first use.
    setTimeout(() => void refreshStale(true), 4000).unref?.();
  })());
}

let refreshing = false;
export async function refreshStale(force = false) {
  if (refreshing) return;
  refreshing = true;
  try {
    for (const r of saved.slice()) {
      if (!saved.includes(r) || state.get(r.id) === "indexing") continue;
      if (!force && indexes.has(r.id) && Date.now() - r.at < STALE_MS) continue;
      await crawl(r);
    }
  } finally {
    refreshing = false;
  }
}

async function crawl(r: Saved) {
  if (!existsSync(r.path)) {
    state.set(r.id, "missing");
    push();
    return;
  }
  state.set(r.id, "indexing");
  push();
  let lastPush = 0;
  try {
    const idx = await crawlRoot(r.id, r.path, r.name, {
      onProgress: (n) => {
        progress.set(r.id, n);
        if (Date.now() - lastPush > 600) {
          lastPush = Date.now();
          push();
        }
      },
    });
    if (!saved.includes(r)) return; // removed meanwhile
    indexes.set(r.id, idx);
    r.count = idx.names.length;
    r.at = Date.now();
    await mkdir(dir(), { recursive: true });
    await writeFile(cacheFile(r.id), serializeRoot(idx));
    await persistRoots();
  } catch {
    /* keep the previous index */
  } finally {
    progress.delete(r.id);
    state.delete(r.id);
    push();
  }
}

export async function addRoot(path: string): Promise<RootInfo | null> {
  await init();
  const p = resolve(path);
  if (!existsSync(p)) return null;
  const n = norm(p);
  const inside = saved.find((r) => n === norm(r.path) || n.startsWith(norm(r.path) + "/"));
  if (inside) return info().find((i) => i.id === inside.id) ?? null;
  // A folder that contains existing roots replaces them.
  for (const r of saved.filter((r) => norm(r.path).startsWith(n + "/"))) await removeRoot(r.id, false);
  const r: Saved = { id: randomUUID(), name: basename(p) || p, path: p, count: 0, at: 0 };
  saved.push(r);
  await persistRoots();
  void crawl(r);
  return info().find((i) => i.id === r.id) ?? null;
}

export async function removeRoot(id: string, save = true) {
  const i = saved.findIndex((r) => r.id === id);
  if (i < 0) return false;
  saved.splice(i, 1);
  indexes.delete(id);
  state.delete(id);
  await rm(cacheFile(id), { force: true }).catch(() => undefined);
  if (save) await persistRoots();
  push();
  return true;
}

export async function pickRoot(e: IpcMainInvokeEvent): Promise<RootInfo | null> {
  const { canceled, filePaths } = await dialog.showOpenDialog((BrowserWindow.fromWebContents(e.sender) ?? getNotch())!, {
    title: "Choose a folder or drive to search",
    properties: ["openDirectory"],
  });
  return canceled || !filePaths[0] ? null : addRoot(filePaths[0]);
}

export async function query(q: string, prefix: string | null): Promise<{ items: Hit[]; indexed: number; ms: number }> {
  await init();
  const t0 = performance.now();
  const { hits, indexed } = queryIndex([...indexes.values()], q, { prefix, limit: 120, sep });
  return { items: hits, indexed, ms: performance.now() - t0 };
}

/** A path is only opened/copied if it lies inside a folder the user added. */
export function insideRoots(full: string): boolean {
  const n = norm(full);
  return saved.some((r) => n.startsWith(norm(r.path) + "/"));
}

export async function openPath(full: string, reveal: boolean): Promise<boolean> {
  await init();
  if (!insideRoots(full) || !existsSync(full)) return false;
  if (reveal) {
    shell.showItemInFolder(full);
    return true;
  }
  return (await shell.openPath(full)) === "";
}
