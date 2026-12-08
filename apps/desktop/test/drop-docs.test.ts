import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { zipSync, strToU8, unzipSync } from "fflate";
import { Document, HeadingLevel, Packer, PageBreak, Paragraph, Table, TableCell, TableRow } from "docx";
import { DEFAULT_SETTINGS } from "../src/shared/types";
import type { DropFile } from "../src/shared/drop";
import { WHOLE_DOC_CHARS } from "../src/main/drop/ai-ops";
import type { AiClient, AiRequest, DocSession, JobCtx, RegFile } from "../src/main/drop/job-types";
import { uniquePath } from "../src/main/drop/paths";
import { pdfCompress, pdfImages, pdfInfo, pdfLayout, pdfRender, pdfTables, pdfText } from "../src/main/drop/processors/pdf-core";
import { officeBlocks, officeText, parseCsv, rtfToText, sheetRead } from "../src/main/drop/processors/office";
import { blocksToHtml, markdownToBlocks, writeCsv, writeDocx, writeXlsx } from "../src/main/drop/processors/docgen";
import { disposeOcr, ocrImages } from "../src/main/drop/processors/ocr";
import { parsePageRange, pdfHandlers, pdfOut } from "../src/main/drop/processors/pdf";
import { docHandlers } from "../src/main/drop/processors/document";

let dir = "";
const f = (name: string) => join(dir, name);

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "notch-docs-"));
});
after(async () => {
  await disposeOcr();
  await rm(dir, { recursive: true, force: true });
});

// ---------- fixtures ----------

async function textImage(lines: string[], width = 1200, height = 400) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="white"/>${lines
    .map((l, i) => `<text x="40" y="${90 + i * 80}" font-family="Arial" font-size="48" fill="black">${l}</text>`)
    .join("")}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function makeReportPdf(path: string) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  // Page 1: heading, paragraphs, bullet list, table.
  const p1 = doc.addPage([595, 842]);
  p1.drawText("Quarterly Report", { x: 50, y: 780, size: 26, font: bold });
  p1.drawText("Revenue grew strongly this quarter across all regions.", { x: 50, y: 740, size: 11, font });
  p1.drawText("The board approved the new budget on 12 March 2026.", { x: 50, y: 726, size: 11, font });
  p1.drawText("Second paragraph starts after a gap.", { x: 50, y: 690, size: 11, font });
  p1.drawText("• Hire two engineers", { x: 50, y: 660, size: 11, font });
  p1.drawText("• Open the Berlin office", { x: 50, y: 646, size: 11, font });
  const rows = [
    ["Region", "Q1", "Q2"],
    ["North", "1200", "1350"],
    ["South", "980", "1010"],
    ["East", "1500", "1720"],
  ];
  rows.forEach((r, i) => r.forEach((c, k) => p1.drawText(c, { x: 60 + k * 150, y: 580 - i * 18, size: 11, font })));
  p1.drawText("Closing remarks after the table.", { x: 50, y: 480, size: 11, font });
  // Page 2: two columns of prose.
  const p2 = doc.addPage([595, 842]);
  for (let i = 0; i < 12; i++) {
    p2.drawText(`Left column sentence number ${i + 1} here.`, { x: 40, y: 780 - i * 14, size: 10, font });
    p2.drawText(`Right column sentence number ${i + 1} here.`, { x: 320, y: 780 - i * 14, size: 10, font });
  }
  // Page 3: an embedded photo-like image and a caption.
  const p3 = doc.addPage([595, 842]);
  const png = await sharp({ create: { width: 320, height: 200, channels: 3, background: { r: 200, g: 40, b: 90 } } }).png().toBuffer();
  const img = await doc.embedPng(png);
  p3.drawImage(img, { x: 100, y: 500, width: 320, height: 200 });
  p3.drawText("Figure 1: a red rectangle showing the quarterly brand colour.", { x: 100, y: 480, size: 11, font });
  await writeFile(path, await doc.save());
}

async function makeScannedPdf(path: string) {
  const doc = await PDFDocument.create();
  const png = await doc.embedPng(await textImage(["Invoice number 4821", "Total due 250 dollars"]));
  const p = doc.addPage([600, 200]);
  p.drawImage(png, { x: 0, y: 0, width: 600, height: 200 });
  await writeFile(path, await doc.save());
}

async function makeLongPdf(path: string, pages: number) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= pages; n++) {
    const p = doc.addPage([595, 842]);
    for (let i = 0; i < 30; i++) p.drawText(`Page ${n} line ${i + 1}: the committee discussed budgets, hiring and timelines.`, { x: 40, y: 800 - i * 16, size: 10, font });
  }
  await writeFile(path, await doc.save());
}

async function makeDocx(path: string) {
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ text: "Project Plan", heading: HeadingLevel.HEADING_1 }),
          new Paragraph({ text: "This plan covers the launch of the new app." }),
          new Paragraph({ text: "Write the specs", bullet: { level: 0 } }),
          new Paragraph({ text: "Build the prototype", bullet: { level: 0 } }),
          new Table({
            rows: [
              new TableRow({ children: [new TableCell({ children: [new Paragraph("Task")] }), new TableCell({ children: [new Paragraph("Owner")] })] }),
              new TableRow({ children: [new TableCell({ children: [new Paragraph("Design")] }), new TableCell({ children: [new Paragraph("Asha")] })] }),
            ],
          }),
          new Paragraph({ children: [new PageBreak()] }),
          new Paragraph({ text: "Timeline", heading: HeadingLevel.HEADING_2 }),
          new Paragraph({ text: "Launch is planned for June." }),
        ],
      },
    ],
  });
  await writeFile(path, await Packer.toBuffer(doc));
}

function makePptx(path: string) {
  const slide = (title: string, body: string) =>
    `<?xml version="1.0"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${title}</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:nvSpPr><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${body}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
  const files = {
    "[Content_Types].xml": strToU8(`<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>`),
    "ppt/presentation.xml": strToU8(`<?xml version="1.0"?><p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="257" r:id="rId3"/><p:sldId id="256" r:id="rId2"/></p:sldIdLst></p:presentation>`),
    "ppt/_rels/presentation.xml.rels": strToU8(
      `<?xml version="1.0"?><Relationships><Relationship Id="rId2" Type="slide" Target="slides/slide1.xml"/><Relationship Id="rId3" Type="slide" Target="slides/slide2.xml"/></Relationships>`,
    ),
    // Presentation order is slide2 then slide1 (by sldIdLst), not by file name.
    "ppt/slides/slide1.xml": strToU8(slide("Second Slide", "Details &amp; numbers")),
    "ppt/slides/slide2.xml": strToU8(slide("Intro Slide", "Welcome everyone")),
  };
  return writeFile(path, zipSync(files));
}

function fileInfo(path: string, name: string, kind: DropFile["kind"], format: string, size = 1000): RegFile {
  return { path, info: { id: name, name, ext: name.split(".").pop() ?? "", size, kind, format, mime: "" } };
}

class MockAi implements AiClient {
  readonly provider = "mock";
  requests: AiRequest[] = [];
  async complete(req: AiRequest) {
    this.requests.push(req);
    if (req.task === "translate") {
      // "Translate" by upper-casing each ⟦¶⟧ segment, keeping separators.
      return { text: req.text.split(/\s*⟦¶⟧\s*/).map((s) => `[FR] ${s}`).join("\n\n⟦¶⟧\n\n"), usage: { requests: 1, inputTokens: 10, outputTokens: 10 } };
    }
    return { text: `## ${req.task}\n- ok (${req.text.length} chars)`, usage: { requests: 1, inputTokens: Math.ceil(req.text.length / 4), outputTokens: 20 } };
  }
}

function makeCtx(files: RegFile[], options: Record<string, string | number | boolean> = {}, ai = new MockAi()) {
  const sessions: DocSession[] = [];
  const ctx: JobCtx = {
    jobId: "t",
    files,
    options,
    signal: new AbortController().signal,
    work: join(dir, `work-${Math.random().toString(36).slice(2)}`),
    outDir: join(dir, "out"),
    outPath: (name: string, d?: string) => uniquePath(d ?? join(dir, "out"), name),
    progress: () => {},
    ai,
    speech: { session: async () => { throw new Error("no speech"); } },
    settings: DEFAULT_SETTINGS,
    openSession: (s) => {
      sessions.push(s);
      return { id: "s1", title: s.title, files: s.files, pages: s.pages.length, chars: s.pages.reduce((n, p) => n + p.text.length, 0), retrieval: false };
    },
  };
  return { ctx, ai, sessions };
}

const isPng = (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
const isJpg = (b: Buffer) => b[0] === 0xff && b[1] === 0xd8;
const isPdf = (b: Buffer) => b.subarray(0, 5).toString() === "%PDF-";

// ---------- PDF engine ----------

test("pdfInfo: page count and thumbnail; corrupt PDF throws invalid", async () => {
  await makeReportPdf(f("report.pdf"));
  const info = await pdfInfo({ path: f("report.pdf") });
  assert.equal(info.pages, 3);
  assert.equal(info.encrypted, false);
  assert.match(info.thumb ?? "", /^data:image\/png;base64,/);
  await writeFile(f("bad.pdf"), "%PDF-1.7\n this is not really a pdf");
  await assert.rejects(pdfInfo({ path: f("bad.pdf") }), (e: Error & { code?: string }) => e.code === "invalid");
});

test("pdfText: reading order, paragraphs, two columns, scanned detection", async () => {
  const { pages } = await pdfText({ path: f("report.pdf") });
  const p1 = pages[0].text;
  assert.ok(p1.indexOf("Quarterly Report") < p1.indexOf("Revenue grew"), "title first");
  assert.ok(p1.indexOf("Revenue grew") < p1.indexOf("Closing remarks"));
  assert.match(p1, /budget on 12 March 2026\.\n\nSecond paragraph/, "paragraph break on gap");
  const p2 = pages[1].text;
  // Whole left column is read before the right column.
  assert.ok(p2.indexOf("Left column sentence number 12") < p2.indexOf("Right column sentence number 1 "), p2.slice(0, 400));
  assert.equal(pages[0].scanned, false);
  assert.equal(pages[2].scanned, false, "a photo with a caption isn't a scan");
  await makeScannedPdf(f("scan.pdf"));
  const scan = await pdfText({ path: f("scan.pdf") });
  assert.equal(scan.pages[0].scanned, true);
});

test("pdfTables finds the table with the right shape", async () => {
  const { tables } = await pdfTables({ path: f("report.pdf") });
  assert.equal(tables.length, 1, JSON.stringify(tables));
  assert.equal(tables[0].page, 1);
  assert.deepEqual(tables[0].rows, [
    ["Region", "Q1", "Q2"],
    ["North", "1200", "1350"],
    ["South", "980", "1010"],
    ["East", "1500", "1720"],
  ]);
});

test("pdfLayout: heading, paragraphs, list and table blocks in order", async () => {
  const { pages } = await pdfLayout({ path: f("report.pdf") });
  const b = pages[0].blocks;
  assert.deepEqual(b[0], { type: "heading", level: 1, text: "Quarterly Report" });
  const types = b.map((x) => x.type);
  assert.deepEqual(types, ["heading", "paragraph", "paragraph", "list", "table", "paragraph"], JSON.stringify(b));
  const list = b.find((x) => x.type === "list");
  assert.deepEqual(list && list.type === "list" ? list.items : [], ["Hire two engineers", "Open the Berlin office"]);
});

test("pdfRender writes valid PNG and JPG pages", async () => {
  const png = await pdfRender({ path: f("report.pdf"), pages: [1, 3], dpi: 72, format: "png", outDir: f("render"), stem: "r" });
  assert.equal(png.files.length, 2);
  const b = await readFile(png.files[0]);
  assert.ok(isPng(b));
  const m = await sharp(b).metadata();
  assert.equal(m.width, 595);
  const jpg = await pdfRender({ path: f("report.pdf"), pages: [2], dpi: 100, format: "jpg", outDir: f("render"), stem: "r" });
  assert.ok(isJpg(await readFile(jpg.files[0])));
});

test("pdfImages extracts the embedded image once", async () => {
  const { files } = await pdfImages({ path: f("report.pdf"), outDir: f("imgs"), stem: "x", minSize: 32 });
  assert.equal(files.length, 1);
  const m = await sharp(files[0]).metadata();
  assert.equal(m.width, 320);
  assert.equal(m.height, 200);
  const { data } = await sharp(files[0]).raw().toBuffer({ resolveWithObject: true });
  assert.ok(Math.abs(data[0] - 200) < 3 && Math.abs(data[1] - 40) < 3, "colour preserved");
});

test("pdfCompress lossless and strong produce valid PDFs and report sizes", async () => {
  const a = await pdfCompress({ path: f("report.pdf"), out: f("c1.pdf"), mode: "lossless", quality: 60 });
  assert.ok(isPdf(await readFile(f("c1.pdf"))));
  assert.equal(a.originalSize, (await stat(f("report.pdf"))).size);
  assert.equal((await pdfInfo({ path: f("c1.pdf") })).pages, 3);
  const b = await pdfCompress({ path: f("report.pdf"), out: f("c2.pdf"), mode: "strong", quality: 50, dpi: 72 });
  assert.equal(b.size, (await stat(f("c2.pdf"))).size);
  assert.equal((await pdfInfo({ path: f("c2.pdf") })).pages, 3);
});

// ---------- OCR ----------

test("OCR reads text from an image and a scanned PDF page", { timeout: 300_000 }, async () => {
  const img = await textImage(["Hello Notch world", "Scanned receipt 1234"]);
  const [r] = await ocrImages([img], { languages: "eng", signal: new AbortController().signal });
  assert.match(r.text, /Hello Notch world/);
  assert.match(r.text, /1234/);
  assert.ok(r.confidence > 60);
  const { ctx } = makeCtx([fileInfo(f("scan.pdf"), "scan.pdf", "pdf", "PDF")]);
  const res = await pdfHandlers["pdf.text"]!(ctx);
  assert.match(res.text ?? "", /Invoice number 4821/);
  assert.equal(res.stats?.["OCR pages"], 1);
  // Digital PDFs are never OCR'd.
  const d = await pdfHandlers["pdf.text"]!(makeCtx([fileInfo(f("report.pdf"), "report.pdf", "pdf", "PDF")]).ctx);
  assert.equal(d.stats?.["OCR pages"], 0);
});

test("OCR honours cancellation", async () => {
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(ocrImages([await textImage(["x"])], { languages: "eng", signal: ac.signal }), /Cancelled/);
  await assert.rejects(ocrImages([], { languages: "eng; rm -rf", signal: new AbortController().signal }), /Unknown OCR language/);
});

// ---------- Office ----------

test("DOCX text and blocks: headings, list, table, page break", async () => {
  await makeDocx(f("plan.docx"));
  const t = await officeText({ path: f("plan.docx"), format: "DOCX" });
  assert.equal(t.pages.length, 2);
  assert.equal(t.pages[0].label, "Page 1");
  assert.match(t.pages[0].text, /Project Plan[\s\S]*• Write the specs[\s\S]*Design\tAsha/);
  assert.match(t.pages[1].text, /Launch is planned for June/);
  const { blocks } = await officeBlocks({ path: f("plan.docx"), format: "DOCX" });
  assert.deepEqual(
    blocks.map((b) => b.type),
    ["heading", "paragraph", "list", "table", "pagebreak", "heading", "paragraph"],
  );
  assert.deepEqual(blocks[0], { type: "heading", level: 1, text: "Project Plan" });
  assert.deepEqual(blocks[3], { type: "table", rows: [["Task", "Owner"], ["Design", "Asha"]] });
});

test("PPTX slides follow presentation order", async () => {
  await makePptx(f("deck.pptx"));
  const t = await officeText({ path: f("deck.pptx"), format: "PPTX" });
  assert.deepEqual(t.pages.map((p) => p.label), ["Slide 1", "Slide 2"]);
  assert.match(t.pages[0].text, /Intro Slide\nWelcome everyone/);
  assert.match(t.pages[1].text, /Details & numbers/);
  const b = await officeBlocks({ path: f("deck.pptx"), format: "PPTX" });
  assert.deepEqual(b.blocks[0], { type: "heading", level: 2, text: "Intro Slide" });
});

test("XLSX written by writeXlsx reads back (numbers, unicode, sparse cells)", async () => {
  await writeXlsx(
    [
      { name: "Sales/2026", rows: [["Name", "Amount"], ["Zoë", 12.5], ["नमस्ते", 7]] },
      { name: "Sales/2026", rows: [["only"]] },
    ],
    f("book.xlsx"),
  );
  const { sheets } = await sheetRead({ path: f("book.xlsx"), format: "XLSX" });
  assert.equal(sheets.length, 2);
  assert.equal(sheets[0].name, "Sales 2026");
  assert.equal(sheets[1].name, "Sales 2026 (2)");
  assert.deepEqual(sheets[0].rows, [["Name", "Amount"], ["Zoë", "12.5"], ["नमस्ते", "7"]]);
  const t = await officeText({ path: f("book.xlsx"), format: "XLSX" });
  assert.equal(t.pages[0].label, "Sheet: Sales 2026");
  // Valid OOXML package structure.
  const z = unzipSync(await readFile(f("book.xlsx")));
  assert.ok(z["[Content_Types].xml"] && z["xl/workbook.xml"] && z["xl/worksheets/sheet2.xml"]);
});

test("RTF, CSV and Markdown parsing", async () => {
  const rtf = String.raw`{\rtf1\ansi\ansicpg1252{\fonttbl{\f0 Arial;}}{\colortbl;\red0\green0\blue0;}{\*\generator Test;}\f0 Hello \b bold\b0  world.\par Caf\'e9 ${"\\"}u8364? price\par}`;
  assert.equal(rtfToText(rtf), "Hello bold world.\nCafé € price");
  assert.deepEqual(parseCsv('a,b\n"x, y","he said ""hi"""\n"multi\nline",2'), [["a", "b"], ["x, y", 'he said "hi"'], ["multi\nline", "2"]]);
  const md = markdownToBlocks("# Title\n\nSome **bold** text.\n\n- one\n- two\n\n1. first\n\n| A | B |\n|---|---|\n| 1 | 2 |\n");
  assert.deepEqual(md, [
    { type: "heading", level: 1, text: "Title" },
    { type: "paragraph", text: "Some bold text." },
    { type: "list", ordered: false, items: ["one", "two"] },
    { type: "list", ordered: true, items: ["first"] },
    { type: "table", rows: [["A", "B"], ["1", "2"]] },
  ]);
  await writeFile(f("notes.rtf"), rtf);
  assert.match((await officeText({ path: f("notes.rtf"), format: "RTF" })).pages[0].text, /Café/);
});

test("writeDocx output re-reads with the same structure; writeCsv has BOM", async () => {
  const png = f("pic.png");
  await sharp({ create: { width: 50, height: 40, channels: 3, background: "#00f" } }).png().toFile(png);
  await writeDocx(
    [
      { type: "heading", level: 1, text: "Hello" },
      { type: "paragraph", text: "Body <with> & chars\u0001" },
      { type: "list", ordered: true, items: ["a", "b"] },
      { type: "table", rows: [["x", "y"], ["1"]] },
      { type: "image", path: png, width: 50, height: 40 },
      { type: "pagebreak" },
      { type: "paragraph", text: "After break" },
    ],
    f("gen.docx"),
    "Gen",
  );
  const { blocks } = await officeBlocks({ path: f("gen.docx"), format: "DOCX" });
  assert.deepEqual(blocks[0], { type: "heading", level: 1, text: "Hello" });
  assert.deepEqual(blocks[1], { type: "paragraph", text: "Body <with> & chars" });
  assert.deepEqual(blocks[2], { type: "list", ordered: true, items: ["a", "b"] });
  assert.deepEqual(blocks[3], { type: "table", rows: [["x", "y"], ["1", ""]] });
  assert.ok(blocks.some((b) => b.type === "pagebreak"));
  assert.ok(Object.keys(unzipSync(await readFile(f("gen.docx")))).some((k) => k.startsWith("word/media/")), "image embedded");
  await writeCsv([["a", "b,c"], [1, 'q"']], f("t.csv"));
  const csv = await readFile(f("t.csv"), "utf8");
  assert.equal(csv, '﻿a,"b,c"\r\n1,"q"""\r\n');
  const html = blocksToHtml([{ type: "paragraph", text: "<script>x</script>" }, { type: "image", path: png, width: 50, height: 40 }]);
  assert.ok(!html.includes("<script>x"));
  assert.match(html, /src="data:image\/png;base64,/);
});

// ---------- handlers with a mocked AI ----------

test("pdf.summarize: short docs go whole; a 200-page PDF uses map-reduce under the size limit", { timeout: 120_000 }, async () => {
  const short = makeCtx([fileInfo(f("report.pdf"), "report.pdf", "pdf", "PDF")]);
  const r1 = await pdfHandlers["pdf.summarize"]!(short.ctx);
  assert.equal(short.ai.requests.length, 1);
  assert.equal(short.ai.requests[0].task, "summarize");
  assert.match(short.ai.requests[0].text, /\[Page 1\]/);
  assert.equal(r1.textFormat, "markdown");
  assert.equal(r1.textName, "report summary");

  await makeLongPdf(f("long.pdf"), 200);
  const long = makeCtx([fileInfo(f("long.pdf"), "long.pdf", "pdf", "PDF")]);
  const r2 = await pdfHandlers["pdf.summarize"]!(long.ctx);
  const reqs = long.ai.requests;
  assert.ok(reqs.length > 3, `expected map-reduce, got ${reqs.length} requests`);
  assert.ok(reqs.filter((q) => q.task === "summarize-notes").length >= 3);
  assert.equal(reqs[reqs.length - 1].task, "summarize");
  for (const q of reqs) assert.ok(q.text.length <= WHOLE_DOC_CHARS + 500, `request of ${q.text.length} chars`);
  assert.equal(r2.usage?.requests, reqs.length);
  assert.equal(r2.stats?.pages, 200);
});

test("pdf.translate keeps structure and writes a PDF (printToPDF stubbed)", async () => {
  let html = "";
  const orig = pdfOut.htmlToPdf;
  pdfOut.htmlToPdf = async (h, out) => {
    html = h;
    await writeFile(out, "%PDF-1.4\n% stub\n");
  };
  try {
    const { ctx, ai } = makeCtx([fileInfo(f("report.pdf"), "report.pdf", "pdf", "PDF")], { language: "French" });
    const r = await pdfHandlers["pdf.translate"]!(ctx);
    assert.equal(r.files?.length, 1);
    assert.match(r.files![0], /report \(French\)\.pdf$/);
    assert.ok(ai.requests.every((q) => q.task === "translate" && /French/.test(q.instruction ?? "")));
    assert.match(html, /<h1>\[FR\] Quarterly Report<\/h1>/);
    assert.match(html, /<li>\[FR\] Hire two engineers<\/li>/);
    assert.match(html, /<td>\[FR\] North<\/td><td>1200<\/td>/, "numbers aren't sent for translation");
    assert.match(html, /class="pb"/);
  } finally {
    pdfOut.htmlToPdf = orig;
  }
});

test("pdf.convert docx/txt/png, tables xlsx/csv, images, compress, ask", { timeout: 120_000 }, async () => {
  const file = () => [fileInfo(f("report.pdf"), "report.pdf", "pdf", "PDF")];
  const docx = await pdfHandlers["pdf.convert"]!(makeCtx(file(), { format: "docx" }).ctx);
  const back = await officeBlocks({ path: docx.files![0], format: "DOCX" });
  assert.deepEqual(back.blocks[0], { type: "heading", level: 1, text: "Quarterly Report" });
  assert.ok(back.blocks.some((b) => b.type === "table"));
  assert.ok(unzipSync(await readFile(docx.files![0]))["word/document.xml"]);
  const txt = await pdfHandlers["pdf.convert"]!(makeCtx(file(), { format: "txt" }).ctx);
  assert.match(await readFile(txt.files![0], "utf8"), /Quarterly Report/);
  const png = await pdfHandlers["pdf.convert"]!(makeCtx(file(), { format: "png", dpi: "96", pages: "2-3" }).ctx);
  assert.equal(png.files!.length, 2);
  for (const p of png.files!) assert.ok(isPng(await readFile(p)));
  await assert.rejects(pdfHandlers["pdf.convert"]!(makeCtx(file(), { format: "png", pages: "9" }).ctx), /outside this PDF/);

  const xl = await pdfHandlers["pdf.tables"]!(makeCtx(file(), { format: "xlsx" }).ctx);
  const sheets = (await sheetRead({ path: xl.files![0], format: "XLSX" })).sheets;
  assert.equal(sheets[0].name, "Page 1");
  assert.deepEqual(sheets[0].rows[1], ["North", "1200", "1350"]);
  const csv = await pdfHandlers["pdf.tables"]!(makeCtx(file(), { format: "csv" }).ctx);
  assert.match(await readFile(csv.files![0], "utf8"), /Region,Q1,Q2/);
  await assert.rejects(pdfHandlers["pdf.tables"]!(makeCtx([fileInfo(f("long.pdf"), "long.pdf", "pdf", "PDF")]).ctx), /No tables/);

  const imgs = await pdfHandlers["pdf.images"]!(makeCtx(file(), { minSize: "100" }).ctx);
  assert.equal(imgs.files!.length, 1);

  const strong = await pdfHandlers["pdf.compress"]!(makeCtx([fileInfo(f("long.pdf"), "long.pdf", "pdf", "PDF")], { mode: "lossless" }).ctx);
  // Either smaller (file returned) or not (no file, explanation) — never a bigger file reported as success.
  if (strong.files!.length) assert.ok((await stat(strong.files![0])).size < (await stat(f("long.pdf"))).size);
  else assert.match(strong.text ?? "", /already well optimised/);

  const a = makeCtx([fileInfo(f("report.pdf"), "a.pdf", "pdf", "PDF"), fileInfo(f("long.pdf"), "b.pdf", "pdf", "PDF")]);
  const s = await pdfHandlers["pdf.ask"]!(a.ctx);
  assert.equal(s.session?.pages, 203);
  assert.equal(a.sessions[0].pages[0].label, "a.pdf · Page 1");
  assert.equal(a.sessions[0].pages[3].label, "b.pdf · Page 1");
  assert.equal(new Set(a.sessions[0].pages.map((p) => p.n)).size, 203);
});

test("doc handlers: compare, rewrite, translate, convert, sheet convert", { timeout: 120_000 }, async () => {
  await writeFile(f("a.txt"), "Contract A. Payment due in 30 days.\n\nTermination with 60 days notice.");
  const c = makeCtx([fileInfo(f("plan.docx"), "plan.docx", "document", "DOCX"), fileInfo(f("a.txt"), "a.txt", "document", "TXT"), fileInfo(f("report.pdf"), "report.pdf", "pdf", "PDF")]);
  const r = await docHandlers["doc.compare"]!(c.ctx);
  assert.equal(c.ai.requests.length, 1);
  assert.equal(c.ai.requests[0].task, "compare");
  assert.match(c.ai.requests[0].text, /=== Document 1: plan\.docx ===[\s\S]*=== Document 2: a\.txt ===[\s\S]*=== Document 3: report\.pdf ===/);
  assert.equal(r.stats?.documents, 3);

  // Long documents are condensed before comparing; no request exceeds the limit.
  const big = makeCtx([fileInfo(f("long.pdf"), "long.pdf", "pdf", "PDF"), fileInfo(f("a.txt"), "a.txt", "document", "TXT")]);
  await docHandlers["doc.compare"]!(big.ctx);
  assert.ok(big.ai.requests.some((q) => q.task === "summarize-notes"));
  for (const q of big.ai.requests) assert.ok(q.text.length <= WHOLE_DOC_CHARS + 500);

  const rw = await docHandlers["doc.rewrite"]!(makeCtx([fileInfo(f("a.txt"), "a.txt", "document", "TXT")], { tone: "formal", format: "docx" }).ctx);
  assert.match(rw.files![0], /a \(formal\)\.docx$/);
  assert.ok((await stat(rw.files![0])).size > 0);

  const orig = pdfOut.htmlToPdf;
  pdfOut.htmlToPdf = async (_h, out) => writeFile(out, "%PDF-1.4\n");
  try {
    const tr = await docHandlers["doc.translate"]!(makeCtx([fileInfo(f("plan.docx"), "plan.docx", "document", "DOCX")], { language: "Hindi", format: "docx" }).ctx);
    const tb = await officeBlocks({ path: tr.files![0], format: "DOCX" });
    assert.deepEqual(tb.blocks[0], { type: "heading", level: 1, text: "[FR] Project Plan" });
    assert.ok(tb.blocks.some((b) => b.type === "table"));
    const pdf = await docHandlers["doc.convert"]!(makeCtx([fileInfo(f("plan.docx"), "plan.docx", "document", "DOCX")], { format: "pdf" }).ctx);
    assert.ok(isPdf(await readFile(pdf.files![0])));
  } finally {
    pdfOut.htmlToPdf = orig;
  }
  await assert.rejects(docHandlers["doc.convert"]!(makeCtx([fileInfo(f("plan.docx"), "plan.docx", "document", "DOCX")], { format: "docx" }).ctx), /already/);

  const toCsv = await docHandlers["sheet.convert"]!(makeCtx([fileInfo(f("book.xlsx"), "book.xlsx", "spreadsheet", "XLSX")], { format: "csv" }).ctx);
  assert.equal(toCsv.files!.length, 2);
  await writeFile(f("data.csv"), "name,qty\nPen,3\n");
  const toXl = await docHandlers["sheet.convert"]!(makeCtx([fileInfo(f("data.csv"), "data.csv", "spreadsheet", "CSV")], { format: "xlsx" }).ctx);
  assert.deepEqual((await sheetRead({ path: toXl.files![0], format: "XLSX" })).sheets[0].rows, [["name", "qty"], ["Pen", "3"]]);

  const ask = makeCtx([fileInfo(f("deck.pptx"), "deck.pptx", "presentation", "PPTX")]);
  const s = await docHandlers["doc.ask"]!(ask.ctx);
  assert.equal(s.session?.pages, 2);
  assert.equal(ask.sessions[0].pages[0].label, "Slide 1");
});

test("parsePageRange", () => {
  assert.deepEqual(parsePageRange("", 3), [1, 2, 3]);
  assert.deepEqual(parsePageRange("1-2, 3", 5), [1, 2, 3]);
  assert.deepEqual(parsePageRange("4-", 5), [4, 5]);
  assert.throws(() => parsePageRange("0", 5));
  assert.throws(() => parsePageRange("abc", 5));
});
