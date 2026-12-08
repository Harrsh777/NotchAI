import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument, PDFName } from "pdf-lib";
import { DROP_LIMITS } from "../../../shared/drop";
import { packageDir } from "../paths";
import type { Block } from "../job-types";

/**
 * PDF engine (runs on the worker thread): pdf.js for parsing, text positions and rendering (@napi-rs/canvas),
 * pdf-lib for writing. Text order, paragraphs, columns, headings and tables are reconstructed from glyph
 * positions, since PDFs don't store reading order.
 */

type Progress = (stage: string, percent?: number) => void;
const noop: Progress = () => {};

// ---------- loading ----------

let pdfjsMod: any = null;
async function pdfjs(): Promise<any> {
  if (!pdfjsMod) pdfjsMod = await import("pdfjs-dist/legacy/build/pdf.mjs");
  return pdfjsMod;
}

function codedError(message: string, code: string) {
  const e = new Error(message) as Error & { code: string };
  e.code = code;
  return e;
}

async function openPdf(path: string): Promise<any> {
  const lib = await pdfjs();
  const dir = packageDir("pdfjs-dist").replace(/\\/g, "/");
  const data = new Uint8Array(await readFile(path));
  const task = lib.getDocument({
    data,
    standardFontDataUrl: `${dir}/standard_fonts/`,
    cMapUrl: `${dir}/cmaps/`,
    cMapPacked: true,
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    // destroy() lives on the loading task; keep it reachable from the document.
    doc.__close = () => task.destroy();
    if (doc.numPages > DROP_LIMITS.maxPdfPages) {
      await task.destroy();
      throw codedError(`This PDF has ${doc.numPages} pages. NotchDrop handles up to ${DROP_LIMITS.maxPdfPages}.`, "limit");
    }
    return doc;
  } catch (err) {
    void task.destroy().catch(() => {});
    const name = (err as Error)?.name;
    if (name === "PasswordException") throw codedError("This PDF is password-protected. Remove the password and drop it again.", "encrypted");
    if (name === "InvalidPDFException" || name === "FormatError" || name === "UnknownErrorException")
      throw codedError("This PDF is damaged or isn't a valid PDF.", "invalid");
    throw err;
  }
}

async function closePdf(doc: any) {
  try {
    await doc.__close?.();
  } catch {
    /* already closed */
  }
}

async function withPdf<T>(path: string, fn: (doc: any) => Promise<T>): Promise<T> {
  const doc = await openPdf(path);
  try {
    return await fn(doc);
  } finally {
    await closePdf(doc);
  }
}

// ---------- rendering ----------

async function renderPage(page: any, scale: number) {
  const { createCanvas } = await import("@napi-rs/canvas");
  let vp = page.getViewport({ scale });
  // Cap at ~40 MP per page so a huge poster page can't exhaust memory.
  const maxPixels = 40_000_000;
  if (vp.width * vp.height > maxPixels) vp = page.getViewport({ scale: scale * Math.sqrt(maxPixels / (vp.width * vp.height)) });
  const canvas = createCanvas(Math.max(1, Math.floor(vp.width)), Math.max(1, Math.floor(vp.height)));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
  page.cleanup();
  return canvas;
}

export async function pdfInfo(p: { path: string }, _progress: Progress = noop): Promise<{ pages: number; title?: string; encrypted: boolean; thumb?: string }> {
  let doc: any;
  try {
    doc = await openPdf(p.path);
  } catch (err) {
    if ((err as { code?: string }).code === "encrypted") return { pages: 0, encrypted: true };
    throw err;
  }
  try {
    const meta = await doc.getMetadata().catch(() => null);
    const title = (meta?.info?.Title as string | undefined)?.trim() || undefined;
    let thumb: string | undefined;
    try {
      const page = await doc.getPage(1);
      const vp1 = page.getViewport({ scale: 1 });
      const canvas = await renderPage(page, 220 / vp1.width);
      thumb = `data:image/png;base64,${canvas.toBuffer("image/png").toString("base64")}`;
    } catch {
      /* thumbnail is optional */
    }
    return { pages: doc.numPages, title, encrypted: false, thumb };
  } finally {
    await closePdf(doc);
  }
}

export async function pdfRender(
  p: { path: string; pages?: number[]; dpi: number; format: "png" | "jpg"; quality?: number; outDir: string; stem: string },
  progress: Progress = noop,
): Promise<{ files: string[] }> {
  await mkdir(p.outDir, { recursive: true });
  return withPdf(p.path, async (doc) => {
    const pages = (p.pages?.length ? p.pages : Array.from({ length: doc.numPages }, (_, i) => i + 1)).filter((n) => n >= 1 && n <= doc.numPages);
    const dpi = Math.min(600, Math.max(36, p.dpi || 150));
    const files: string[] = [];
    for (let i = 0; i < pages.length; i++) {
      progress(`Rendering page ${pages[i]}…`, Math.round((i / pages.length) * 100));
      const page = await doc.getPage(pages[i]);
      const canvas = await renderPage(page, dpi / 72);
      const buf = p.format === "jpg" ? canvas.toBuffer("image/jpeg", Math.min(100, Math.max(10, p.quality ?? 88))) : canvas.toBuffer("image/png");
      const file = join(p.outDir, `${p.stem}-p${pages[i]}.${p.format}`);
      await writeFile(file, buf);
      files.push(file);
    }
    progress("Rendered", 100);
    return { files };
  });
}

// ---------- text geometry ----------

interface Item {
  str: string;
  x: number;
  y: number; // baseline, top-down
  w: number;
  size: number;
}

interface Segment {
  x0: number;
  x1: number;
  text: string;
  size: number;
}

interface Line {
  y: number;
  size: number;
  x0: number;
  x1: number;
  segments: Segment[];
  text: string;
}

async function pageItems(lib: any, page: any): Promise<{ items: Item[]; width: number; height: number }> {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const items: Item[] = [];
  for (const it of tc.items as any[]) {
    if (typeof it.str !== "string" || !it.str.trim()) continue;
    const t = lib.Util.transform(vp.transform, it.transform);
    const size = Math.hypot(t[2], t[3]) || it.height || 10;
    // Width is in text space; scale it by the horizontal scale of the viewport transform.
    const w = (it.width ?? 0) * Math.hypot(vp.transform[0], vp.transform[1]);
    items.push({ str: it.str, x: t[4], y: t[5], w, size });
  }
  return { items, width: vp.width, height: vp.height };
}

function buildLines(items: Item[]): Line[] {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: Item[][] = [];
  for (const it of sorted) {
    const row = rows[rows.length - 1];
    if (row) {
      const ry = row[0].y;
      const tol = Math.max(2, Math.min(row[0].size, it.size) * 0.45);
      if (Math.abs(it.y - ry) <= tol) {
        row.push(it);
        continue;
      }
    }
    rows.push([it]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const size = median(row.map((r) => r.size));
    const segments: Segment[] = [];
    for (const it of row) {
      const seg = segments[segments.length - 1];
      const gap = seg ? it.x - seg.x1 : Infinity;
      // A gap of ~1.5 em or more separates cells/columns; smaller gaps are word spaces.
      if (seg && gap < size * 1.5) {
        const space = gap > size * 0.15 && !seg.text.endsWith(" ") && !it.str.startsWith(" ") ? " " : "";
        seg.text += space + it.str;
        seg.x1 = Math.max(seg.x1, it.x + it.w);
      } else segments.push({ x0: it.x, x1: it.x + it.w, text: it.str, size: it.size });
    }
    for (const s of segments) s.text = s.text.replace(/\s+/g, " ").trim();
    const segs = segments.filter((s) => s.text);
    return {
      y: median(row.map((r) => r.y)),
      size,
      x0: Math.min(...segs.map((s) => s.x0)),
      x1: Math.max(...segs.map((s) => s.x1)),
      segments: segs,
      text: segs.map((s) => s.text).join("  "),
    };
  }).filter((l) => l.segments.length);
}

function median(v: number[]) {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Finds a vertical gutter that splits most lines into a left and right column. */
function findGutter(lines: Line[], width: number): number | null {
  if (lines.length < 8) return null;
  let best: { x: number; score: number } | null = null;
  for (let x = width * 0.35; x <= width * 0.65; x += width / 100) {
    let both = 0;
    let crossing = 0;
    for (const l of lines) {
      if (l.segments.some((s) => s.x0 < x && s.x1 > x)) crossing++;
      else if (l.segments.some((s) => s.x1 <= x) && l.segments.some((s) => s.x0 >= x)) both++;
    }
    const score = both - crossing * 2;
    if (both >= lines.length * 0.4 && (!best || score > best.score)) best = { x, score };
  }
  return best && best.score > 0 ? best.x : null;
}

/** Reorders lines into reading order: full-width lines stay in place, columns are read left then right. */
function readingOrder(lines: Line[], width: number): Line[] {
  const gutter = findGutter(lines, width);
  if (gutter === null) return lines;
  const out: Line[] = [];
  let left: Line[] = [];
  let right: Line[] = [];
  const flush = () => {
    out.push(...left, ...right);
    left = [];
    right = [];
  };
  const part = (l: Line, segs: Segment[]): Line => ({ ...l, segments: segs, x0: Math.min(...segs.map((s) => s.x0)), x1: Math.max(...segs.map((s) => s.x1)), text: segs.map((s) => s.text).join("  ") });
  for (const l of lines) {
    if (l.segments.some((s) => s.x0 < gutter && s.x1 > gutter)) {
      flush();
      out.push(l);
      continue;
    }
    const ls = l.segments.filter((s) => s.x1 <= gutter);
    const rs = l.segments.filter((s) => s.x0 >= gutter);
    if (ls.length) left.push(part(l, ls));
    if (rs.length) right.push(part(l, rs));
  }
  flush();
  return out;
}

// ---------- tables ----------

interface TableRun {
  start: number;
  end: number; // exclusive
  y: number;
  rows: string[][];
}

function overlaps(a: Segment, b: Segment, tol: number) {
  return a.x0 - tol <= b.x1 && b.x0 - tol <= a.x1;
}

/** Rows of 2+ cells whose cells line up (left, right or centre aligned) with the rows around them. */
function detectTables(lines: Line[]): TableRun[] {
  const runs: TableRun[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].segments.length < 2) {
      i++;
      continue;
    }
    const tol = Math.max(4, lines[i].size * 0.6);
    let j = i + 1;
    while (j < lines.length) {
      const segs = lines[j].segments;
      if (segs.length < 2 || lines[j].y - lines[j - 1].y > lines[j].size * 3.5) break;
      const prev = lines[j - 1].segments;
      const aligned = segs.filter((s) => prev.some((q) => overlaps(s, q, tol) || Math.abs(s.x0 - q.x0) <= tol || Math.abs(s.x1 - q.x1) <= tol)).length;
      if (aligned / segs.length < 0.6) break;
      j++;
    }
    if (j - i >= 2) {
      const run = lines.slice(i, j);
      // Columns come from the row with the most cells; every cell goes to the column it overlaps most.
      const ref = run.reduce((a, l) => (l.segments.length > a.segments.length ? l : a)).segments;
      const cols = ref.map((s) => ({ x0: s.x0, x1: s.x1 }));
      for (const l of run) for (const s of l.segments) {
        const c = nearest(cols, s);
        cols[c].x0 = Math.min(cols[c].x0, s.x0);
        cols[c].x1 = Math.max(cols[c].x1, s.x1);
      }
      const rows = run.map((l) => {
        const row = new Array(cols.length).fill("");
        for (const s of l.segments) {
          const k = nearest(cols, s);
          row[k] = row[k] ? `${row[k]} ${s.text}` : s.text;
        }
        return row;
      });
      const cells = rows.flat().filter((c) => c);
      const filled = cells.length / Math.max(1, rows.length * cols.length);
      const avgWords = cells.reduce((n, c) => n + c.split(/\s+/).length, 0) / Math.max(1, cells.length);
      const sentences = cells.filter((c) => /[.!?]$/.test(c) && c.split(/\s+/).length >= 4).length / Math.max(1, cells.length);
      // Columns of sentences are a page layout, not a table.
      const prose = cols.length <= 3 && (avgWords > 6 || sentences > 0.5);
      if (cols.length >= 2 && filled >= 0.5 && !prose) {
        runs.push({ start: i, end: j, y: lines[i].y, rows });
        i = j;
        continue;
      }
    }
    i++;
  }
  return runs;
}

function nearest(cols: { x0: number; x1: number }[], s: Segment) {
  let best = 0;
  let score = -Infinity;
  const mid = (s.x0 + s.x1) / 2;
  cols.forEach((c, k) => {
    const ov = Math.min(c.x1, s.x1) - Math.max(c.x0, s.x0);
    const sc = ov > 0 ? ov : -Math.abs((c.x0 + c.x1) / 2 - mid);
    if (sc > score) {
      score = sc;
      best = k;
    }
  });
  return best;
}

// ---------- paragraphs ----------

const BULLET = /^(?:[•●▪◦‣■□➢►–\-*]|\(?\d{1,3}[.)]|\(?[a-z][.)])\s+/;

interface Para {
  lines: Line[];
  size: number;
}

function paragraphs(lines: Line[]): Para[] {
  const gaps: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const g = lines[i].y - lines[i - 1].y;
    if (g > 0) gaps.push(g);
  }
  // Normal line spacing: the typical gap between lines that are close together (not paragraph gaps).
  const size = median(lines.map((l) => l.size)) || 11;
  const lineGap = median(gaps.filter((g) => g <= size * 1.9)) || size * 1.2;
  const out: Para[] = [];
  let cur: Para | null = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const prev = lines[i - 1];
    const gap = prev ? l.y - prev.y : 0;
    const newPara =
      !cur ||
      gap > lineGap * 1.45 ||
      gap < 0 ||
      Math.abs(l.size - cur.size) > cur.size * 0.12 ||
      BULLET.test(l.text) ||
      (prev && /[.:!?]$/.test(prev.text) && l.x0 > prev.x0 + l.size * 1.5);
    if (newPara) {
      cur = { lines: [l], size: l.size };
      out.push(cur);
    } else cur!.lines.push(l);
  }
  return out;
}

function joinLines(lines: Line[], sep: string) {
  let s = "";
  for (const l of lines) {
    if (!s) s = l.text;
    else if (sep === " " && /[a-z]-$/.test(s) && /^[a-z]/.test(l.text)) s = s.slice(0, -1) + l.text;
    else s += sep + l.text;
  }
  return s;
}

async function pageStructure(lib: any, doc: any, n: number) {
  const page = await doc.getPage(n);
  const { items, width } = await pageItems(lib, page);
  page.cleanup();
  const lines = readingOrder(buildLines(items), width);
  return { lines, width };
}

async function hasImage(lib: any, doc: any, n: number) {
  const page = await doc.getPage(n);
  try {
    const ops = await page.getOperatorList();
    const OPS = lib.OPS;
    return ops.fnArray.some((f: number) => f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject || f === OPS.paintImageXObjectRepeat || f === OPS.paintImageMaskXObject);
  } finally {
    page.cleanup();
  }
}

export async function pdfText(p: { path: string; maxPages?: number }, progress: Progress = noop): Promise<{ pages: { n: number; text: string; chars: number; scanned: boolean }[] }> {
  const lib = await pdfjs();
  return withPdf(p.path, async (doc) => {
    const total = Math.min(doc.numPages, p.maxPages ?? Infinity);
    const pages = [];
    for (let n = 1; n <= total; n++) {
      if (n === 1 || n % 5 === 0) progress(`Reading page ${n} of ${total}…`, Math.round(((n - 1) / total) * 100));
      const { lines } = await pageStructure(lib, doc, n);
      const text = paragraphs(lines)
        .map((para) => joinLines(para.lines, "\n"))
        .join("\n\n");
      const chars = text.replace(/\s/g, "").length;
      // Little or no text: it's a scan only if the page actually paints an image (blank pages aren't).
      const scanned = chars < 25 && (await hasImage(lib, doc, n));
      pages.push({ n, text, chars, scanned });
    }
    progress("Read all pages", 100);
    return { pages };
  });
}

export async function pdfTables(p: { path: string }, progress: Progress = noop): Promise<{ tables: { page: number; rows: string[][] }[] }> {
  const lib = await pdfjs();
  return withPdf(p.path, async (doc) => {
    const tables: { page: number; rows: string[][] }[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      progress(`Looking for tables on page ${n}…`, Math.round(((n - 1) / doc.numPages) * 100));
      const page = await doc.getPage(n);
      const { items } = await pageItems(lib, page);
      page.cleanup();
      // Tables are found on the raw lines (before column reordering, which would split table rows).
      for (const t of detectTables(buildLines(items))) tables.push({ page: n, rows: t.rows });
    }
    return { tables };
  });
}

export async function pdfLayout(p: { path: string }, progress: Progress = noop): Promise<{ pages: { n: number; blocks: Block[] }[] }> {
  const lib = await pdfjs();
  return withPdf(p.path, async (doc) => {
    const raw: { n: number; lines: Line[]; tables: TableRun[] }[] = [];
    const sizes: number[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      progress(`Reading layout of page ${n}…`, Math.round(((n - 1) / doc.numPages) * 90));
      const page = await doc.getPage(n);
      const { items, width } = await pageItems(lib, page);
      page.cleanup();
      const base = buildLines(items);
      const tables = detectTables(base);
      // Lines that belong to a table are emitted as the table; the rest go through column ordering.
      const inTable = new Set<number>();
      for (const t of tables) for (let i = t.start; i < t.end; i++) inTable.add(i);
      const rest = readingOrder(base.filter((_, i) => !inTable.has(i)), width);
      raw.push({ n, lines: rest, tables });
      for (const l of rest) for (let k = 0; k < Math.min(20, l.text.length); k++) sizes.push(l.size);
    }
    const body = median(sizes) || 11;
    const pages = raw.map(({ n, lines, tables }) => {
      const blocks: { y: number; block: Block }[] = [];
      let list: { y: number; block: Extract<Block, { type: "list" }> } | null = null;
      for (const para of paragraphs(lines)) {
        const text = joinLines(para.lines, " ").trim();
        if (!text) continue;
        const ratio = para.size / body;
        const y = para.lines[0].y;
        if (ratio >= 1.15 && text.length <= 160 && para.lines.length <= 3) {
          list = null;
          blocks.push({ y, block: { type: "heading", level: ratio >= 1.6 ? 1 : ratio >= 1.3 ? 2 : 3, text } });
          continue;
        }
        const m = BULLET.exec(text);
        if (m) {
          const ordered = /\d|[a-z][.)]/.test(m[0]) && !/^[–\-*•]/.test(m[0]);
          const item = text.slice(m[0].length).trim();
          if (list && list.block.ordered === ordered) list.block.items.push(item);
          else {
            list = { y, block: { type: "list", ordered, items: [item] } };
            blocks.push(list);
          }
          continue;
        }
        list = null;
        blocks.push({ y, block: { type: "paragraph", text } });
      }
      // Tables go back in at their vertical position (before the first text block below them).
      const pending = [...tables].sort((x, z) => x.y - z.y);
      const out: Block[] = [];
      for (const b of blocks) {
        while (pending.length && pending[0].y <= b.y) out.push({ type: "table", rows: pending.shift()!.rows });
        out.push(b.block);
      }
      for (const t of pending) out.push({ type: "table", rows: t.rows });
      return { n, blocks: out };
    });
    progress("Layout ready", 100);
    return { pages };
  });

}

// ---------- images ----------

export async function pdfImages(p: { path: string; outDir: string; stem: string; minSize: number }, progress: Progress = noop): Promise<{ files: string[] }> {
  const lib = await pdfjs();
  const sharp = (await import("sharp")).default;
  await mkdir(p.outDir, { recursive: true });
  const OPS = lib.OPS;
  const wanted = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageXObjectRepeat]);
  return withPdf(p.path, async (doc) => {
    const files: string[] = [];
    const seen = new Set<string>();
    for (let n = 1; n <= doc.numPages; n++) {
      progress(`Looking for images on page ${n}…`, Math.round(((n - 1) / doc.numPages) * 100));
      const page = await doc.getPage(n);
      const ops = await page.getOperatorList();
      let k = 0;
      for (let i = 0; i < ops.fnArray.length; i++) {
        if (!wanted.has(ops.fnArray[i])) continue;
        const arg = ops.argsArray[i]?.[0];
        let img: any = null;
        try {
          if (typeof arg === "string") {
            const store = arg.startsWith("g_") ? page.commonObjs : page.objs;
            img = await new Promise((resolve) => {
              try {
                store.get(arg, resolve);
              } catch {
                resolve(null);
              }
              setTimeout(() => resolve(null), 5000);
            });
          } else img = arg;
        } catch {
          img = null;
        }
        if (!img || !img.width || !img.height || Math.max(img.width, img.height) < p.minSize) continue;
        const png = await imageToPng(sharp, img);
        if (!png) continue;
        const hash = createHash("sha1").update(png).digest("hex");
        if (seen.has(hash)) continue;
        seen.add(hash);
        const file = join(p.outDir, `${p.stem}-p${n}-img${++k}.png`);
        await writeFile(file, png);
        files.push(file);
      }
      page.cleanup();
    }
    progress("Done", 100);
    return { files };
  });
}

async function imageToPng(sharp: any, img: { width: number; height: number; kind?: number; data?: Uint8ClampedArray | Uint8Array; bitmap?: any }): Promise<Buffer | null> {
  const { width, height } = img;
  if (!img.data) return null;
  const data = Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength);
  let channels: 1 | 3 | 4;
  let raw: Buffer;
  if (img.kind === 1) {
    // 1 bit per pixel, rows padded to bytes; a set bit is white.
    const rowBytes = (width + 7) >> 3;
    raw = Buffer.alloc(width * height);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) raw[y * width + x] = data[y * rowBytes + (x >> 3)] & (0x80 >> (x & 7)) ? 255 : 0;
    channels = 1;
  } else if (img.kind === 2) {
    raw = data;
    channels = 3;
  } else {
    raw = data;
    channels = 4;
  }
  if (raw.length < width * height * channels) return null;
  return sharp(raw, { raw: { width, height, channels } }).png().toBuffer();
}

// ---------- compression ----------

export async function pdfCompress(
  p: { path: string; out: string; mode: "lossless" | "strong"; quality: number; dpi?: number },
  progress: Progress = noop,
): Promise<{ size: number; originalSize: number }> {
  const originalSize = (await stat(p.path)).size;
  if (p.mode === "lossless") {
    progress("Optimising structure…");
    let src: PDFDocument;
    try {
      src = await PDFDocument.load(await readFile(p.path), { updateMetadata: false });
    } catch (err) {
      if (/encrypted/i.test((err as Error).message)) throw codedError("This PDF is encrypted, so it can't be rewritten.", "encrypted");
      throw codedError("This PDF is damaged or isn't a valid PDF.", "invalid");
    }
    src.catalog.delete(PDFName.of("Metadata"));
    src.catalog.delete(PDFName.of("PieceInfo"));
    for (const page of src.getPages()) {
      page.node.delete(PDFName.of("PieceInfo"));
      page.node.delete(PDFName.of("Thumb"));
    }
    const bytes = await src.save({ useObjectStreams: true, addDefaultPage: false });
    await writeFile(p.out, bytes);
    progress("Done", 100);
    return { size: bytes.length, originalSize };
  }
  const dpi = Math.min(300, Math.max(50, p.dpi ?? 110));
  const quality = Math.min(95, Math.max(20, p.quality || 60));
  const out = await PDFDocument.create();
  await withPdf(p.path, async (doc) => {
    for (let n = 1; n <= doc.numPages; n++) {
      progress(`Compressing page ${n} of ${doc.numPages}…`, Math.round(((n - 1) / doc.numPages) * 100));
      const page = await doc.getPage(n);
      const vp = page.getViewport({ scale: 1 });
      const canvas = await renderPage(page, dpi / 72);
      const jpg = await out.embedJpg(canvas.toBuffer("image/jpeg", quality));
      const pg = out.addPage([vp.width, vp.height]);
      pg.drawImage(jpg, { x: 0, y: 0, width: vp.width, height: vp.height });
    }
  });
  const bytes = await out.save({ useObjectStreams: true });
  await writeFile(p.out, bytes);
  progress("Done", 100);
  return { size: bytes.length, originalSize };
}
