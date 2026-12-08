import { createReadStream } from "node:fs";
import { mkdir, open, rename, rm, type FileHandle } from "node:fs/promises";
import { dirname, extname, posix, resolve, sep } from "node:path";
import { Inflate, unzipSync, strFromU8 } from "fflate";
import { DROP_LIMITS, type ZipEntryInfo } from "../../../shared/drop";

/**
 * ZIP reading for NotchDrop, worker-safe (no Electron). The central directory is read from the end of the file,
 * and each entry is inflated on demand from its own byte range, so large archives never sit in memory.
 *
 * Safety: entry names are validated (no traversal, absolute, drive or UNC paths, NULs, reserved Windows names),
 * symlinks and encrypted entries are skipped, sizes are enforced on the *actual* inflated bytes (headers are
 * not trusted), CRCs are checked, and nested archives are written as plain files, never expanded. Nothing in an
 * archive is ever executed.
 */

type Progress = (stage: string, percent?: number) => void;

export interface ZipLimits {
  maxEntries: number;
  maxTotal: number;
  maxRatio: number;
}

const DEFAULT_LIMITS: ZipLimits = { maxEntries: DROP_LIMITS.zipMaxEntries, maxTotal: DROP_LIMITS.zipMaxTotal, maxRatio: DROP_LIMITS.zipMaxRatio };
/** The compression-ratio check applies once an entry has produced this much output (tiny files compress absurdly well). */
const RATIO_FLOOR = 1024 * 1024;

export class ZipError extends Error {
  code = "invalid";
  constructor(message: string, code: "invalid" | "limit" | "unsupported" = "invalid") {
    super(message);
    this.code = code;
  }
}

interface Entry {
  name: string;
  /** Validated relative path ("a/b.txt"), or null if the name is unsafe. */
  safe: string | null;
  unsafeReason?: string;
  dir: boolean;
  method: number;
  flags: number;
  crc: number;
  compressed: number;
  size: number;
  offset: number;
  symlink: boolean;
  encrypted: boolean;
}

// ---------- CRC-32 ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crcUpdate(crc: number, buf: Uint8Array) {
  let c = crc ^ 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---------- names ----------

const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
const NESTED = /\.(zip|rar|7z|tar|gz|tgz|bz2|xz|zst|cab|iso)$/i;

/** Returns a safe relative POSIX path for an entry name, or a reason it's unsafe. */
export function safeEntryPath(raw: string): { path: string } | { reason: string } {
  if (raw.includes("\0")) return { reason: "name contains a NUL character" };
  const name = raw.replace(/\\/g, "/");
  if (name.startsWith("/") || /^[a-zA-Z]:/.test(name)) return { reason: "absolute path" };
  if (name.startsWith("//")) return { reason: "network (UNC) path" };
  const parts: string[] = [];
  for (const seg of name.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") return { reason: "path traversal (..)" };
    const clean = seg.replace(/[<>:"|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/, "");
    if (!clean) return { reason: "invalid name" };
    if (RESERVED.test(clean)) return { reason: `reserved Windows name (${clean})` };
    parts.push(clean.slice(0, 200));
  }
  if (!parts.length) return { reason: "empty name" };
  const path = parts.join("/");
  if (path.length > 1000) return { reason: "name too long" };
  return { path };
}

// ---------- central directory ----------

async function readAt(fh: FileHandle, pos: number, len: number) {
  const b = Buffer.alloc(len);
  const { bytesRead } = await fh.read(b, 0, len, pos);
  return b.subarray(0, bytesRead);
}

interface Directory {
  entries: Entry[];
  fileSize: number;
}

async function readDirectory(fh: FileHandle, limits: ZipLimits): Promise<Directory> {
  const { size: fileSize } = await fh.stat();
  const tailLen = Math.min(fileSize, 65_557 + 22);
  const tail = await readAt(fh, fileSize - tailLen, tailLen);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError("This ZIP is damaged: its file list is missing.");
  let count = tail.readUInt16LE(eocd + 10);
  let cdSize = tail.readUInt32LE(eocd + 12);
  let cdOffset = tail.readUInt32LE(eocd + 16);
  if (tail.readUInt16LE(eocd + 4) !== 0 || tail.readUInt16LE(eocd + 6) !== 0) throw new ZipError("Split / multi-part ZIP archives aren't supported.", "unsupported");

  // ZIP64: the locator sits 20 bytes before the EOCD record.
  if ((count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) && eocd >= 20 && tail.readUInt32LE(eocd - 20) === 0x07064b50) {
    const recOffset = Number(tail.readBigUInt64LE(eocd - 20 + 8));
    const rec = await readAt(fh, recOffset, 56);
    if (rec.readUInt32LE(0) !== 0x06064b50) throw new ZipError("This ZIP64 archive is damaged.");
    count = Number(rec.readBigUInt64LE(32));
    cdSize = Number(rec.readBigUInt64LE(40));
    cdOffset = Number(rec.readBigUInt64LE(48));
  }
  if (count > limits.maxEntries) throw new ZipError(`This archive has ${count.toLocaleString()} entries; the limit is ${limits.maxEntries.toLocaleString()}.`, "limit");
  if (cdOffset + cdSize > fileSize) throw new ZipError("This ZIP is damaged or incomplete.");
  const cd = await readAt(fh, cdOffset, cdSize);

  const entries: Entry[] = [];
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > cd.length || cd.readUInt32LE(p) !== 0x02014b50) throw new ZipError("This ZIP is damaged: its file list is corrupt.");
    const madeBy = cd.readUInt16LE(p + 4);
    const flags = cd.readUInt16LE(p + 8);
    const method = cd.readUInt16LE(p + 10);
    const crc = cd.readUInt32LE(p + 16);
    let compressed = cd.readUInt32LE(p + 20);
    let size = cd.readUInt32LE(p + 24);
    const nameLen = cd.readUInt16LE(p + 28);
    const extraLen = cd.readUInt16LE(p + 30);
    const commentLen = cd.readUInt16LE(p + 32);
    const ext = cd.readUInt32LE(p + 38);
    let offset = cd.readUInt32LE(p + 42);
    const nameBuf = cd.subarray(p + 46, p + 46 + nameLen);
    const name = flags & 0x800 ? nameBuf.toString("utf8") : nameBuf.toString("latin1");
    // ZIP64 extended information extra field.
    let e = p + 46 + nameLen;
    const extraEnd = e + extraLen;
    while (e + 4 <= extraEnd) {
      const id = cd.readUInt16LE(e);
      const len = cd.readUInt16LE(e + 2);
      if (id === 0x0001) {
        let q = e + 4;
        if (size === 0xffffffff && q + 8 <= e + 4 + len) (size = Number(cd.readBigUInt64LE(q))), (q += 8);
        if (compressed === 0xffffffff && q + 8 <= e + 4 + len) (compressed = Number(cd.readBigUInt64LE(q))), (q += 8);
        if (offset === 0xffffffff && q + 8 <= e + 4 + len) offset = Number(cd.readBigUInt64LE(q));
      }
      e += 4 + len;
    }
    p = extraEnd + commentLen;
    const dir = name.endsWith("/") || name.endsWith("\\");
    const unixMode = madeBy >> 8 === 3 ? ext >>> 16 : 0;
    const symlink = (unixMode & 0o170000) === 0o120000;
    const s = safeEntryPath(name);
    entries.push({
      name,
      safe: "path" in s ? s.path : null,
      unsafeReason: "reason" in s ? s.reason : undefined,
      dir,
      method,
      flags,
      crc,
      compressed,
      size,
      offset,
      symlink,
      encrypted: (flags & 1) === 1,
    });
  }
  return { entries, fileSize };
}

async function withZip<T>(path: string, limits: ZipLimits, fn: (fh: FileHandle, d: Directory) => Promise<T>): Promise<T> {
  let fh: FileHandle;
  try {
    fh = await open(path, "r");
  } catch {
    throw new ZipError("Couldn't open the archive.");
  }
  try {
    return await fn(fh, await readDirectory(fh, limits));
  } finally {
    await fh.close();
  }
}

// ---------- entry data ----------

async function dataStart(fh: FileHandle, e: Entry, fileSize: number) {
  const h = await readAt(fh, e.offset, 30);
  if (h.length < 30 || h.readUInt32LE(0) !== 0x04034b50) throw new ZipError(`"${e.name}" is damaged in this archive.`);
  const start = e.offset + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
  if (start + e.compressed > fileSize) throw new ZipError(`"${e.name}" is truncated: the archive is incomplete.`);
  return start;
}

interface StreamLimits {
  /** Max bytes this entry may produce. */
  max: number;
  ratio: number;
  onBytes?(n: number): void;
}

/**
 * Streams an entry's inflated bytes to `sink`. Throws if the actual output exceeds the declared size, the
 * compression ratio limit, or `max`, and verifies the CRC at the end.
 */
async function streamEntry(path: string, fh: FileHandle, fileSize: number, e: Entry, lim: StreamLimits, sink: (chunk: Uint8Array) => void | Promise<void>) {
  if (e.method !== 0 && e.method !== 8) throw new ZipError(`"${e.name}" uses an unsupported compression method (${e.method}).`, "unsupported");
  const start = await dataStart(fh, e, fileSize);
  let produced = 0;
  let crc = 0;
  let err: Error | null = null;
  const pending: Uint8Array[] = [];
  const onData = (chunk: Uint8Array) => {
    if (err) return;
    produced += chunk.length;
    if (produced > e.size) err = new ZipError(`"${e.name}" inflates to more than its declared size. The archive may be malicious, so extraction stopped.`, "limit");
    else if (produced > lim.max) err = new ZipError("The archive expands beyond the allowed size, so extraction stopped.", "limit");
    else if (produced > RATIO_FLOOR && produced / Math.max(1, e.compressed) > lim.ratio)
      err = new ZipError(`"${e.name}" has a suspicious compression ratio (possible ZIP bomb), so extraction stopped.`, "limit");
    if (err) return;
    crc = crcUpdate(crc, chunk);
    pending.push(chunk);
  };
  const inflater = e.method === 8 ? new Inflate((chunk) => onData(chunk)) : null;
  if (e.compressed > 0) {
    const rs = createReadStream(path, { start, end: start + e.compressed - 1, highWaterMark: 256 * 1024 });
    try {
      for await (const raw of rs) {
        const chunk = raw as Buffer;
        if (inflater) inflater.push(chunk, false);
        else onData(new Uint8Array(chunk));
        if (err) break;
        while (pending.length) {
          const c = pending.shift()!;
          lim.onBytes?.(c.length);
          await sink(c);
        }
      }
    } finally {
      rs.destroy();
    }
  }
  if (!err && inflater) {
    try {
      inflater.push(new Uint8Array(0), true);
    } catch {
      err = new ZipError(`"${e.name}" is damaged in this archive.`);
    }
  }
  if (err) throw err;
  while (pending.length) {
    const c = pending.shift()!;
    lim.onBytes?.(c.length);
    await sink(c);
  }
  if (produced !== e.size) throw new ZipError(`"${e.name}" is damaged: its size doesn't match the archive's record.`);
  if (crc !== e.crc) throw new ZipError(`"${e.name}" is damaged: checksum mismatch.`);
}

async function readEntry(path: string, fh: FileHandle, fileSize: number, e: Entry, max: number, ratio = DROP_LIMITS.zipMaxRatio): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  await streamEntry(path, fh, fileSize, e, { max, ratio }, (c) => {
    parts.push(c);
  });
  return Buffer.concat(parts);
}

// ---------- type labels ----------

const TYPE_LABELS: [RegExp, string][] = [
  [/\.(png|jpe?g|webp|gif|bmp|tiff?|heic|svg|ico)$/i, "Image"],
  [/\.pdf$/i, "PDF"],
  [/\.(docx?|rtf|odt)$/i, "Document"],
  [/\.(xlsx?|csv|tsv|ods)$/i, "Spreadsheet"],
  [/\.(pptx?|odp|key)$/i, "Presentation"],
  [/\.(txt|md|log|ini|cfg)$/i, "Text"],
  [/\.(mp3|wav|m4a|aac|ogg|flac|wma)$/i, "Audio"],
  [/\.(mp4|mov|mkv|avi|webm|wmv)$/i, "Video"],
  [NESTED, "Archive"],
  [/\.(exe|msi|bat|cmd|ps1|vbs|js|jar|scr|com|dll|sh)$/i, "Program/script"],
  [/\.(json|xml|html?|css|ya?ml|toml)$/i, "Data/markup"],
  [/\.(ts|tsx|jsx|py|java|c|cpp|h|cs|go|rs|rb|php|swift|kt|sql)$/i, "Code"],
];

export function typeLabel(name: string, dir = false) {
  if (dir) return "Folder";
  for (const [re, label] of TYPE_LABELS) if (re.test(name)) return label;
  const ext = extname(name).slice(1);
  return ext ? ext.toUpperCase() : "File";
}

// ---------- inspect ----------

export async function zipInspect(p: { path: string }, progress?: Progress) {
  progress?.("Reading the archive…");
  return withZip(p.path, DEFAULT_LIMITS, async (_fh, d) => {
    const warnings: string[] = [];
    let totalSize = 0;
    let compressedSize = 0;
    let files = 0;
    let dirs = 0;
    let encrypted = 0;
    let nested = 0;
    const entries: ZipEntryInfo[] = d.entries.map((e) => {
      if (e.dir) dirs++;
      else {
        files++;
        totalSize += e.size;
        compressedSize += e.compressed;
      }
      if (e.encrypted) encrypted++;
      if (!e.dir && NESTED.test(e.name)) nested++;
      if (!e.safe) warnings.push(`"${e.name}" has an unsafe name (${e.unsafeReason}) and won't be extracted.`);
      if (e.symlink) warnings.push(`"${e.name}" is a symbolic link and won't be extracted.`);
      return { path: e.safe ?? e.name, size: e.size, compressed: e.compressed, dir: e.dir, type: typeLabel(e.name, e.dir) };
    });
    if (encrypted) warnings.push(`${encrypted} file(s) are password-protected and can't be extracted.`);
    if (nested) warnings.push(`${nested} nested archive(s) inside. They're kept as files and not expanded.`);
    const programs = entries.filter((e) => e.type === "Program/script").length;
    if (programs) warnings.push(`${programs} program/script file(s) inside. NotchDrop never runs them; be careful opening them.`);
    if (totalSize > DROP_LIMITS.zipMaxTotal) warnings.push("The declared contents exceed NotchDrop's extraction limit.");
    return { entries, totalSize, compressedSize, files, dirs, encrypted, nested, warnings: warnings.slice(0, 50) };
  });
}

// ---------- extract ----------

export async function zipExtract(p: { path: string; dest: string; limits?: Partial<ZipLimits> }, progress?: Progress) {
  const limits = { ...DEFAULT_LIMITS, ...p.limits };
  const dest = resolve(p.dest);
  const partial = `${dest}.partial`;
  return withZip(p.path, limits, async (fh, d) => {
    const skipped: { path: string; reason: string }[] = [];
    const declared = d.entries.reduce((n, e) => n + (e.dir ? 0 : e.size), 0);
    if (declared > limits.maxTotal) throw new ZipError(`This archive would expand to ${(declared / 1024 ** 3).toFixed(1)} GB, over the ${(limits.maxTotal / 1024 ** 3).toFixed(0)} GB limit.`, "limit");
    await rm(partial, { recursive: true, force: true });
    await mkdir(partial, { recursive: true });
    const root = resolve(partial);
    let bytes = 0;
    let files = 0;
    const seen = new Set<string>();
    try {
      for (const e of d.entries) {
        if (!e.safe) {
          skipped.push({ path: e.name, reason: e.unsafeReason ?? "unsafe name" });
          continue;
        }
        if (e.symlink) {
          skipped.push({ path: e.name, reason: "symbolic link" });
          continue;
        }
        if (e.encrypted) {
          skipped.push({ path: e.name, reason: "password-protected" });
          continue;
        }
        const target = resolve(root, ...e.safe.split("/"));
        // Belt and braces: the resolved path must stay inside the destination.
        if (!target.startsWith(root + sep)) {
          skipped.push({ path: e.name, reason: "path traversal" });
          continue;
        }
        if (e.dir) {
          await mkdir(target, { recursive: true });
          continue;
        }
        const key = target.toLowerCase();
        if (seen.has(key)) {
          skipped.push({ path: e.name, reason: "duplicate name" });
          continue;
        }
        seen.add(key);
        if (e.method !== 0 && e.method !== 8) {
          skipped.push({ path: e.name, reason: `unsupported compression (${e.method})` });
          continue;
        }
        await mkdir(dirname(target), { recursive: true });
        const out = await open(target, "w");
        try {
          await streamEntry(
            p.path,
            fh,
            d.fileSize,
            e,
            {
              max: limits.maxTotal - bytes,
              ratio: limits.maxRatio,
              onBytes: (n) => {
                bytes += n;
                if (declared) progress?.("Extracting…", Math.min(99, Math.round((bytes / declared) * 100)));
              },
            },
            async (c) => {
              await out.write(c);
            },
          );
        } finally {
          await out.close();
        }
        files++;
      }
      await rename(partial, dest);
    } catch (err) {
      await rm(partial, { recursive: true, force: true });
      throw err;
    }
    progress?.("Extracted", 100);
    return { files, bytes, skipped, folder: dest };
  });
}

// ---------- text extraction ----------

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|xml|html?|ya?ml|toml|ini|cfg|log|srt|vtt|css|scss|js|jsx|ts|tsx|py|java|c|cpp|h|hpp|cs|go|rs|rb|php|swift|kt|sql|sh|ps1|bat)$/i;
const OFFICE_EXT = /\.(docx|pptx|xlsx)$/i;

function decodeXml(s: string) {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

function xmlRuns(xml: string, tag: string, paraTag: string) {
  return xml
    .split(new RegExp(`</${paraTag}>`))
    .map((para) => [...para.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`, "g"))].map((m) => decodeXml(m[1])).join(""))
    .filter((l) => l.trim())
    .join("\n");
}

/** Simple, self-contained text extraction for an Office file held in memory. */
export function officeBufferText(name: string, buf: Uint8Array): string {
  let total = 0;
  const files = unzipSync(buf, {
    filter: (f) => {
      const want = /^(word\/document\.xml|ppt\/slides\/slide\d+\.xml|xl\/sharedStrings\.xml|xl\/worksheets\/sheet\d+\.xml)$/.test(f.name);
      if (!want) return false;
      total += f.originalSize;
      if (total > 64 * 1024 * 1024) throw new ZipError(`"${name}" expands too much to read.`, "limit");
      return true;
    },
  });
  const ext = extname(name).toLowerCase();
  if (ext === ".docx") return files["word/document.xml"] ? xmlRuns(strFromU8(files["word/document.xml"]), "w:t", "w:p") : "";
  if (ext === ".pptx") {
    return Object.keys(files)
      .filter((k) => k.startsWith("ppt/slides/"))
      .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]))
      .map((k, i) => `Slide ${i + 1}:\n${xmlRuns(strFromU8(files[k]), "a:t", "a:p")}`)
      .join("\n\n");
  }
  const shared = files["xl/sharedStrings.xml"] ? [...strFromU8(files["xl/sharedStrings.xml"]).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((t) => decodeXml(t[1])).join("")) : [];
  return Object.keys(files)
    .filter((k) => k.startsWith("xl/worksheets/"))
    .sort()
    .map((k) => {
      const rows = [...strFromU8(files[k]).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((r) =>
        [...r[1].matchAll(/<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)]
          .map((c) => {
            const attrs = c[1];
            const body = c[2] ?? "";
            const v = /<v>([^<]*)<\/v>/.exec(body)?.[1];
            if (/t="s"/.test(attrs) && v !== undefined) return shared[Number(v)] ?? "";
            if (/t="inlineStr"/.test(attrs)) return [...body.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((t) => decodeXml(t[1])).join("");
            return v !== undefined ? decodeXml(v) : "";
          })
          .join("\t"),
      );
      return rows.join("\n");
    })
    .join("\n\n");
}

export async function pdfBufferText(buf: Uint8Array, maxPages = 200): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: false, disableFontFace: true, verbosity: 0 });
  const doc = await task.promise;
  try {
    const out: string[] = [];
    for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
      const page = await doc.getPage(n);
      const tc = await page.getTextContent();
      out.push(
        (tc.items as { str?: string; hasEOL?: boolean }[])
          .map((i) => (i.str ?? "") + (i.hasEOL ? "\n" : " "))
          .join("")
          .replace(/[ \t]+/g, " ")
          .trim(),
      );
      page.cleanup();
    }
    return out.join("\n\n");
  } finally {
    await task.destroy();
  }
}

function looksBinary(b: Buffer) {
  const n = Math.min(b.length, 8000);
  for (let i = 0; i < n; i++) if (b[i] === 0) return true;
  return false;
}

/** Text of one entry, or null when it isn't a readable document. */
async function entryText(path: string, fh: FileHandle, fileSize: number, e: Entry, maxEntryBytes: number): Promise<string | null> {
  const name = e.safe ?? e.name;
  if (TEXT_EXT.test(name)) {
    const buf = await readEntry(path, fh, fileSize, e, maxEntryBytes);
    if (looksBinary(buf)) return null;
    return buf.toString("utf8").replace(/^﻿/, "");
  }
  if (OFFICE_EXT.test(name)) return officeBufferText(name, await readEntry(path, fh, fileSize, e, maxEntryBytes));
  if (/\.pdf$/i.test(name)) return pdfBufferText(await readEntry(path, fh, fileSize, e, maxEntryBytes));
  return null;
}

const readable = (e: Entry) => !e.dir && e.safe && !e.symlink && !e.encrypted && (e.method === 0 || e.method === 8) && (TEXT_EXT.test(e.name) || OFFICE_EXT.test(e.name) || /\.pdf$/i.test(e.name));
const MAX_ENTRY_BYTES = 50 * 1024 * 1024;

export async function zipReadTexts(p: { path: string; maxBytes: number; maxFiles: number }, progress?: Progress) {
  return withZip(p.path, DEFAULT_LIMITS, async (fh, d) => {
    const docs: { path: string; text: string }[] = [];
    const skipped: string[] = [];
    const candidates = d.entries.filter((e) => !e.dir);
    let used = 0;
    let i = 0;
    for (const e of candidates) {
      i++;
      const name = e.safe ?? e.name;
      if (!readable(e) || e.size > MAX_ENTRY_BYTES) {
        skipped.push(name);
        continue;
      }
      if (docs.length >= p.maxFiles || used >= p.maxBytes) {
        skipped.push(name);
        continue;
      }
      progress?.(`Reading ${name}…`, Math.round((i / candidates.length) * 100));
      try {
        const text = (await entryText(p.path, fh, d.fileSize, e, MAX_ENTRY_BYTES))?.trim();
        if (!text) {
          skipped.push(name);
          continue;
        }
        const room = p.maxBytes - used;
        const clipped = text.length > room ? `${text.slice(0, room)}\n…(truncated)` : text;
        used += clipped.length;
        docs.push({ path: name, text: clipped });
      } catch (err) {
        if (err instanceof ZipError && err.code === "limit") throw err;
        skipped.push(name);
      }
    }
    return { docs, skipped };
  });
}

export async function zipSearch(p: { path: string; query: string; maxResults: number }, progress?: Progress) {
  const q = p.query.trim().toLowerCase();
  if (!q) throw new ZipError("Type something to search for.");
  return withZip(p.path, DEFAULT_LIMITS, async (fh, d) => {
    const matches: { path: string; type: "name" | "content"; snippet?: string }[] = [];
    let searched = 0;
    const files = d.entries.filter((e) => !e.dir);
    for (const e of d.entries) {
      const name = e.safe ?? e.name;
      if (posix.basename(name.replace(/\/$/, "")).toLowerCase().includes(q) || name.toLowerCase().includes(q)) matches.push({ path: name, type: "name" });
      if (matches.length >= p.maxResults) return { matches, searched };
    }
    let i = 0;
    for (const e of files) {
      i++;
      if (!readable(e) || e.size > MAX_ENTRY_BYTES) continue;
      progress?.(`Searching ${e.safe}…`, Math.round((i / files.length) * 100));
      let text: string | null = null;
      try {
        text = await entryText(p.path, fh, d.fileSize, e, MAX_ENTRY_BYTES);
      } catch (err) {
        if (err instanceof ZipError && err.code === "limit") throw err;
        continue;
      }
      searched++;
      if (!text) continue;
      const lower = text.toLowerCase();
      const at = lower.indexOf(q);
      if (at < 0) continue;
      const from = Math.max(0, at - 60);
      const to = Math.min(text.length, at + q.length + 60);
      const snippet = `${from > 0 ? "…" : ""}${text.slice(from, to).replace(/\s+/g, " ").trim()}${to < text.length ? "…" : ""}`;
      matches.push({ path: e.safe!, type: "content", snippet });
      if (matches.length >= p.maxResults) break;
    }
    return { matches, searched };
  });
}
