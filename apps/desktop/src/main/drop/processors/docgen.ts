import { readFileSync } from "node:fs";
import { unlink, writeFile } from "node:fs/promises";
import { extname } from "node:path";
import { strToU8, zipSync } from "fflate";
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type { Block } from "../job-types";
import { markdownToBlocks } from "./office";

export { markdownToBlocks };

/**
 * Output writers: Word (docx package), Excel (hand-written SpreadsheetML), CSV, and PDF via Chromium's print
 * engine (HTML → printToPDF), which handles every script Windows has fonts for.
 */

// Characters XML 1.0 doesn't allow (they'd make Word/Excel refuse the file).
const stripInvalid = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "").replace(/[\ud800-\udbff](?![\udc00-\udfff])|(^|[^\ud800-\udbff])[\udc00-\udfff]/g, "$1");
const xml = (s: string) => stripInvalid(String(s)).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ---------- DOCX ----------

function runs(text: string) {
  const lines = stripInvalid(text).split("\n");
  return lines.map((l, i) => new TextRun({ text: l, break: i > 0 ? 1 : 0 }));
}

function imageType(path: string): "png" | "jpg" | "gif" | "bmp" {
  const e = extname(path).slice(1).toLowerCase();
  return e === "jpg" || e === "jpeg" ? "jpg" : e === "gif" ? "gif" : e === "bmp" ? "bmp" : "png";
}

export async function writeDocx(blocks: Block[], out: string, title?: string): Promise<void> {
  const children: (Paragraph | Table)[] = [];
  let listId = 0;
  const numberingConfigs: { reference: string; levels: { level: number; format: (typeof LevelFormat)[keyof typeof LevelFormat]; text: string; alignment: (typeof AlignmentType)[keyof typeof AlignmentType]; style: { paragraph: { indent: { left: number; hanging: number } } } }[] }[] = [];
  const border = { style: BorderStyle.SINGLE, size: 4, color: "999999" };
  for (const b of blocks) {
    if (b.type === "heading") {
      const heading = b.level === 1 ? HeadingLevel.HEADING_1 : b.level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3;
      children.push(new Paragraph({ heading, children: runs(b.text) }));
    } else if (b.type === "paragraph") {
      children.push(new Paragraph({ children: runs(b.text), spacing: { after: 160 } }));
    } else if (b.type === "list") {
      if (b.ordered) {
        // Each numbered list restarts at 1.
        const reference = `num-${++listId}`;
        numberingConfigs.push({
          reference,
          levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }],
        });
        for (const it of b.items) children.push(new Paragraph({ children: runs(it), numbering: { reference, level: 0 } }));
      } else for (const it of b.items) children.push(new Paragraph({ children: runs(it), bullet: { level: 0 } }));
    } else if (b.type === "table") {
      if (!b.rows.length) continue;
      const width = Math.max(...b.rows.map((r) => r.length));
      if (!width) continue;
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
          rows: b.rows.map(
            (r, ri) =>
              new TableRow({
                tableHeader: ri === 0,
                children: Array.from({ length: width }, (_, k) => new TableCell({ children: [new Paragraph({ children: runs(r[k] ?? "") })] })),
              }),
          ),
        }),
      );
      children.push(new Paragraph({ children: [] }));
    } else if (b.type === "image") {
      let data: Buffer;
      try {
        data = readFileSync(b.path);
      } catch {
        continue;
      }
      // ~6.3 in of usable width at 96 px/in.
      const maxW = 600;
      const scale = b.width > maxW ? maxW / b.width : 1;
      children.push(
        new Paragraph({
          children: [new ImageRun({ type: imageType(b.path), data, transformation: { width: Math.max(1, Math.round(b.width * scale)), height: Math.max(1, Math.round(b.height * scale)) } } as ConstructorParameters<typeof ImageRun>[0])],
        }),
      );
    } else if (b.type === "pagebreak") {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }
  }
  if (!children.length) children.push(new Paragraph({ children: [] }));
  const doc = new Document({
    creator: "NotchAI",
    title: title ? stripInvalid(title) : undefined,
    numbering: { config: numberingConfigs },
    sections: [{ children }],
  });
  await writeFile(out, await Packer.toBuffer(doc));
}

// ---------- XLSX ----------

function colName(i: number) {
  let s = "";
  i++;
  while (i > 0) {
    const m = (i - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}

function sheetNames(names: string[]) {
  const used = new Set<string>();
  return names.map((n, i) => {
    let base = stripInvalid(n).replace(/[\\/?*[\]:]/g, " ").replace(/^'+|'+$/g, "").trim().slice(0, 31) || `Sheet${i + 1}`;
    let name = base;
    for (let k = 2; used.has(name.toLowerCase()); k++) {
      const suffix = ` (${k})`;
      name = base.slice(0, 31 - suffix.length) + suffix;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

export async function writeXlsx(sheets: { name: string; rows: (string | number)[][] }[], out: string): Promise<void> {
  if (!sheets.length) sheets = [{ name: "Sheet1", rows: [] }];
  const names = sheetNames(sheets.map((s) => s.name));
  const files: Record<string, Uint8Array> = {};
  files["[Content_Types].xml"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets
      .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
      .join("")}</Types>`,
  );
  files["_rels/.rels"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  files["xl/workbook.xml"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names
      .map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
      .join("")}</sheets></workbook>`,
  );
  files["xl/_rels/workbook.xml.rels"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
      .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
      .join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  );
  files["xl/styles.xml"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`,
  );
  sheets.forEach((s, i) => {
    const rows = s.rows
      .map((r, ri) => {
        const cells = r
          .map((v, ci) => {
            const ref = `${colName(ci)}${ri + 1}`;
            if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
            const t = String(v ?? "");
            if (!t) return "";
            // First row is styled bold as a header.
            return `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="1"' : ""}><is><t xml:space="preserve">${xml(t.slice(0, 32767))}</t></is></c>`;
          })
          .join("");
        return `<row r="${ri + 1}">${cells}</row>`;
      })
      .join("");
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`,
    );
  });
  await writeFile(out, zipSync(files, { level: 6 }));
}

// ---------- CSV ----------

export async function writeCsv(rows: (string | number)[][], out: string): Promise<void> {
  const cell = (v: string | number) => {
    const s = String(v ?? "");
    return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const body = rows.map((r) => r.map(cell).join(",")).join("\r\n");
  await writeFile(out, `﻿${body}\r\n`, "utf8");
}

// ---------- HTML / PDF ----------

const esc = (s: string) => stripInvalid(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const escLines = (s: string) => esc(s).replace(/\n/g, "<br>");

function dataUrl(path: string) {
  try {
    const e = imageType(path);
    const mime = e === "jpg" ? "image/jpeg" : `image/${e}`;
    return `data:${mime};base64,${readFileSync(path).toString("base64")}`;
  } catch {
    return null;
  }
}

export function blocksToHtml(blocks: Block[], title?: string): string {
  const body = blocks
    .map((b) => {
      if (b.type === "heading") return `<h${b.level}>${escLines(b.text)}</h${b.level}>`;
      if (b.type === "paragraph") return `<p>${escLines(b.text)}</p>`;
      if (b.type === "list") return `<${b.ordered ? "ol" : "ul"}>${b.items.map((i) => `<li>${escLines(i)}</li>`).join("")}</${b.ordered ? "ol" : "ul"}>`;
      if (b.type === "table") {
        const w = Math.max(0, ...b.rows.map((r) => r.length));
        return `<table>${b.rows.map((r, ri) => `<tr>${Array.from({ length: w }, (_, k) => `<${ri === 0 ? "th" : "td"}>${escLines(r[k] ?? "")}</${ri === 0 ? "th" : "td"}>`).join("")}</tr>`).join("")}</table>`;
      }
      if (b.type === "image") {
        const src = dataUrl(b.path);
        return src ? `<p class="img"><img src="${src}" width="${Math.round(b.width)}" alt=""></p>` : "";
      }
      if (b.type === "pagebreak") return `<div class="pb"></div>`;
      return "";
    })
    .join("\n");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title ?? "Document")}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<style>
@page { size: A4; margin: 18mm 16mm; }
body { font-family: "Segoe UI", "Nirmala UI", "Yu Gothic UI", "Microsoft YaHei UI", "Malgun Gothic", "Segoe UI Historic", Arial, sans-serif; font-size: 11pt; line-height: 1.45; color: #111; }
h1 { font-size: 20pt; margin: 0 0 10pt; } h2 { font-size: 15pt; margin: 14pt 0 6pt; } h3 { font-size: 12.5pt; margin: 12pt 0 4pt; }
p { margin: 0 0 8pt; } ul, ol { margin: 0 0 8pt 18pt; padding: 0; } li { margin: 2pt 0; }
table { border-collapse: collapse; width: 100%; margin: 6pt 0 10pt; font-size: 9.5pt; page-break-inside: auto; }
th, td { border: 1px solid #999; padding: 3pt 5pt; vertical-align: top; text-align: left; } th { background: #f0f0f0; }
tr { page-break-inside: avoid; } img { max-width: 100%; height: auto; } .pb { page-break-after: always; break-after: page; }
</style></head><body>${body}</body></html>`;
}

/** Renders HTML to a PDF with Chromium (Electron main process only). */
export async function htmlToPdf(html: string, out: string): Promise<void> {
  const { BrowserWindow } = await import("electron");
  const tmp = `${out}.${process.pid}.tmp.html`;
  await writeFile(tmp, html, "utf8");
  const win = new BrowserWindow({
    show: false,
    width: 800,
    height: 1100,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, offscreen: true },
  });
  try {
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    await win.loadFile(tmp);
    const pdf = await win.webContents.printToPDF({ pageSize: "A4", printBackground: true });
    await writeFile(out, pdf);
  } finally {
    win.destroy();
    await unlink(tmp).catch(() => {});
  }
}

