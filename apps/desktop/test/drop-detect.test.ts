import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { detectBuffer, detectFile } from "../src/main/drop/detect";
import { actionsFor } from "../src/main/drop/catalog";
import type { DropFile, DropKind } from "../src/shared/drop";

const B = (...parts: (number[] | string | Buffer)[]) =>
  Buffer.concat(parts.map((p) => (typeof p === "string" ? Buffer.from(p, "latin1") : Buffer.isBuffer(p) ? p : Buffer.from(p))));
const pad = (b: Buffer, n = 512) => Buffer.concat([b, Buffer.alloc(Math.max(0, n - b.length))]);

function det(buf: Buffer, name: string) {
  return detectBuffer(buf, buf, buf.length, name);
}

const u32be = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const u32le = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};
const ftyp = (major: string, ...compat: string[]) => B(u32be(16 + compat.length * 4), "ftyp", major.padEnd(4, " "), [0, 0, 0, 0], ...compat.map((c) => c.padEnd(4, " ")));

const office = (prefix: string) =>
  Buffer.from(zipSync({ "[Content_Types].xml": strToU8("<Types/>"), [`${prefix}/document.xml`]: strToU8("<x/>"), "docProps/app.xml": strToU8("<x/>") }));

const CASES: [string, Buffer, string, DropKind, string][] = [
  ["PNG", pad(B([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "a.png", "image", "PNG"],
  ["JPEG", pad(B([0xff, 0xd8, 0xff, 0xe0])), "a.jpg", "image", "JPEG"],
  ["WEBP", pad(B("RIFF", u32le(100), "WEBPVP8 ")), "a.webp", "image", "WEBP"],
  ["TIFF LE", pad(B([0x49, 0x49, 0x2a, 0x00])), "a.tif", "image", "TIFF"],
  ["TIFF BE", pad(B([0x4d, 0x4d, 0x00, 0x2a])), "a.tiff", "image", "TIFF"],
  ["BMP", pad(B("BM", u32le(512), [0, 0, 0, 0], u32le(54), u32le(40))), "a.bmp", "image", "BMP"],
  ["GIF", pad(B("GIF89a")), "a.gif", "image", "GIF"],
  ["PDF", pad(B("%PDF-1.7\n")), "a.pdf", "pdf", "PDF"],
  ["PDF with junk before header", pad(B("garbage\n%PDF-1.4\n")), "a.pdf", "pdf", "PDF"],
  ["DOCX", office("word"), "a.docx", "document", "DOCX"],
  ["XLSX", office("xl"), "a.xlsx", "spreadsheet", "XLSX"],
  ["PPTX", office("ppt"), "a.pptx", "presentation", "PPTX"],
  ["DOCX renamed .zip", office("word"), "a.zip", "document", "DOCX"],
  ["ZIP", Buffer.from(zipSync({ "a.txt": strToU8("hi") })), "a.zip", "archive", "ZIP"],
  ["RTF", pad(B("{\\rtf1\\ansi hello}"), 0), "a.rtf", "document", "RTF"],
  ["WAV", pad(B("RIFF", u32le(100), "WAVEfmt ")), "a.wav", "audio", "WAV"],
  ["AVI", pad(B("RIFF", u32le(100), "AVI LIST")), "a.avi", "video", "AVI"],
  ["FLAC", pad(B("fLaC")), "a.flac", "audio", "FLAC"],
  ["OGG", pad(B("OggS", [0, 2], "vorbis")), "a.ogg", "audio", "OGG"],
  ["WEBM", pad(B([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01], "B\x82\x84webm")), "a.webm", "video", "WEBM"],
  ["MKV", pad(B([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01], "B\x82\x88matroska")), "a.mkv", "video", "MKV"],
  ["MP4", pad(ftyp("isom", "isom", "iso2")), "a.mp4", "video", "MP4"],
  ["MOV", pad(ftyp("qt", "qt")), "a.mov", "video", "MOV"],
  ["M4A", pad(ftyp("M4A", "M4A", "mp42")), "a.m4a", "audio", "M4A"],
  ["isom named .m4a", pad(ftyp("isom", "isom")), "a.m4a", "audio", "M4A"],
  ["MP3 ID3", pad(B("ID3", [4, 0, 0, 0, 0, 0, 0])), "a.mp3", "audio", "MP3"],
  ["MP3 frame sync", pad(B([0xff, 0xfb, 0x90, 0x64])), "a.mp3", "audio", "MP3"],
  ["AAC ADTS", pad(B([0xff, 0xf1, 0x50, 0x80])), "a.aac", "audio", "AAC"],
  ["TXT", Buffer.from("Hello world\nSecond line — with UTF-8 ✓\n", "utf8"), "notes.txt", "document", "TXT"],
  ["CSV", B("a,b,c\n1,2,3\n"), "data.csv", "spreadsheet", "CSV"],
  ["Markdown", B("# Title\n\nBody\n"), "readme.md", "document", "Markdown"],
];

for (const [label, buf, name, kind, format] of CASES) {
  test(`detect: ${label}`, () => {
    const d = det(buf, name);
    assert.equal(d.kind, kind, `${label} kind`);
    assert.equal(d.format, format, `${label} format`);
    assert.equal(d.issue, undefined, `${label} should be usable`);
  });
}

test("detect: content beats extension (PNG named .jpg)", () => {
  const d = det(pad(B([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "photo.jpg");
  assert.equal(d.format, "PNG");
  assert.equal(d.ext, "png");
});

test("detect: OLE legacy and encrypted Office", () => {
  const ole = (stream: string) => pad(B([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], Buffer.alloc(500), Buffer.from(stream, "utf16le")), 2048);
  const doc = det(ole("WordDocument"), "old.doc");
  assert.equal(doc.format, "DOC");
  assert.equal(doc.issue, "legacy");
  const enc = det(ole("EncryptionInfo"), "secret.docx");
  assert.equal(enc.issue, "encrypted");
  assert.equal(enc.kind, "document");
  const encX = det(ole("EncryptedPackage"), "secret.xlsx");
  assert.equal(encX.issue, "encrypted");
  assert.equal(encX.kind, "spreadsheet");
});

test("detect: unsupported and dangerous files", () => {
  assert.equal(det(pad(B("MZ", [0x90, 0, 3, 0])), "setup.exe").issue, "unsupported");
  assert.equal(det(pad(B("MZ", [0x90, 0, 3, 0])), "invoice.pdf").issue, "unsupported", "an EXE renamed .pdf is still an EXE");
  assert.equal(det(pad(B([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])), "a.rar").issue, "unsupported");
  assert.equal(det(pad(ftyp("heic", "heic")), "a.heic").issue, "unsupported");
});

test("detect: binary junk named .pdf is corrupt, unknown binary is unsupported", () => {
  const junk = Buffer.from(Array.from({ length: 1024 }, (_, i) => (i * 37) % 256));
  const pdf = det(junk, "report.pdf");
  assert.equal(pdf.issue, "corrupt");
  assert.match(pdf.issueText ?? "", /aren't a valid PDF/);
  assert.equal(det(junk, "thing.xyz").issue, "unsupported");
});

test("detect: empty file", () => {
  const d = detectBuffer(Buffer.alloc(0), Buffer.alloc(0), 0, "empty.txt");
  assert.equal(d.issue, "empty");
});

test("detectFile: reads head/tail only and enforces size limits", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nd-detect-"));
  const small = join(dir, "ok.png");
  await writeFile(small, pad(B([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 2048));
  const ok = await detectFile(small, "ok.png");
  assert.equal(ok.kind, "image");
  assert.equal(ok.size, 2048);
  assert.equal(ok.issue, undefined);
  const big = join(dir, "big.png");
  await writeFile(big, pad(B([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 64));
  await truncate(big, 61 * 1024 * 1024); // sparse: fast
  const tooBig = await detectFile(big, "big.png");
  assert.equal(tooBig.issue, "too-large");
  const zip = join(dir, "a.zip");
  await writeFile(zip, office("word"));
  assert.equal((await detectFile(zip, "a.zip")).format, "DOCX");
});

// ---------- catalog ----------

let n = 0;
const file = (kind: DropKind, format: string, extra: Partial<DropFile> = {}): DropFile => ({ id: String(++n), name: `f${n}`, ext: "", size: 100, kind, format, mime: "", ...extra });
const ids = (fs: DropFile[]) => actionsFor(fs).map((a) => a.id);

test("catalog: single files get only their family's actions", () => {
  assert.deepEqual(ids([file("image", "PNG")]), ["image.enhance", "image.compress", "image.convert", "image.removeBg", "image.ocr", "image.toPdf"]);
  assert.deepEqual(ids([file("pdf", "PDF")]), ["pdf.summarize", "pdf.text", "pdf.translate", "pdf.convert", "pdf.tables", "pdf.ask", "pdf.images", "pdf.compress"]);
  assert.ok(ids([file("audio", "MP3")]).every((id) => id.startsWith("audio.")));
  assert.ok(ids([file("video", "MP4")]).every((id) => id.startsWith("video.")));
  assert.deepEqual(ids([file("archive", "ZIP")]), ["zip.extract", "zip.inspect", "zip.summarize", "zip.search"]);
  const doc = ids([file("document", "DOCX")]);
  assert.ok(doc.includes("doc.summarize") && doc.includes("doc.ask") && !doc.includes("doc.compare"));
  assert.ok(ids([file("spreadsheet", "CSV")]).includes("sheet.convert"));
  assert.ok(!ids([file("spreadsheet", "CSV")]).includes("doc.text"));
  assert.deepEqual(ids([file("image", "GIF")]), ["image.convert", "image.compress", "image.toPdf"]);
});

test("catalog: multi-file drops", () => {
  const imgs = ids([file("image", "PNG"), file("image", "JPEG")]);
  assert.ok(imgs.includes("image.toPdf") && imgs.includes("image.compress"));
  const pdfs = ids([file("pdf", "PDF"), file("pdf", "PDF")]);
  assert.ok(pdfs.includes("pdf.ask") && pdfs.includes("doc.compare"));
  assert.ok(!pdfs.includes("pdf.summarize"), "single-file actions aren't offered for several files");
  assert.deepEqual(ids([file("pdf", "PDF"), file("document", "DOCX")]), ["doc.ask", "doc.compare"]);
  assert.deepEqual(ids([file("image", "PNG"), file("audio", "MP3")]), []);
});

test("catalog: files with issues get no actions", () => {
  assert.deepEqual(ids([file("pdf", "PDF", { issue: "encrypted" })]), []);
  assert.deepEqual(ids([file("unknown", "EXE", { issue: "unsupported" })]), []);
  // The usable file in a mixed drop still gets its actions.
  assert.ok(ids([file("image", "PNG"), file("unknown", "X", { issue: "corrupt" })]).includes("image.enhance"));
});
