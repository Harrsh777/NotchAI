import { opendir } from "node:fs/promises";
import { join } from "node:path";
import { IndexBuilder, type RootIndex } from "./search-core";

/** Folders that are never descended into (still listed themselves). */
export const SKIP = new Set(["node_modules", ".git", "$recycle.bin", "system volume information", "appdata", ".cache", "__pycache__", ".next", "dist", "build", ".venv", "venv"]);
export const MAX_ENTRIES = 500_000;

const tick = () => new Promise<void>((r) => setImmediate(r));

/**
 * Walks a folder with async opendir, yielding to the event loop every few thousand entries so the notch stays
 * responsive. Symlinks and junctions are recorded but never followed (no loops, no escaping the chosen folder).
 */
export async function crawlRoot(id: string, path: string, name: string, o: { signal?: AbortSignal; onProgress?(n: number): void; max?: number } = {}): Promise<RootIndex> {
  const b = new IndexBuilder();
  const max = o.max ?? MAX_ENTRIES;
  const stack: { path: string; id: number }[] = [{ path, id: -1 }];
  let sinceYield = 0;
  while (stack.length && b.size < max && !o.signal?.aborted) {
    const cur = stack.pop()!;
    let dir;
    try {
      dir = await opendir(cur.path);
    } catch {
      continue; // permission denied, vanished...
    }
    try {
      for await (const d of dir) {
        const isDir = d.isDirectory();
        const eid = b.add(d.name, cur.id, isDir);
        if (isDir && !SKIP.has(d.name.toLowerCase())) stack.push({ path: join(cur.path, d.name), id: eid });
        if (b.size >= max) break;
        if (++sinceYield >= 2000) {
          sinceYield = 0;
          o.onProgress?.(b.size);
          await tick();
        }
      }
    } catch {
      /* directory changed under us */
    }
  }
  return b.build(id, path, name);
}
