import { writeFile } from "node:fs/promises";
import type { ActionId, AiUsage } from "../../../shared/drop";
import { mapLimit, runLongTask, splitText, tagPages, WHOLE_DOC_CHARS } from "../ai-ops";
import { addUsage, DropError, throwIfAborted, type Block, type DocPage, type Handler, type JobCtx, type RegFile } from "../job-types";
import { stemOf } from "../paths";
import { runTask } from "../worker-client";
import { blocksToHtml, markdownToBlocks, writeCsv, writeDocx, writeXlsx } from "./docgen";
import { pdfBlocks, pdfOut, pdfPagesWithOcr, translateBlocks } from "./pdf";

/** Documents (DOCX, PPTX, XLSX, CSV, RTF, TXT, Markdown) and multi-document actions. */

const langsOf = (ctx: JobCtx) => String(ctx.options.ocrLanguages || ctx.settings.drop?.ocrLanguages || "eng");
const sub = (ctx: JobCtx, from: number, to: number) => (stage: string, percent?: number) =>
  ctx.progress(stage, percent === undefined ? undefined : Math.round(from + ((to - from) * percent) / 100));

/** Text by page / slide / sheet / section, for any supported document (PDFs get OCR for scanned pages). */
export async function docPages(ctx: JobCtx, file: RegFile, from = 0, to = 40): Promise<DocPage[]> {
  if (file.info.kind === "pdf") return (await pdfPagesWithOcr(ctx, file, langsOf(ctx))).pages;
  const { pages } = await runTask("office.text", { path: file.path, format: file.info.format }, { signal: ctx.signal, onProgress: sub(ctx, from, to) });
  if (!pages.some((p) => p.text.trim())) throw new DropError(`There's no readable text in ${file.info.name}.`);
  return pages;
}

async function docBlocks(ctx: JobCtx, file: RegFile): Promise<Block[]> {
  if (file.info.kind === "pdf") {
    const { pages } = await pdfBlocks(ctx, file, langsOf(ctx));
    return pages.flatMap((p, i) => (i > 0 ? [{ type: "pagebreak" } as Block, ...p.blocks] : p.blocks));
  }
  const { blocks } = await runTask("office.blocks", { path: file.path, format: file.info.format }, { signal: ctx.signal, onProgress: sub(ctx, 0, 40) });
  if (!blocks.length) throw new DropError(`There's no readable text in ${file.info.name}.`);
  return blocks;
}

function blocksToText(blocks: Block[]): string {
  return blocks
    .map((b) => {
      if (b.type === "heading") return b.text;
      if (b.type === "paragraph") return b.text;
      if (b.type === "list") return b.items.map((it, i) => (b.ordered ? `${i + 1}. ${it}` : `• ${it}`)).join("\n");
      if (b.type === "table") return b.rows.map((r) => r.join("\t")).join("\n");
      if (b.type === "pagebreak") return "\f";
      return "";
    })
    .filter(Boolean)
    .join("\n\n")
    .replace(/\n*\f\n*/g, "\n\n\n");
}

async function saveText(ctx: JobCtx, name: string, text: string) {
  const out = await ctx.outPath(name);
  await writeFile(out, `﻿${text.replace(/\r?\n/g, "\r\n")}`, "utf8");
  return out;
}

// ---------- handlers ----------

const summarize: Handler = async (ctx) => {
  const file = ctx.files[0];
  const pages = await docPages(ctx, file);
  const r = await runLongTask(ctx.ai, "summarize", pages, { signal: ctx.signal, progress: sub(ctx, 40, 100) });
  return { text: r.text, textFormat: "markdown", textName: `${stemOf(file.info.name)} summary`, usage: r.usage, stats: { sections: pages.length, "AI requests": r.usage?.requests ?? r.chunks } };
};

const extract: Handler = async (ctx) => {
  const file = ctx.files[0];
  const pages = await docPages(ctx, file);
  const r = await runLongTask(ctx.ai, "extract", pages, { signal: ctx.signal, progress: sub(ctx, 40, 100) });
  return { text: r.text, textFormat: "markdown", textName: `${stemOf(file.info.name)} key information`, usage: r.usage, stats: { sections: pages.length } };
};

const ask: Handler = async (ctx) => {
  if (!ctx.openSession) throw new DropError("Document chat isn't available.");
  const many = ctx.files.length > 1;
  const pages: DocPage[] = [];
  for (const f of ctx.files) {
    const fp = await docPages(ctx, f);
    for (const p of fp) pages.push({ n: pages.length + 1, label: many ? `${f.info.name} · ${p.label ?? `Page ${p.n}`}` : p.label, text: p.text });
  }
  const session = ctx.openSession({ title: many ? `${ctx.files.length} documents` : ctx.files[0].info.name, files: ctx.files.map((f) => f.info.name), pages });
  return { session, stats: { sections: pages.length } };
};

const text: Handler = async (ctx) => {
  const file = ctx.files[0];
  const pages = await docPages(ctx, file, 0, 100);
  const body = pages.map((p) => p.text.trim()).filter(Boolean).join("\n\n");
  return { text: body, textFormat: "plain", textName: stemOf(file.info.name), stats: { characters: body.length, sections: pages.length } };
};

const translate: Handler = async (ctx) => {
  const file = ctx.files[0];
  const stem = stemOf(file.info.name);
  const language = String(ctx.options.language || ctx.settings.drop?.translateTo || "English");
  const format = String(ctx.options.format || "docx");
  const blocks = await docBlocks(ctx, file);
  const t = await translateBlocks(ctx, blocks, language);
  throwIfAborted(ctx.signal);
  ctx.progress("Saving the translation…", 96);
  const name = `${stem} (${language})`;
  if (format === "pdf") {
    const out = await ctx.outPath(`${name}.pdf`);
    await pdfOut.htmlToPdf(blocksToHtml(t.blocks, name), out);
    return { files: [out], usage: t.usage, stats: { language } };
  }
  if (format === "txt") {
    const body = blocksToText(t.blocks);
    return { files: [await saveText(ctx, `${name}.txt`, body)], text: body, textFormat: "plain", textName: name, usage: t.usage, stats: { language } };
  }
  const out = await ctx.outPath(`${name}.docx`);
  await writeDocx(t.blocks, out, name);
  return { files: [out], usage: t.usage, stats: { language } };
};

const rewrite: Handler = async (ctx) => {
  const file = ctx.files[0];
  const stem = stemOf(file.info.name);
  const tone = String(ctx.options.tone || "professional");
  const pages = await docPages(ctx, file);
  const source = pages.map((p) => p.text.trim()).filter(Boolean).join("\n\n");
  const parts = splitText(source, 8000);
  let usage: AiUsage | undefined;
  let done = 0;
  const rewritten = await mapLimit(
    parts,
    3,
    async (part, i) => {
      const r = await ctx.ai.complete(
        { task: "rewrite", text: part, instruction: `Tone: ${tone}. ${parts.length > 1 ? `This is part ${i + 1} of ${parts.length} of one document; continue seamlessly, no introductions.` : ""} Keep all facts, names and numbers. Use Markdown headings and lists where the original has them.` },
        { signal: ctx.signal },
      );
      usage = addUsage(usage, r.usage);
      ctx.progress(`Rewrote part ${++done} of ${parts.length}…`, Math.round(40 + (55 * done) / parts.length));
      return r.text.trim();
    },
    ctx.signal,
  );
  const md = rewritten.join("\n\n");
  const name = `${stem} (${tone})`;
  if (String(ctx.options.format) === "txt") return { files: [await saveText(ctx, `${name}.txt`, md)], text: md, textFormat: "markdown", textName: name, usage };
  const out = await ctx.outPath(`${name}.docx`);
  await writeDocx(markdownToBlocks(md), out, name);
  return { files: [out], text: md, textFormat: "markdown", textName: name, usage };
};

const convert: Handler = async (ctx) => {
  const file = ctx.files[0];
  const stem = stemOf(file.info.name);
  const format = String(ctx.options.format || "pdf");
  if ((format === "docx" && file.info.format === "DOCX") || (format === "txt" && file.info.format === "TXT")) throw new DropError(`This file is already a ${format.toUpperCase()}.`);
  const blocks = await docBlocks(ctx, file);
  ctx.progress("Converting…", 70);
  if (format === "pdf") {
    const out = await ctx.outPath(`${stem}.pdf`);
    await pdfOut.htmlToPdf(blocksToHtml(blocks, stem), out);
    return { files: [out] };
  }
  if (format === "docx") {
    const out = await ctx.outPath(`${stem}.docx`);
    await writeDocx(blocks, out, stem);
    return { files: [out] };
  }
  const body = blocksToText(blocks);
  return { files: [await saveText(ctx, `${stem}.txt`, body)], text: body, textFormat: "plain", textName: stem };
};

const compare: Handler = async (ctx) => {
  if (ctx.files.length < 2) throw new DropError("Drop two or more documents to compare them.");
  const docs: { name: string; pages: DocPage[] }[] = [];
  for (let i = 0; i < ctx.files.length; i++) {
    const f = ctx.files[i];
    ctx.progress(`Reading ${f.info.name}…`, Math.round((i / ctx.files.length) * 35));
    docs.push({ name: f.info.name, pages: await docPages(ctx, f, 0, 0) });
  }
  let usage: AiUsage | undefined;
  const total = docs.reduce((n, d) => n + tagPages(d.pages).length, 0);
  let bodies: string[];
  if (total > WHOLE_DOC_CHARS) {
    // Too long to compare side by side: condense each document first, keeping page references.
    bodies = [];
    for (let i = 0; i < docs.length; i++) {
      ctx.progress(`Condensing ${docs[i].name}…`, Math.round(35 + (i / docs.length) * 40));
      const r = await runLongTask(ctx.ai, "summarize-notes", docs[i].pages, { signal: ctx.signal });
      usage = addUsage(usage, r.usage);
      bodies.push(r.text);
    }
  } else bodies = docs.map((d) => tagPages(d.pages));
  // Each document gets an equal share of the request.
  const share = Math.floor(WHOLE_DOC_CHARS / docs.length);
  const text = docs.map((d, i) => `=== Document ${i + 1}: ${d.name} ===\n${bodies[i].slice(0, share)}`).join("\n\n");
  ctx.progress("Comparing…", 80);
  const r = await ctx.ai.complete({ task: "compare", text, instruction: `Compare these ${docs.length} documents. Refer to them by name.` }, { signal: ctx.signal });
  usage = addUsage(usage, r.usage);
  return { text: r.text, textFormat: "markdown", textName: "Comparison", usage, stats: { documents: docs.length } };
};

const sheetConvert: Handler = async (ctx) => {
  const file = ctx.files[0];
  const stem = stemOf(file.info.name);
  const target = String(ctx.options.format || "csv");
  const src = file.info.format.toUpperCase();
  if ((target === "csv" && src === "CSV") || (target === "xlsx" && src === "XLSX")) throw new DropError(`This file is already ${target.toUpperCase()}.`);
  const { sheets } = await runTask("office.sheets", { path: file.path, format: src as "XLSX" | "CSV" | "TSV" }, { signal: ctx.signal, onProgress: sub(ctx, 0, 60) });
  if (!sheets.some((s) => s.rows.length)) throw new DropError("This spreadsheet is empty.");
  const files: string[] = [];
  if (target === "csv") {
    const used = sheets.filter((s) => s.rows.length);
    for (const s of used) {
      const out = await ctx.outPath(used.length > 1 ? `${stem} - ${s.name}.csv` : `${stem}.csv`);
      await writeCsv(s.rows, out);
      files.push(out);
    }
  } else {
    const out = await ctx.outPath(`${stem}.xlsx`);
    await writeXlsx(sheets.map((s) => ({ name: s.name, rows: s.rows.map((r) => r.map((c) => (/^-?\d{1,15}(\.\d+)?$/.test(c.trim()) ? Number(c.trim()) : c))) })), out);
    files.push(out);
  }
  return { files, stats: { sheets: sheets.length, rows: sheets.reduce((n, s) => n + s.rows.length, 0) } };
};

export const docHandlers: Partial<Record<ActionId, Handler>> = {
  "doc.summarize": summarize,
  "doc.ask": ask,
  "doc.text": text,
  "doc.translate": translate,
  "doc.rewrite": rewrite,
  "doc.extract": extract,
  "doc.convert": convert,
  "doc.compare": compare,
  "sheet.convert": sheetConvert,
};
