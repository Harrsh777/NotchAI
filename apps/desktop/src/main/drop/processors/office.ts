import { readFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import { unzipSync, type Unzipped } from "fflate";
import type { Block, DocPage } from "../job-types";

/**
 * Office and text documents without Office installed (runs on the worker thread): OOXML (DOCX/PPTX/XLSX) is
 * read straight from its ZIP parts, RTF with a small control-word parser, text with BOM-aware decoding.
 */

type Progress = (stage: string, percent?: number) => void;
const noop: Progress = () => {};

const SECTION_CHARS = 3000;
const MAX_INFLATED = 300 * 1024 * 1024;
const MAX_ENTRIES = 10_000;
const MAX_ROWS = 20_000;
const MAX_COLS = 300;

function codedError(message: string, code: string) {
  const e = new Error(message) as Error & { code: string };
  e.code = code;
  return e;
}

// ---------- ZIP / XML helpers ----------

function openZip(buf: Uint8Array, want: (name: string) => boolean): Unzipped {
  let total = 0;
  let count = 0;
  let files: Unzipped;
  try {
    files = unzipSync(buf, {
      filter: (f) => {
        if (++count > MAX_ENTRIES) throw codedError("This file has too many parts to be a normal document.", "limit");
        if (!want(f.name)) return false;
        total += f.originalSize;
        if (total > MAX_INFLATED) throw codedError("This document expands to more than 300 MB, which isn't safe to open.", "limit");
        return true;
      },
    });
  } catch (err) {
    if ((err as { code?: string }).code) throw err;
    throw codedError("This file is damaged or isn't a valid Office document.", "invalid");
  }
  return files;
}

const dec = new TextDecoder("utf-8");
const part = (z: Unzipped, name: string) => (z[name] ? dec.decode(z[name]) : "");

export function decodeEntities(s: string) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (m, e: string) => {
    const k = e.toLowerCase();
    if (k === "amp") return "&";
    if (k === "lt") return "<";
    if (k === "gt") return ">";
    if (k === "quot") return '"';
    if (k === "apos") return "'";
    if (k === "nbsp") return " ";
    const code = k.startsWith("#x") ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
  });
}

/** Top-level occurrences of an element (handles nesting of the same element, e.g. tables in tables). */
function elements(xml: string, tag: string): { start: number; end: number; xml: string }[] {
  const re = new RegExp(`<(/?)${tag.replace(":", "\\:")}(?=[\\s>/])([^>]*?)(/?)>`, "g");
  const out: { start: number; end: number; xml: string }[] = [];
  let depth = 0;
  let start = -1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const closing = m[1] === "/";
    const selfClosing = m[3] === "/";
    if (!closing) {
      if (depth === 0) start = m.index;
      if (selfClosing) {
        if (depth === 0) out.push({ start, end: re.lastIndex, xml: xml.slice(start, re.lastIndex) });
      } else depth++;
    } else if (depth > 0) {
      depth--;
      if (depth === 0) out.push({ start, end: re.lastIndex, xml: xml.slice(start, re.lastIndex) });
    }
  }
  return out;
}

function relsMap(xml: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(r[0])?.[1];
    const target = /\bTarget="([^"]+)"/.exec(r[0])?.[1];
    if (id && target) m.set(id, decodeEntities(target));
  }
  return m;
}

function resolvePart(base: string, target: string) {
  if (target.startsWith("/")) return target.slice(1);
  const parts = base.split("/").slice(0, -1);
  for (const seg of target.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg !== ".") parts.push(seg);
  }
  return parts.join("/");
}

function sections(text: string, labelPrefix = "Section"): DocPage[] {
  const paras = text.split(/\n{2,}/);
  const pages: DocPage[] = [];
  let buf = "";
  const push = () => {
    if (buf.trim()) pages.push({ n: pages.length + 1, label: `${labelPrefix} ${pages.length + 1}`, text: buf.trim() });
    buf = "";
  };
  for (const p of paras) {
    if (buf && buf.length + p.length > SECTION_CHARS) push();
    if (p.length > SECTION_CHARS * 2) {
      push();
      for (let i = 0; i < p.length; i += SECTION_CHARS) {
        buf = p.slice(i, i + SECTION_CHARS);
        push();
      }
      continue;
    }
    buf += (buf ? "\n\n" : "") + p;
  }
  push();
  return pages;
}

// ---------- DOCX ----------

interface DocxPara {
  text: string;
  style: string;
  outline?: number;
  list?: { ordered: boolean; level: number };
  pageBreakBefore: boolean;
}

type DocxItem = { kind: "p"; p: DocxPara } | { kind: "tbl"; rows: string[][]; pageBreakBefore: boolean };

function numberingFormats(xml: string) {
  // numId -> abstractNumId -> level -> numFmt
  const abstract = new Map<string, Map<number, string>>();
  for (const a of elements(xml, "w:abstractNum")) {
    const id = /w:abstractNumId="(\d+)"/.exec(a.xml)?.[1];
    if (!id) continue;
    const lv = new Map<number, string>();
    for (const l of elements(a.xml, "w:lvl")) {
      const ilvl = Number(/w:ilvl="(\d+)"/.exec(l.xml)?.[1] ?? 0);
      lv.set(ilvl, /<w:numFmt w:val="([^"]+)"/.exec(l.xml)?.[1] ?? "decimal");
    }
    abstract.set(id, lv);
  }
  const nums = new Map<string, Map<number, string>>();
  for (const n of elements(xml, "w:num")) {
    const id = /w:numId="(\d+)"/.exec(n.xml)?.[1];
    const abs = /<w:abstractNumId w:val="(\d+)"/.exec(n.xml)?.[1];
    if (id && abs && abstract.has(abs)) nums.set(id, abstract.get(abs)!);
  }
  return nums;
}

function docxParaText(xml: string): { text: string; breakInside: boolean } {
  let text = "";
  let breakInside = false;
  const re = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\b([^>]*)\/>|<w:cr\/>|<w:lastRenderedPageBreak\/>|<w:noBreakHyphen\/>|<w:sym\b[^>]*w:char="([0-9A-Fa-f]+)"[^>]*\/>/g;
  // Deleted revisions and field codes aren't visible text.
  const visible = xml.replace(/<w:del\b[\s\S]*?<\/w:del>/g, "").replace(/<w:instrText\b[\s\S]*?<\/w:instrText>/g, "");
  let m: RegExpExecArray | null;
  while ((m = re.exec(visible))) {
    const tok = m[0];
    if (m[1] !== undefined) text += decodeEntities(m[1]);
    else if (tok.startsWith("<w:tab")) text += "\t";
    else if (tok.startsWith("<w:br")) {
      if (/w:type="page"/.test(m[2] ?? "")) breakInside = true;
      else text += "\n";
    } else if (tok.startsWith("<w:cr")) text += "\n";
    else if (tok.startsWith("<w:lastRenderedPageBreak")) breakInside = true;
    else if (tok.startsWith("<w:noBreakHyphen")) text += "-";
  }
  return { text, breakInside };
}

function parseDocx(z: Unzipped): { items: DocxItem[]; title?: string } {
  const doc = part(z, "word/document.xml");
  if (!doc) throw codedError("This DOCX has no document body.", "invalid");
  const nums = numberingFormats(part(z, "word/numbering.xml"));
  const styles = part(z, "word/styles.xml");
  // styleId -> display name ("Heading 1"), so localised / custom ids still map to headings.
  const styleNames = new Map<string, string>();
  for (const st of elements(styles, "w:style")) {
    const id = /w:styleId="([^"]+)"/.exec(st.xml)?.[1];
    const name = /<w:name w:val="([^"]+)"/.exec(st.xml)?.[1];
    const outline = /<w:outlineLvl w:val="(\d)"/.exec(st.xml)?.[1];
    if (id) styleNames.set(id, outline !== undefined ? `heading ${Number(outline) + 1}` : (name ?? id).toLowerCase());
  }
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(doc)?.[1] ?? doc;
  const tables = elements(body, "w:tbl");
  const items: { at: number; item: DocxItem }[] = [];
  let pendingBreak = false;
  const inTable = (i: number) => tables.some((t) => i >= t.start && i < t.end);
  for (const t of tables) {
    const rows = elements(t.xml.replace(/^<w:tbl[^>]*>/, "").replace(/<\/w:tbl>$/, ""), "w:tr").map((tr) =>
      elements(tr.xml, "w:tc").map((tc) =>
        elements(tc.xml, "w:p")
          .map((p) => docxParaText(p.xml).text)
          .join("\n")
          .trim(),
      ),
    );
    items.push({ at: t.start, item: { kind: "tbl", rows, pageBreakBefore: false } });
  }
  for (const p of elements(body, "w:p")) {
    if (inTable(p.start)) continue;
    const { text, breakInside } = docxParaText(p.xml);
    const styleId = /<w:pStyle w:val="([^"]+)"/.exec(p.xml)?.[1] ?? "";
    const style = styleNames.get(styleId) ?? styleId.toLowerCase();
    const outlineRaw = /<w:outlineLvl w:val="(\d)"/.exec(p.xml)?.[1];
    const numId = /<w:numId w:val="(\d+)"/.exec(p.xml)?.[1];
    const ilvl = Number(/<w:ilvl w:val="(\d+)"/.exec(p.xml)?.[1] ?? 0);
    const fmt = numId && numId !== "0" ? nums.get(numId)?.get(ilvl) ?? "decimal" : undefined;
    const pageBreakBefore = pendingBreak || /<w:pageBreakBefore\/>/.test(p.xml);
    pendingBreak = breakInside;
    items.push({
      at: p.start,
      item: {
        kind: "p",
        p: { text, style, outline: outlineRaw !== undefined ? Number(outlineRaw) : undefined, list: fmt ? { ordered: fmt !== "bullet" && fmt !== "none", level: ilvl } : undefined, pageBreakBefore },
      },
    });
  }
  items.sort((a, b) => a.at - b.at);
  const core = part(z, "docProps/core.xml");
  const title = decodeEntities(/<dc:title>([^<]*)<\/dc:title>/.exec(core)?.[1] ?? "").trim() || undefined;
  return { items: items.map((i) => i.item), title };
}

function headingLevel(p: DocxPara): 1 | 2 | 3 | 0 {
  if (p.style === "title") return 1;
  const m = /heading\s*(\d)/.exec(p.style) ?? (p.outline !== undefined ? [, String(p.outline + 1)] : null);
  if (!m) return 0;
  const n = Number(m[1]);
  return n <= 1 ? 1 : n === 2 ? 2 : 3;
}

function docxBlocks(items: DocxItem[]): Block[] {
  const blocks: Block[] = [];
  let list: Extract<Block, { type: "list" }> | null = null;
  for (const it of items) {
    const pb = it.kind === "p" ? it.p.pageBreakBefore : it.pageBreakBefore;
    if (pb && blocks.length) {
      blocks.push({ type: "pagebreak" });
      list = null;
    }
    if (it.kind === "tbl") {
      list = null;
      if (it.rows.length) blocks.push({ type: "table", rows: it.rows });
      continue;
    }
    const text = it.p.text.trim();
    if (!text) continue;
    const h = headingLevel(it.p);
    if (h) {
      list = null;
      blocks.push({ type: "heading", level: h, text });
    } else if (it.p.list) {
      if (!list || list.ordered !== it.p.list.ordered) {
        list = { type: "list", ordered: it.p.list.ordered, items: [] };
        blocks.push(list);
      }
      list.items.push(text);
    } else {
      list = null;
      blocks.push({ type: "paragraph", text });
    }
  }
  return blocks;
}

function docxText(items: DocxItem[]): DocPage[] {
  const hasBreaks = items.some((i) => (i.kind === "p" ? i.p.pageBreakBefore : i.pageBreakBefore));
  const lines: string[][] = [[]];
  for (const it of items) {
    if (hasBreaks && (it.kind === "p" ? it.p.pageBreakBefore : it.pageBreakBefore) && lines[lines.length - 1].length) lines.push([]);
    const text = it.kind === "p" ? (it.p.list ? `• ${it.p.text}` : it.p.text) : it.rows.map((r) => r.join("\t")).join("\n");
    if (text.trim()) lines[lines.length - 1].push(text.trim());
  }
  if (hasBreaks) return lines.map((l, i) => ({ n: i + 1, label: `Page ${i + 1}`, text: l.join("\n\n") })).filter((p) => p.text);
  return sections(lines[0].join("\n\n"));
}

// ---------- PPTX ----------

function pptxSlides(z: Unzipped): { n: number; title: string; paras: string[]; notes: string }[] {
  const pres = part(z, "ppt/presentation.xml");
  const rels = relsMap(part(z, "ppt/_rels/presentation.xml.rels"));
  const ids = [...pres.matchAll(/<p:sldId\b[^>]*r:id="([^"]+)"/g)].map((m) => m[1]);
  const files = ids.map((id) => rels.get(id)).filter((t): t is string => !!t).map((t) => resolvePart("ppt/presentation.xml", t));
  const paraTexts = (xml: string) =>
    elements(xml, "a:p")
      .map((p) => [...p.xml.matchAll(/<a:t>([^<]*)<\/a:t>|<a:br\/>/g)].map((m) => (m[1] !== undefined ? decodeEntities(m[1]) : "\n")).join(""))
      .map((t) => t.trim())
      .filter(Boolean);
  return files.map((file, i) => {
    const xml = part(z, file);
    let title = "";
    const paras: string[] = [];
    for (const sp of elements(xml, "p:sp")) {
      const ph = /<p:ph\b[^>]*type="([^"]+)"/.exec(sp.xml)?.[1];
      const texts = paraTexts(sp.xml);
      if ((ph === "title" || ph === "ctrTitle") && !title) title = texts.join(" ");
      else if (ph !== "sldNum" && ph !== "dt" && ph !== "ftr") paras.push(...texts);
    }
    // Tables inside graphic frames.
    for (const gf of elements(xml, "p:graphicFrame")) paras.push(...paraTexts(gf.xml));
    let notes = "";
    const srels = relsMap(part(z, file.replace(/slides\/(slide\d+\.xml)$/, "slides/_rels/$1.rels")));
    for (const t of srels.values()) {
      if (!/notesSlide/.test(t)) continue;
      const nx = part(z, resolvePart(file, t));
      notes = elements(nx, "p:sp")
        .filter((sp) => /<p:ph\b[^>]*type="body"/.test(sp.xml))
        .flatMap((sp) => paraTexts(sp.xml))
        .join("\n");
    }
    return { n: i + 1, title, paras, notes };
  });
}

// ---------- XLSX ----------

function colIndex(ref: string) {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const c of letters) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

function xlsxSheets(z: Unzipped): { name: string; rows: string[][] }[] {
  const wb = part(z, "xl/workbook.xml");
  const rels = relsMap(part(z, "xl/_rels/workbook.xml.rels"));
  const shared = elements(part(z, "xl/sharedStrings.xml"), "si").map((si) =>
    [...si.xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => decodeEntities(m[1])).join(""),
  );
  const sheets: { name: string; rows: string[][] }[] = [];
  for (const s of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = decodeEntities(/\bname="([^"]*)"/.exec(s[0])?.[1] ?? `Sheet${sheets.length + 1}`);
    const rid = /r:id="([^"]+)"/.exec(s[0])?.[1];
    const target = rid ? rels.get(rid) : undefined;
    if (!target) continue;
    const xml = part(z, resolvePart("xl/workbook.xml", target));
    const rows: string[][] = [];
    let rowNo = 0;
    for (const r of elements(xml, "row")) {
      const rAttr = /^<row\b[^>]*\br="(\d+)"/.exec(r.xml)?.[1];
      const idx = rAttr ? Number(rAttr) - 1 : rowNo;
      rowNo = idx + 1;
      if (idx >= MAX_ROWS) break;
      const row: string[] = [];
      let colNo = 0;
      for (const c of elements(r.xml, "c")) {
        const head = /^<c\b[^>]*>/.exec(c.xml)?.[0] ?? c.xml;
        const ref = /\br="([A-Z]+\d+)"/.exec(head)?.[1];
        const col = ref ? colIndex(ref) : colNo;
        colNo = col + 1;
        if (col >= MAX_COLS) continue;
        const t = /\bt="(\w+)"/.exec(head)?.[1];
        const v = /<v>([^<]*)<\/v>/.exec(c.xml)?.[1];
        let val = "";
        if (t === "s") val = shared[Number(v)] ?? "";
        else if (t === "inlineStr") val = [...c.xml.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => decodeEntities(m[1])).join("");
        else if (t === "b") val = v === "1" ? "TRUE" : "FALSE";
        else val = decodeEntities(v ?? "");
        row[col] = val;
      }
      rows[idx] = Array.from({ length: row.length }, (_, k) => row[k] ?? "");
    }
    sheets.push({ name, rows: Array.from({ length: rows.length }, (_, k) => rows[k] ?? []) });
  }
  return sheets;
}

// ---------- CSV ----------

export function parseCsv(text: string, delimiter?: string): string[][] {
  const d = delimiter ?? guessDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === "") quoted = true;
    else if (c === d) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      if (rows.length >= MAX_ROWS) return rows;
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function guessDelimiter(text: string) {
  const sample = text.slice(0, 5000).split(/\r?\n/).slice(0, 10).join("\n");
  const counts = [",", ";", "\t", "|"].map((d) => [d, sample.split(d).length] as const);
  return counts.sort((a, b) => b[1] - a[1])[0][0];
}

// ---------- RTF ----------

const RTF_SKIP = new Set([
  "fonttbl", "colortbl", "stylesheet", "info", "pict", "listtable", "listoverridetable", "themedata", "colorschememapping", "datastore", "latentstyles",
  "rsidtbl", "generator", "xmlnstbl", "mmathPr", "header", "footer", "headerl", "headerr", "headerf", "footerl", "footerr", "footerf", "object", "fldinst", "filetbl", "revtbl",
]);

export function rtfToText(rtf: string): string {
  let out = "";
  let cp = 1252;
  const stack: { skip: boolean; uc: number }[] = [];
  let state = { skip: false, uc: 1 };
  let skipChars = 0;
  let bytes: number[] = [];
  const flushBytes = () => {
    if (!bytes.length) return;
    try {
      out += new TextDecoder(`windows-${cp}`).decode(new Uint8Array(bytes));
    } catch {
      out += new TextDecoder("windows-1252").decode(new Uint8Array(bytes));
    }
    bytes = [];
  };
  const emit = (s: string) => {
    flushBytes();
    if (!state.skip) out += s;
  };
  for (let i = 0; i < rtf.length; i++) {
    const c = rtf[i];
    if (c === "{") {
      flushBytes();
      stack.push(state);
      state = { ...state };
      continue;
    }
    if (c === "}") {
      flushBytes();
      state = stack.pop() ?? { skip: false, uc: 1 };
      continue;
    }
    if (c === "\\") {
      const n = rtf[i + 1];
      if (n === "\\" || n === "{" || n === "}") {
        if (skipChars > 0) skipChars--;
        else emit(n);
        i++;
        continue;
      }
      if (n === "'") {
        const hex = rtf.slice(i + 2, i + 4);
        i += 3;
        if (skipChars > 0) {
          skipChars--;
          continue;
        }
        if (!state.skip) bytes.push(parseInt(hex, 16));
        continue;
      }
      if (n === "*") {
        state.skip = true;
        i++;
        continue;
      }
      if (n === "~") {
        emit(" ");
        i++;
        continue;
      }
      if (n === "-") {
        i++;
        continue;
      }
      if (n === "_") {
        emit("-");
        i++;
        continue;
      }
      if (n === "\n" || n === "\r") {
        emit("\n");
        i++;
        continue;
      }
      const m = /^([a-zA-Z]{1,32})(-?\d{1,10})? ?/.exec(rtf.slice(i + 1, i + 50));
      if (!m) continue;
      i += m[0].length;
      const word = m[1];
      const arg = m[2] !== undefined ? Number(m[2]) : undefined;
      if (RTF_SKIP.has(word)) state.skip = true;
      else if (word === "ansicpg" && arg) cp = arg;
      else if (word === "uc" && arg !== undefined) state.uc = arg;
      else if (word === "u" && arg !== undefined) {
        emit(String.fromCodePoint(arg < 0 ? arg + 65536 : arg));
        skipChars = state.uc;
      } else if (word === "par" || word === "line" || word === "row" || word === "sect") emit("\n");
      else if (word === "page") emit("\n\n");
      else if (word === "tab" || word === "cell") emit("\t");
      else if (word === "emdash") emit("—");
      else if (word === "endash") emit("–");
      else if (word === "bullet") emit("•");
      else if (word === "lquote") emit("‘");
      else if (word === "rquote") emit("’");
      else if (word === "ldblquote") emit("“");
      else if (word === "rdblquote") emit("”");
      continue;
    }
    if (c === "\r" || c === "\n") continue;
    if (skipChars > 0) {
      skipChars--;
      continue;
    }
    emit(c);
  }
  flushBytes();
  return out
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------- text decoding ----------

export function decodeText(buf: Uint8Array): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder("utf-16le").decode(buf.subarray(2));
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder("utf-16be").decode(buf.subarray(2));
  const start = buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? 3 : 0;
  const s = new TextDecoder("utf-8").decode(buf.subarray(start));
  const bad = (s.match(/�/g) ?? []).length;
  if (bad > 5 && bad / Math.max(1, s.length) > 0.001) return new TextDecoder("windows-1252").decode(buf);
  return s;
}

function htmlToText(html: string) {
  return decodeEntities(
    html
      .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|h[1-6]|li|tr|section|article)>/gi, "\n\n")
      .replace(/<(td|th)\b[^>]*>/gi, "\t")
      .replace(/<li\b[^>]*>/gi, "• ")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

// ---------- Markdown ----------

/** Markdown (as produced by the AI or a .md file) to document blocks. Inline markers are removed. */
export function markdownToBlocks(md: string): Block[] {
  const inline = (s: string) =>
    s
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/(\*\*|__)(.+?)\1/g, "$2")
      .replace(/(^|[^*\w])[*_]([^*_\n]+)[*_](?=[^*\w]|$)/g, "$1$2")
      .replace(/`([^`]+)`/g, "$1")
      .trim();
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: Extract<Block, { type: "list" }> | null = null;
  const flush = () => {
    if (para.length) blocks.push({ type: "paragraph", text: inline(para.join(" ")) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (!t) {
      flush();
      list = null;
      continue;
    }
    if (/^```/.test(t)) {
      flush();
      list = null;
      const code: string[] = [];
      while (++i < lines.length && !/^```/.test(lines[i].trim())) code.push(lines[i]);
      if (code.length) blocks.push({ type: "paragraph", text: code.join("\n") });
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*$/.exec(t);
    if (h) {
      flush();
      list = null;
      blocks.push({ type: "heading", level: Math.min(3, h[1].length) as 1 | 2 | 3, text: inline(h[2]) });
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) {
      flush();
      list = null;
      continue;
    }
    if (/^\|.*\|$/.test(t) && i + 1 < lines.length && /^\|?\s*:?-{2,}/.test(lines[i + 1].trim())) {
      flush();
      list = null;
      const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => inline(c));
      const rows = [cells(t)];
      i++;
      while (i + 1 < lines.length && /^\|.*\|$/.test(lines[i + 1].trim())) rows.push(cells(lines[++i]));
      blocks.push({ type: "table", rows });
      continue;
    }
    const li = /^(?:([-*+•])|(\d{1,3})[.)])\s+(.*)$/.exec(t);
    if (li) {
      flush();
      const ordered = !li[1];
      if (!list || list.ordered !== ordered) {
        list = { type: "list", ordered, items: [] };
        blocks.push(list);
      }
      list.items.push(inline(li[3]));
      continue;
    }
    if (list && /^\s{2,}/.test(line)) {
      list.items[list.items.length - 1] += ` ${inline(t)}`;
      continue;
    }
    list = null;
    para.push(t);
  }
  flush();
  return blocks;
}

function textBlocks(text: string): Block[] {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => ({ type: "paragraph", text: p }) as Block);
}

// ---------- public tasks ----------

const OOXML_PARTS = (name: string) => /^(word|ppt|xl|docProps)\//.test(name) || name === "[Content_Types].xml";

async function load(path: string) {
  return new Uint8Array(await readFile(path));
}

export async function officeText(p: { path: string; format: string }, progress: Progress = noop): Promise<{ pages: DocPage[]; title?: string }> {
  progress("Reading document…");
  const fmt = p.format.toUpperCase();
  const buf = await load(p.path);
  if (fmt === "DOCX") {
    const z = openZip(buf, (n) => /^word\/(document|numbering|styles)\.xml$/.test(n) || n === "docProps/core.xml");
    const { items, title } = parseDocx(z);
    return { pages: docxText(items), title };
  }
  if (fmt === "PPTX") {
    const z = openZip(buf, OOXML_PARTS);
    const slides = pptxSlides(z);
    return {
      pages: slides.map((s) => ({
        n: s.n,
        label: `Slide ${s.n}`,
        text: [s.title, ...s.paras, s.notes ? `Speaker notes: ${s.notes}` : ""].filter(Boolean).join("\n"),
      })),
      title: slides[0]?.title || undefined,
    };
  }
  if (fmt === "XLSX") {
    const z = openZip(buf, (n) => n.startsWith("xl/"));
    const sheets = xlsxSheets(z);
    return { pages: sheets.map((s, i) => ({ n: i + 1, label: `Sheet: ${s.name}`, text: s.rows.map((r) => r.join("\t")).join("\n") })) };
  }
  if (fmt === "CSV" || fmt === "TSV") {
    const rows = parseCsv(decodeText(buf), fmt === "TSV" ? "\t" : undefined);
    const text = rows.map((r) => r.join("\t")).join("\n");
    return { pages: sections(text.replace(/\n/g, "\n\n"), "Rows").map((s) => ({ ...s, text: s.text.replace(/\n\n/g, "\n") })) };
  }
  if (fmt === "RTF") return { pages: sections(rtfToText(decodeText(buf))) };
  if (fmt === "HTML" || fmt === "HTM") return { pages: sections(htmlToText(decodeText(buf))) };
  return { pages: sections(decodeText(buf)), title: basename(p.path, extname(p.path)) };
}

export async function officeBlocks(p: { path: string; format: string }, progress: Progress = noop): Promise<{ blocks: Block[]; title?: string }> {
  progress("Reading document structure…");
  const fmt = p.format.toUpperCase();
  const buf = await load(p.path);
  if (fmt === "DOCX") {
    const z = openZip(buf, (n) => /^word\/(document|numbering|styles)\.xml$/.test(n) || n === "docProps/core.xml");
    const { items, title } = parseDocx(z);
    return { blocks: docxBlocks(items), title };
  }
  if (fmt === "PPTX") {
    const slides = pptxSlides(openZip(buf, OOXML_PARTS));
    const blocks: Block[] = [];
    for (const s of slides) {
      if (blocks.length) blocks.push({ type: "pagebreak" });
      blocks.push({ type: "heading", level: 2, text: s.title || `Slide ${s.n}` });
      if (s.paras.length) blocks.push({ type: "list", ordered: false, items: s.paras });
      if (s.notes) blocks.push({ type: "paragraph", text: `Speaker notes: ${s.notes}` });
    }
    return { blocks, title: slides[0]?.title || undefined };
  }
  if (fmt === "XLSX" || fmt === "CSV" || fmt === "TSV") {
    const { sheets } = await sheetRead({ path: p.path, format: fmt as "XLSX" }, progress);
    const blocks: Block[] = [];
    for (const s of sheets) {
      if (sheets.length > 1) blocks.push({ type: "heading", level: 2, text: s.name });
      if (s.rows.length) blocks.push({ type: "table", rows: s.rows.slice(0, 2000) });
    }
    return { blocks };
  }
  if (fmt === "MARKDOWN" || fmt === "MD") return { blocks: markdownToBlocks(decodeText(buf)) };
  if (fmt === "RTF") return { blocks: textBlocks(rtfToText(decodeText(buf))) };
  if (fmt === "HTML" || fmt === "HTM") return { blocks: textBlocks(htmlToText(decodeText(buf))) };
  return { blocks: textBlocks(decodeText(buf).replace(/\r\n?/g, "\n")), title: basename(p.path, extname(p.path)) };
}

export async function sheetRead(p: { path: string; format: "XLSX" | "CSV" | "TSV" }, progress: Progress = noop): Promise<{ sheets: { name: string; rows: string[][] }[] }> {
  progress("Reading spreadsheet…");
  const buf = await load(p.path);
  const fmt = p.format.toUpperCase();
  if (fmt === "XLSX") return { sheets: xlsxSheets(openZip(buf, (n) => n.startsWith("xl/"))) };
  const rows = parseCsv(decodeText(buf), fmt === "TSV" ? "\t" : undefined);
  return { sheets: [{ name: basename(p.path, extname(p.path)).slice(0, 31) || "Sheet1", rows }] };
}
