import { copyFile, mkdir, rename, unlink, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import sharp from "sharp";
import type { ActionId, AiUsage } from "../../../shared/drop";
import { runLongTask, translatePieces } from "../ai-ops";
import { DropError, throwIfAborted, type Block, type DocPage, type Handler, type HandlerResult, type JobCtx, type RegFile } from "../job-types";
import { stemOf, uniquePath } from "../paths";
import { runTask } from "../worker-client";
import { blocksToHtml, htmlToPdf, writeCsv, writeDocx, writeXlsx } from "./docgen";
import { ocrImages } from "./ocr";

/** PDF actions. Parsing and rendering run on the worker thread; OCR only touches pages without real text. */

/** Indirection so tests can stand in for Chromium's printToPDF. */
export const pdfOut = { htmlToPdf };

const OCR_DPI = 250;

const langsOf = (ctx: JobCtx) => String(ctx.options.ocrLanguages || ctx.settings.drop?.ocrLanguages || "eng");

/** Progress for a sub-step, mapped into [from, to] of the whole job. */
function sub(ctx: JobCtx, from: number, to: number) {
  return (stage: string, percent?: number) => ctx.progress(stage, percent === undefined ? undefined : Math.round(from + ((to - from) * percent) / 100));
}

/** Moves a file from the work folder to the output folder under a unique name. */
export async function moveOut(src: string, dest: string) {
  try {
    await rename(src, dest);
  } catch {
    await copyFile(src, dest);
    await unlink(src).catch(() => {});
  }
  return dest;
}

/** OCR text for the given pages (rendered into the job's temp folder first). */
async function ocrPdfPages(ctx: JobCtx, file: RegFile, pages: number[], languages: string, from = 40, to = 90): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (!pages.length) return out;
  const dir = join(ctx.work, `ocr-${Date.now()}`);
  const { files } = await runTask("pdf.render", { path: file.path, pages, dpi: OCR_DPI, format: "png", outDir: dir, stem: "page" }, { signal: ctx.signal, onProgress: sub(ctx, from, from + (to - from) / 3) });
  const results = await ocrImages(files, {
    languages,
    signal: ctx.signal,
    progress: (done, total) => ctx.progress(`Reading scanned page ${Math.min(done + 1, total)} of ${total} (OCR)…`, Math.round(from + (to - from) / 3 + ((to - from) * 2 * done) / (3 * total))),
  });
  pages.forEach((n, i) => out.set(n, results[i]?.text ?? ""));
  for (const f of files) await unlink(f).catch(() => {});
  return out;
}

/** Text of every page, with OCR for scanned pages only. */
export async function pdfPagesWithOcr(ctx: JobCtx, file: RegFile, languages: string): Promise<{ pages: DocPage[]; ocrPages: number[] }> {
  const { pages } = await runTask("pdf.text", { path: file.path }, { signal: ctx.signal, onProgress: sub(ctx, 0, 40) });
  const scanned = pages.filter((p) => p.scanned).map((p) => p.n);
  const ocr = await ocrPdfPages(ctx, file, scanned, languages);
  const out = pages.map((p) => ({ n: p.n, text: ocr.has(p.n) ? ocr.get(p.n)! : p.text }));
  if (!out.some((p) => p.text.trim())) throw new DropError("No readable text was found in this PDF, even with OCR.");
  return { pages: out, ocrPages: scanned };
}

/** Layout blocks per page; scanned pages get their OCR text as paragraphs. */
export async function pdfBlocks(ctx: JobCtx, file: RegFile, languages: string): Promise<{ pages: { n: number; blocks: Block[] }[]; ocrPages: number[] }> {
  const { pages } = await runTask("pdf.layout", { path: file.path }, { signal: ctx.signal, onProgress: sub(ctx, 0, 35) });
  const empty = pages.filter((p) => p.blocks.reduce((n, b) => n + blockText(b).replace(/\s/g, "").length, 0) < 25).map((p) => p.n);
  const ocr = await ocrPdfPages(ctx, file, empty, languages, 35, 60);
  for (const p of pages) {
    const t = ocr.get(p.n);
    if (t !== undefined) p.blocks = t.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean).map((text) => ({ type: "paragraph", text }) as Block);
  }
  return { pages, ocrPages: empty };
}

function blockText(b: Block): string {
  if (b.type === "heading" || b.type === "paragraph") return b.text;
  if (b.type === "list") return b.items.join(" ");
  if (b.type === "table") return b.rows.flat().join(" ");
  return "";
}

/** Translates the text inside blocks, keeping their structure (headings, lists, table cells). */
export async function translateBlocks(ctx: JobCtx, blocks: Block[], language: string): Promise<{ blocks: Block[]; usage?: AiUsage }> {
  const pieces: string[] = [];
  const at: ((s: string) => void)[] = [];
  const out: Block[] = blocks.map((b) => (b.type === "list" ? { ...b, items: [...b.items] } : b.type === "table" ? { ...b, rows: b.rows.map((r) => [...r]) } : { ...b }));
  const want = (s: string) => /\p{L}/u.test(s);
  for (const b of out) {
    if ((b.type === "heading" || b.type === "paragraph") && want(b.text)) {
      pieces.push(b.text);
      at.push((s) => (b.text = s || b.text));
    } else if (b.type === "list")
      b.items.forEach((it, i) => {
        if (!want(it)) return;
        pieces.push(it);
        at.push((s) => (b.items[i] = s || it));
      });
    else if (b.type === "table")
      b.rows.forEach((r, ri) =>
        r.forEach((c, ci) => {
          if (!want(c)) return;
          pieces.push(c);
          at.push((s) => (b.rows[ri][ci] = s || c));
        }),
      );
  }
  if (!pieces.length) throw new DropError("There's no text to translate in this file.");
  const { out: translated, usage } = await translatePieces(ctx.ai, pieces, language, { signal: ctx.signal, progress: sub(ctx, 60, 95) });
  translated.forEach((t, i) => at[i](t));
  return { blocks: out, usage };
}

export function parsePageRange(spec: string, total: number): number[] {
  const s = spec.trim().toLowerCase();
  if (!s || s === "all") return Array.from({ length: total }, (_, i) => i + 1);
  const out = new Set<number>();
  for (const part of s.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d+)(?:\s*-\s*(\d+)?)?$/.exec(part);
    if (!m) throw new DropError(`"${part}" isn't a valid page or range. Use e.g. 1-3,5.`);
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : part.includes("-") ? total : a;
    if (a < 1 || b < a || a > total) throw new DropError(`Page ${a}${b !== a ? `–${b}` : ""} is outside this PDF (1–${total}).`);
    for (let n = a; n <= Math.min(b, total); n++) out.add(n);
  }
  return [...out].sort((x, y) => x - y);
}

const cellValue = (c: string): string | number => (/^-?\d{1,15}(\.\d+)?$/.test(c.trim()) ? Number(c.trim()) : c);

function mdTable(rows: string[][]) {
  const w = Math.max(...rows.map((r) => r.length));
  const line = (r: string[]) => `| ${Array.from({ length: w }, (_, i) => (r[i] ?? "").replace(/\|/g, "\\|")).join(" | ")} |`;
  return [line(rows[0]), `|${" --- |".repeat(w)}`, ...rows.slice(1).map(line)].join("\n");
}

async function outFolder(ctx: JobCtx, name: string) {
  const dir = await uniquePath(ctx.outDir, name);
  await mkdir(dir, { recursive: true });
  return dir;
}

async function pageCount(ctx: JobCtx, file: RegFile) {
  if (file.info.meta?.pages) return file.info.meta.pages;
  const info = await runTask("pdf.info", { path: file.path }, { signal: ctx.signal });
  return info.pages;
}

// ---------- handlers ----------

const summarize: Handler = async (ctx) => {
  const file = ctx.files[0];
  const { pages, ocrPages } = await pdfPagesWithOcr(ctx, file, langsOf(ctx));
  const r = await runLongTask(ctx.ai, "summarize", pages, { signal: ctx.signal, progress: sub(ctx, 60, 100) });
  return { text: r.text, textFormat: "markdown", textName: `${stemOf(file.info.name)} summary`, usage: r.usage, stats: { pages: pages.length, "OCR pages": ocrPages.length, "AI requests": r.usage?.requests ?? r.chunks } };
};

const extractText: Handler = async (ctx) => {
  const file = ctx.files[0];
  const { pages, ocrPages } = await pdfPagesWithOcr(ctx, file, langsOf(ctx));
  const text = pages.length > 1 ? pages.map((p) => `— Page ${p.n} —\n\n${p.text.trim()}`).join("\n\n") : pages[0].text;
  return {
    text,
    textFormat: "plain",
    textName: stemOf(file.info.name),
    stats: { pages: pages.length, characters: text.length, "OCR pages": ocrPages.length },
    warnings: ocrPages.length ? [`${ocrPages.length} scanned page${ocrPages.length > 1 ? "s were" : " was"} read with OCR. Check names and numbers.`] : undefined,
  };
};

const translate: Handler = async (ctx) => {
  const file = ctx.files[0];
  const language = String(ctx.options.language || ctx.settings.drop?.translateTo || "English");
  const { pages, ocrPages } = await pdfBlocks(ctx, file, langsOf(ctx));
  const flat: Block[] = [];
  pages.forEach((p, i) => {
    if (i > 0) flat.push({ type: "pagebreak" });
    flat.push(...p.blocks);
  });
  const { blocks, usage } = await translateBlocks(ctx, flat, language);
  throwIfAborted(ctx.signal);
  ctx.progress("Creating the translated PDF…", 96);
  const out = await ctx.outPath(`${stemOf(file.info.name)} (${language}).pdf`);
  await pdfOut.htmlToPdf(blocksToHtml(blocks, `${stemOf(file.info.name)} (${language})`), out);
  return { files: [out], usage, stats: { pages: pages.length, language, "OCR pages": ocrPages.length } };
};

const convert: Handler = async (ctx): Promise<HandlerResult> => {
  const file = ctx.files[0];
  const stem = stemOf(file.info.name);
  const format = String(ctx.options.format || "docx");
  if (format === "txt") {
    const { pages } = await pdfPagesWithOcr(ctx, file, langsOf(ctx));
    const text = pages.map((p) => p.text.trim()).join("\n\n\f\n\n");
    const out = await ctx.outPath(`${stem}.txt`);
    await writeFile(out, `﻿${text.replace(/\f/g, "").replace(/\n/g, "\r\n")}`, "utf8");
    return { files: [out], text: text.replace(/\f/g, ""), textFormat: "plain", textName: stem, stats: { pages: pages.length } };
  }
  if (format === "png" || format === "jpg") {
    const total = await pageCount(ctx, file);
    const pages = parsePageRange(String(ctx.options.pages ?? ""), total);
    const dpi = Math.min(300, Math.max(72, Number(ctx.options.dpi) || 150));
    const tmp = join(ctx.work, "pages");
    const { files } = await runTask("pdf.render", { path: file.path, pages, dpi, format, quality: 90, outDir: tmp, stem }, { signal: ctx.signal, onProgress: (s, p) => ctx.progress(s, p) });
    const dir = files.length > 1 ? await outFolder(ctx, `${stem} pages`) : ctx.outDir;
    const out: string[] = [];
    for (const f of files) out.push(await moveOut(f, files.length > 1 ? await uniquePath(dir, basename(f)) : await ctx.outPath(basename(f))));
    return { files: out, stats: { pages: out.length, dpi } };
  }
  // DOCX: layout (headings, paragraphs, lists, tables) + embedded images at the end of their page.
  const { pages, ocrPages } = await pdfBlocks(ctx, file, langsOf(ctx));
  ctx.progress("Collecting images…", 65);
  const imgDir = join(ctx.work, "img");
  const { files: images } = await runTask("pdf.images", { path: file.path, outDir: imgDir, stem: "img", minSize: 48 }, { signal: ctx.signal }).catch(() => ({ files: [] as string[] }));
  const byPage = new Map<number, Block[]>();
  for (const img of images) {
    const n = Number(/-p(\d+)-img/.exec(img)?.[1]);
    const m = await sharp(img).metadata().catch(() => null);
    if (!n || !m?.width || !m.height) continue;
    if (!byPage.has(n)) byPage.set(n, []);
    byPage.get(n)!.push({ type: "image", path: img, width: m.width, height: m.height });
  }
  const blocks: Block[] = [];
  pages.forEach((p, i) => {
    if (i > 0) blocks.push({ type: "pagebreak" });
    blocks.push(...p.blocks, ...(byPage.get(p.n) ?? []));
  });
  ctx.progress("Writing the Word document…", 90);
  const out = await ctx.outPath(`${stem}.docx`);
  await writeDocx(blocks, out, stem);
  return {
    files: [out],
    stats: { pages: pages.length, images: images.length, "OCR pages": ocrPages.length },
    warnings: ["PDFs don't store document structure, so headings, lists and tables are reconstructed. Check the layout before sharing."],
  };
};

const tables: Handler = async (ctx) => {
  const file = ctx.files[0];
  const stem = stemOf(file.info.name);
  const { tables } = await runTask("pdf.tables", { path: file.path }, { signal: ctx.signal, onProgress: (s, p) => ctx.progress(s, p === undefined ? undefined : Math.round(p * 0.9)) });
  if (!tables.length) throw new DropError("No tables found in this PDF. Scanned tables can't be detected yet.");
  ctx.progress("Writing the spreadsheet…", 92);
  const files: string[] = [];
  if (String(ctx.options.format) === "csv") {
    for (let i = 0; i < tables.length; i++) {
      const out = await ctx.outPath(tables.length > 1 ? `${stem} table ${i + 1} (page ${tables[i].page}).csv` : `${stem} table.csv`);
      await writeCsv(tables[i].rows, out);
      files.push(out);
    }
  } else {
    const out = await ctx.outPath(`${stem} tables.xlsx`);
    await writeXlsx(tables.map((t) => ({ name: `Page ${t.page}`, rows: t.rows.map((r) => r.map(cellValue)) })), out);
    files.push(out);
  }
  const preview = tables
    .slice(0, 3)
    .map((t, i) => `**Table ${i + 1} · page ${t.page}** (${t.rows.length} rows × ${Math.max(...t.rows.map((r) => r.length))} columns)\n\n${mdTable(t.rows.slice(0, 12))}`)
    .join("\n\n");
  return { files, text: preview, textFormat: "markdown", textName: `${stem} tables`, stats: { tables: tables.length, rows: tables.reduce((n, t) => n + t.rows.length, 0) } };
};

const ask: Handler = async (ctx) => {
  if (!ctx.openSession) throw new DropError("Document chat isn't available.");
  const many = ctx.files.length > 1;
  const pages: DocPage[] = [];
  let ocrCount = 0;
  for (const f of ctx.files) {
    const r = await pdfPagesWithOcr(ctx, f, langsOf(ctx));
    ocrCount += r.ocrPages.length;
    for (const p of r.pages) pages.push({ n: pages.length + 1, label: many ? `${f.info.name} · Page ${p.n}` : `Page ${p.n}`, text: p.text });
  }
  const session = ctx.openSession({ title: many ? `${ctx.files.length} PDFs` : ctx.files[0].info.name, files: ctx.files.map((f) => f.info.name), pages });
  return { session, stats: { pages: pages.length, "OCR pages": ocrCount } };
};

const images: Handler = async (ctx) => {
  const file = ctx.files[0];
  const stem = stemOf(file.info.name);
  const minSize = Math.max(1, Number(ctx.options.minSize) || 100);
  const { files } = await runTask("pdf.images", { path: file.path, outDir: join(ctx.work, "img"), stem, minSize }, { signal: ctx.signal, onProgress: (s, p) => ctx.progress(s, p) });
  if (!files.length) throw new DropError(`No embedded images${minSize > 1 ? ` of ${minSize} px or more` : ""} found in this PDF.`);
  const dir = files.length > 1 ? await outFolder(ctx, `${stem} images`) : ctx.outDir;
  const out: string[] = [];
  for (const f of files) out.push(await moveOut(f, files.length > 1 ? await uniquePath(dir, basename(f)) : await ctx.outPath(basename(f))));
  return { files: out, stats: { images: out.length } };
};

const compress: Handler = async (ctx): Promise<HandlerResult> => {
  const file = ctx.files[0];
  const mode = ctx.options.mode === "strong" ? "strong" : "lossless";
  const out = await ctx.outPath(`${stemOf(file.info.name)} (compressed).pdf`);
  let r: { size: number; originalSize: number };
  try {
    r = await runTask("pdf.compress", { path: file.path, out, mode, quality: Number(ctx.options.quality) || 60 }, { signal: ctx.signal, onProgress: (s, p) => ctx.progress(s, p) });
  } catch (err) {
    await unlink(out).catch(() => {});
    throw err;
  }
  const mb = (n: number) => `${(n / 1024 / 1024).toFixed(n < 1024 * 1024 ? 2 : 1)} MB`;
  if (r.size >= r.originalSize * 0.98) {
    await unlink(out).catch(() => {});
    const tip = mode === "lossless" ? " Try Strong mode, which turns pages into images." : " Try a lower image quality.";
    return {
      files: [],
      text: `This PDF is already well optimised: ${mode} compression would give ${mb(r.size)} vs the original ${mb(r.originalSize)}, so no file was saved.${tip}`,
      textFormat: "plain",
      warnings: ["No smaller file could be produced."],
      stats: { original: mb(r.originalSize), result: mb(r.size) },
    };
  }
  const saved = Math.round((1 - r.size / r.originalSize) * 100);
  return {
    files: [out],
    stats: { original: mb(r.originalSize), compressed: mb(r.size), saved: `${saved}%` },
    warnings: mode === "strong" ? ["Strong compression turns pages into images: text in the new PDF can't be selected or searched."] : undefined,
  };
};

export const pdfHandlers: Partial<Record<ActionId, Handler>> = {
  "pdf.summarize": summarize,
  "pdf.text": extractText,
  "pdf.translate": translate,
  "pdf.convert": convert,
  "pdf.tables": tables,
  "pdf.ask": ask,
  "pdf.images": images,
  "pdf.compress": compress,
};
