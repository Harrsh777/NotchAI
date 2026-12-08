import { matchPos } from "../../../shared/fuzzy";

/**
 * Compact in-memory file index (no fs, no Electron: unit-tested). One RootIndex per folder the user added: parallel
 * arrays of names + parent entry + dir flag, so 500k entries cost a few tens of MB and a full scan takes ~ms.
 */

export interface RootIndex {
  id: string;
  path: string;
  name: string;
  names: string[];
  lower: string[];
  /** Index of the parent directory entry, or -1 for entries directly inside the root. */
  parent: Int32Array;
  dir: Uint8Array;
  /** prefix path -> directory entry id (memo for folder drill-in). */
  memo?: Map<string, number>;
}

export class IndexBuilder {
  names: string[] = [];
  lower: string[] = [];
  parent: number[] = [];
  dir: number[] = [];
  add(name: string, parent: number, isDir: boolean): number {
    this.names.push(name);
    this.lower.push(name.toLowerCase());
    this.parent.push(parent);
    this.dir.push(isDir ? 1 : 0);
    return this.names.length - 1;
  }
  get size() {
    return this.names.length;
  }
  build(id: string, path: string, name: string): RootIndex {
    return { id, path, name, names: this.names, lower: this.lower, parent: Int32Array.from(this.parent), dir: Uint8Array.from(this.dir) };
  }
}

export const dirOf = (root: RootIndex, i: number, sep: string): string => {
  const parts: string[] = [];
  for (let p = root.parent[i]; p >= 0; p = root.parent[p]) parts.push(root.names[p]);
  parts.push(root.path.replace(/[\\/]+$/, ""));
  return parts.reverse().join(sep);
};
export const fullPathOf = (root: RootIndex, i: number, sep: string) => `${dirOf(root, i, sep)}${sep}${root.names[i]}`;

export interface Hit {
  name: string;
  dir: string;
  full: string;
  kind: "file" | "dir";
  positions: number[];
  score: number;
}

const norm = (p: string) => p.replace(/[\\/]+$/, "").replace(/\\/g, "/").toLowerCase();

/** The entry id of the folder at `prefix` ("full path"), -1 when it is the root itself, null when unknown. */
export function resolvePrefix(root: RootIndex, prefix: string): number | null {
  const want = norm(prefix);
  const base = norm(root.path);
  if (want === base) return -1;
  if (!want.startsWith(base + "/")) return null;
  const memo = (root.memo ??= new Map());
  if (memo.has(want)) return memo.get(want)!;
  let cur = -1;
  for (const seg of want.slice(base.length + 1).split("/")) {
    let found = -2;
    for (let i = 0; i < root.names.length; i++) {
      if (root.parent[i] === cur && root.dir[i] === 1 && root.lower[i] === seg) {
        found = i;
        break;
      }
    }
    if (found === -2) return null;
    cur = found;
  }
  memo.set(want, cur);
  return cur;
}

const under = (root: RootIndex, i: number, dirId: number) => {
  if (dirId === -1) return true;
  for (let p = root.parent[i]; p >= 0; p = root.parent[p]) if (p === dirId) return true;
  return false;
};

export interface QueryOpts {
  prefix?: string | null;
  limit?: number;
  sep?: string;
}

/** Top `limit` matches over every root (or only inside `prefix`). With an empty query + prefix: that folder's children, folders first. */
export function queryIndex(roots: RootIndex[], rawQuery: string, o: QueryOpts = {}): { hits: Hit[]; indexed: number } {
  const q = rawQuery.trim().toLowerCase();
  const limit = o.limit ?? 120;
  const sep = o.sep ?? "/";
  let indexed = 0;
  for (const r of roots) indexed += r.names.length;
  let pool = roots;
  let dirId = -1;
  if (o.prefix) {
    pool = [];
    for (const r of roots) {
      const id = resolvePrefix(r, o.prefix);
      if (id !== null) {
        pool = [r];
        dirId = id;
        break;
      }
    }
    if (!pool.length) return { hits: [], indexed };
  }
  const mk = (r: RootIndex, i: number, score: number, positions: number[]): Hit => ({
    name: r.names[i],
    dir: dirOf(r, i, sep),
    full: fullPathOf(r, i, sep),
    kind: r.dir[i] ? "dir" : "file",
    positions,
    score,
  });
  if (!q) {
    if (!o.prefix) return { hits: [], indexed };
    const r = pool[0];
    const ids: number[] = [];
    for (let i = 0; i < r.names.length; i++) if (r.parent[i] === dirId) ids.push(i);
    ids.sort((a, b) => r.dir[b] - r.dir[a] || (r.lower[a] < r.lower[b] ? -1 : r.lower[a] > r.lower[b] ? 1 : 0));
    return { hits: ids.slice(0, limit).map((i) => mk(r, i, 0, [])), indexed };
  }
  // Bounded buffer: keep the best `limit` without sorting hundreds of thousands of fuzzy hits.
  type Cand = { r: RootIndex; i: number; score: number; pos: number[] };
  let buf: Cand[] = [];
  let floor = -Infinity;
  const trim = () => {
    buf.sort((a, b) => b.score - a.score);
    buf = buf.slice(0, limit);
    floor = buf.length >= limit ? buf[buf.length - 1].score : -Infinity;
  };
  for (const r of pool) {
    const { lower } = r;
    for (let i = 0; i < lower.length; i++) {
      const m = matchPos(q, lower[i]);
      if (!m || m.score <= floor) continue;
      if (o.prefix && !under(r, i, dirId)) continue;
      buf.push({ r, i, score: m.score, pos: m.pos });
      if (buf.length >= limit * 4) trim();
    }
  }
  trim();
  return { hits: buf.map((c) => mk(c.r, c.i, c.score, c.pos)), indexed };
}

/* ---- persisted cache: [magic "NSI1"][u32 n][int32 parent * n][u8 dir * n][utf-8 names joined by \n] ---- */

export function serializeRoot(r: RootIndex): Buffer {
  const n = r.names.length;
  const head = Buffer.alloc(8);
  head.write("NSI1", 0, "latin1");
  head.writeUInt32LE(n, 4);
  const parent = Buffer.from(r.parent.buffer, r.parent.byteOffset, n * 4);
  return Buffer.concat([head, parent, Buffer.from(r.dir.buffer, r.dir.byteOffset, n), Buffer.from(r.names.join("\n"), "utf8")]);
}

export function deserializeRoot(buf: Buffer, id: string, path: string, name: string): RootIndex | null {
  if (buf.length < 8 || buf.toString("latin1", 0, 4) !== "NSI1") return null;
  const n = buf.readUInt32LE(4);
  const pEnd = 8 + n * 4;
  const dEnd = pEnd + n;
  if (dEnd > buf.length) return null;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = buf.readInt32LE(8 + i * 4);
  const dir = Uint8Array.from(buf.subarray(pEnd, dEnd));
  const names = n ? buf.toString("utf8", dEnd).split("\n") : [];
  if (names.length !== n) return null;
  return { id, path, name, names, lower: names.map((s) => s.toLowerCase()), parent, dir };
}
