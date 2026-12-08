import { test, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import { deflateSync, strToU8, zipSync } from "fflate";
import { configureRoots, uniquePath } from "../src/main/drop/paths";
import { detectFile, toDropFile } from "../src/main/drop/detect";
import { imageHandlers, imageMeta } from "../src/main/drop/processors/image";
import { imagesToPdf } from "../src/main/drop/processors/image-pdf";
import { safeEntryPath, zipExtract, zipInspect, zipReadTexts, zipSearch } from "../src/main/drop/processors/zip-core";
import { zipHandlers } from "../src/main/drop/processors/zip";
import type { AiClient, JobCtx, RegFile } from "../src/main/drop/job-types";
import { DEFAULT_SETTINGS } from "../src/shared/types";
import type { ActionId } from "../src/shared/drop";

let dir = "";
let out = "";

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "nd-img-"));
  out = join(dir, "out");
  await mkdir(out, { recursive: true });
  // A persistent cache so the background model is downloaded only once across test runs.
  configureRoots(join(dir, "tmp"), join(tmpdir(), "NotchAI-test-cache"));
});

async function reg(path: string, name = path.split(/[\\/]/).pop()!): Promise<RegFile> {
  const det = await detectFile(path, name);
  const info = toDropFile(name, name, det);
  if (info.kind === "image") {
    const m = await imageMeta(path, info.format);
    info.meta = { width: m.width, height: m.height, hasAlpha: m.hasAlpha };
  }
  return { info, path };
}

const mockAi: AiClient = {
  provider: "mock",
  async complete(req) {
    return { text: `SUMMARY(${req.task}): ${req.text.slice(0, 80)}`, usage: { requests: 1, inputTokens: 10, outputTokens: 5 } };
  },
};

function ctx(files: RegFile[], options: Record<string, string | number | boolean> = {}, signal = new AbortController().signal): JobCtx {
  const work = join(dir, "work", String(Math.random()).slice(2));
  return {
    jobId: "t",
    files,
    options,
    signal,
    work,
    outDir: out,
    outPath: (name, d) => uniquePath(d ?? out, name),
    progress: () => {},
    ai: mockAi,
    speech: { session: async () => { throw new Error("no speech in tests"); } },
    settings: DEFAULT_SETTINGS,
  };
}

const run = (id: ActionId, c: JobCtx) => imageHandlers[id]!(c);

/** A 24-bit bottom-up BMP, written by hand (libvips can't make BMPs). */
function bmp(w: number, h: number, rgb: [number, number, number]) {
  const row = Math.ceil((w * 3) / 4) * 4;
  const size = 54 + row * h;
  const b = Buffer.alloc(size);
  b.write("BM", 0, "latin1");
  b.writeUInt32LE(size, 2);
  b.writeUInt32LE(54, 10);
  b.writeUInt32LE(40, 14);
  b.writeInt32LE(w, 18);
  b.writeInt32LE(h, 22);
  b.writeUInt16LE(1, 26);
  b.writeUInt16LE(24, 28);
  b.writeUInt32LE(row * h, 34);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = 54 + y * row + x * 3;
      b[o] = rgb[2];
      b[o + 1] = rgb[1];
      b[o + 2] = rgb[0];
    }
  return b;
}

async function fixtures() {
  const png = join(dir, "alpha.png");
  await sharp({ create: { width: 120, height: 80, channels: 4, background: { r: 0, g: 120, b: 255, alpha: 0.5 } } }).png().toFile(png);
  const jpg = join(dir, "rotated.jpg");
  // 200×100 pixels stored, EXIF orientation 6 (rotate 90° CW): displayed as 100×200.
  await sharp({ create: { width: 200, height: 100, channels: 3, background: "#ff8800" } }).jpeg({ quality: 95 }).withMetadata({ orientation: 6 }).toFile(jpg);
  const webp = join(dir, "pic.webp");
  await sharp({ create: { width: 64, height: 64, channels: 3, background: "#00aa00" } }).webp().toFile(webp);
  const tiff = join(dir, "scan.tiff");
  await sharp({ create: { width: 50, height: 40, channels: 3, background: "#123456" } }).tiff().toFile(tiff);
  const bmpPath = join(dir, "old.bmp");
  await writeFile(bmpPath, bmp(33, 21, [200, 10, 10]));
  // A noisy photo-like image for compression.
  const noise = Buffer.alloc(800 * 600 * 3);
  for (let i = 0; i < noise.length; i++) noise[i] = (Math.sin(i / 97) * 120 + 128 + ((i * 7919) % 31)) & 255;
  const photo = join(dir, "photo.png");
  await sharp(noise, { raw: { width: 800, height: 600, channels: 3 } }).png().toFile(photo);
  return { png, jpg, webp, tiff, bmpPath, photo };
}

let F: Awaited<ReturnType<typeof fixtures>>;
test("fixtures", async () => {
  F = await fixtures();
});

test("imageMeta: dimensions after EXIF rotation, alpha, thumbnail; BMP via FFmpeg", async () => {
  const m = await imageMeta(F.jpg, "JPEG");
  assert.deepEqual([m.width, m.height], [100, 200]);
  assert.match(m.thumb, /^data:image\/jpeg;base64,/);
  assert.equal((await imageMeta(F.png, "PNG")).hasAlpha, true);
  const b = await imageMeta(F.bmpPath, "BMP");
  assert.deepEqual([b.width, b.height], [33, 21]);
});

test("imageMeta: corrupt image is rejected", async () => {
  const bad = join(dir, "broken.png");
  await writeFile(bad, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 7)]));
  await assert.rejects(imageMeta(bad, "PNG"), /damaged|can't be read/);
});

test("convert: PNG→JPG flattens alpha; JPG→PNG keeps orientation; WEBP/TIFF/BMP→PNG/JPG", async () => {
  const r1 = await run("image.convert", ctx([await reg(F.png)], { format: "jpg", background: "#ffffff" }));
  const m1 = await sharp(r1.files![0]).metadata();
  assert.equal(m1.format, "jpeg");
  assert.equal(m1.hasAlpha, false);
  assert.ok(r1.warnings!.some((w) => /transparen/.test(w)));
  const r2 = await run("image.convert", ctx([await reg(F.jpg)], { format: "png" }));
  const m2 = await sharp(r2.files![0]).metadata();
  assert.equal(m2.format, "png");
  assert.deepEqual([m2.width, m2.height], [100, 200], "EXIF orientation applied");
  assert.ok(!m2.orientation || m2.orientation === 1);
  const r3 = await run("image.convert", ctx([await reg(F.png)], { format: "webp" }));
  const m3 = await sharp(r3.files![0]).metadata();
  assert.equal(m3.format, "webp");
  assert.equal(m3.hasAlpha, true, "WEBP keeps transparency");
  for (const [src, fmt, expect] of [[F.webp, "png", "png"], [F.webp, "jpg", "jpeg"], [F.tiff, "png", "png"], [F.bmpPath, "jpg", "jpeg"], [F.bmpPath, "png", "png"]] as const) {
    const r = await run("image.convert", ctx([await reg(src)], { format: fmt }));
    const m = await sharp(r.files![0]).metadata();
    assert.equal(m.format, expect, `${src} → ${fmt}`);
  }
  const bmpOut = await run("image.convert", ctx([await reg(F.bmpPath)], { format: "png" }));
  const px = await sharp(bmpOut.files![0]).raw().toBuffer();
  assert.deepEqual([...px.subarray(0, 3)], [200, 10, 10], "BMP colours decoded correctly");
});

test("compress: smaller output with real sizes in stats", async () => {
  const f = await reg(F.photo);
  const r = await run("image.compress", ctx([f], { quality: 60, format: "jpg", maxEdge: "0" }));
  const size = (await stat(r.files![0])).size;
  assert.ok(size < f.info.size, `compressed ${size} < original ${f.info.size}`);
  assert.ok(r.stats!["Saved"]);
  const r2 = await run("image.compress", ctx([f], { quality: 70, format: "webp", maxEdge: "1280" }));
  assert.equal((await sharp(r2.files![0]).metadata()).format, "webp");
  // Max edge is honoured without enlarging.
  const r3 = await run("image.compress", ctx([f], { quality: 70, format: "same", maxEdge: "400" }));
  const m3 = await sharp(r3.files![0]).metadata();
  assert.equal(Math.max(m3.width!, m3.height!), 400);
});

test("enhance: upscales 2×, keeps the original, honest description", async () => {
  const f = await reg(F.webp);
  const before = await readFile(F.webp);
  const r = await run("image.enhance", ctx([f], { upscale: "2", strength: "balanced", denoise: true }));
  const m = await sharp(r.files![0]).metadata();
  assert.deepEqual([m.width, m.height], [128, 128]);
  assert.match(r.files![0], /\(enhanced\)\.png$/);
  assert.deepEqual(await readFile(F.webp), before, "original untouched");
  assert.match(r.text!, /isn't generative AI/);
});

test("toPdf: one page per image, fit and A4", async () => {
  const files = [await reg(F.png), await reg(F.jpg), await reg(F.bmpPath)];
  const r = await run("image.toPdf", ctx(files, { pageSize: "fit" }));
  const doc = await PDFDocument.load(await readFile(r.files![0]));
  assert.equal(doc.getPageCount(), 3);
  const p2 = doc.getPage(1).getSize();
  assert.deepEqual([Math.round(p2.width), Math.round(p2.height)], [75, 150], "rotated JPEG page is portrait");
  const r2 = await run("image.toPdf", ctx([await reg(F.photo)], { pageSize: "a4" }));
  const a4 = (await PDFDocument.load(await readFile(r2.files![0]))).getPage(0).getSize();
  assert.deepEqual([Math.round(a4.width), Math.round(a4.height)], [842, 595], "wide image → landscape A4");
});

test("imagesToPdf (worker task) directly", async () => {
  const p = join(dir, "direct.pdf");
  const jpg = join(dir, "x.jpg");
  const info = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#ccc" } }).jpeg().toFile(jpg);
  const r = await imagesToPdf({ images: [{ path: jpg, format: "jpg", width: info.width, height: info.height }], out: p, pageSize: "letter" });
  assert.equal(r.pages, 1);
  assert.ok(r.size > 0 && existsSync(p));
});

test("cancellation stops before work", async () => {
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(run("image.convert", ctx([await reg(F.png)], { format: "jpg" }, ac.signal)), /Cancelled/);
});

test("removeBg: transparent background, opaque subject (downloads model on first run)", { timeout: 300_000 }, async () => {
  const subject = join(dir, "subject.png");
  // A red disc with a dark outline on a plain white background.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#ffffff"/><circle cx="200" cy="200" r="110" fill="#d22" stroke="#311" stroke-width="6"/></svg>`;
  await sharp(Buffer.from(svg)).png().toFile(subject);
  const r = await run("image.removeBg", ctx([await reg(subject)]));
  const { data, info } = await sharp(r.files![0]).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.channels, 4);
  const alphaAt = (x: number, y: number) => data[(y * info.width + x) * 4 + 3];
  assert.ok(alphaAt(10, 10) < 30 && alphaAt(390, 390) < 30, `corners transparent (${alphaAt(10, 10)}, ${alphaAt(390, 390)})`);
  assert.ok(alphaAt(200, 200) > 200, `centre opaque (${alphaAt(200, 200)})`);
});

// ---------- ZIP ----------

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return (b: Uint8Array) => {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = t[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
})();

interface RawEntry {
  name: string;
  data?: Uint8Array;
  deflate?: boolean;
  flags?: number;
  declaredSize?: number;
  unixMode?: number;
}

/** Writes a ZIP byte by byte, so malicious names and headers can be crafted. */
function rawZip(entries: RawEntry[]) {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const data = e.data ?? new Uint8Array(0);
    const body = e.deflate ? Buffer.from(deflateSync(data)) : Buffer.from(data);
    const name = Buffer.from(e.name, "utf8");
    const crc = CRC(data);
    const size = e.declaredSize ?? data.length;
    const flags = (e.flags ?? 0) | 0x800;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(flags, 6);
    lh.writeUInt16LE(e.deflate ? 8 : 0, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(size, 22);
    lh.writeUInt16LE(name.length, 26);
    locals.push(lh, name, body);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(e.unixMode ? (3 << 8) | 20 : 20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(flags, 8);
    ch.writeUInt16LE(e.deflate ? 8 : 0, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(size, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(e.unixMode ? (e.unixMode << 16) >>> 0 : 0, 38);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

function docx(text: string) {
  return zipSync({
    "[Content_Types].xml": strToU8("<Types/>"),
    "word/document.xml": strToU8(`<w:document><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p><w:p><w:r><w:t>Second &amp; last</w:t></w:r></w:p></w:body></w:document>`),
  });
}

async function zipFile(name: string, data: Uint8Array) {
  const p = join(dir, name);
  await writeFile(p, data);
  return p;
}

test("safeEntryPath rejects traversal, absolute, drive, UNC, reserved names", () => {
  for (const bad of ["../evil.txt", "a/../../evil.txt", "/etc/passwd", "C:/Windows/x.dll", "c:evil", "\\\\server\\share\\x", "a\\..\\..\\x", "con.txt", "dir/NUL", "x\0y"]) {
    assert.ok("reason" in safeEntryPath(bad), `should reject ${JSON.stringify(bad)}`);
  }
  assert.deepEqual(safeEntryPath("folder\\sub/./file.txt"), { path: "folder/sub/file.txt" });
  assert.deepEqual(safeEntryPath('we"ird?.txt'), { path: "we_ird_.txt" });
});

test("zip: inspect, extract, read texts and search a normal archive", async () => {
  const nested = zipSync({ "inner.txt": strToU8("inside") });
  const p = await zipFile(
    "normal.zip",
    zipSync({
      "docs/readme.txt": strToU8("Hello from the README. The launch date is 12 March."),
      "docs/report.docx": docx("Quarterly revenue grew 12 percent"),
      "img/logo.png": new Uint8Array(await sharp({ create: { width: 4, height: 4, channels: 3, background: "#f00" } }).png().toBuffer()),
      "nested.zip": nested,
      "empty/": new Uint8Array(0),
    }),
  );
  const info = await zipInspect({ path: p });
  assert.equal(info.files, 4);
  assert.equal(info.nested, 1);
  assert.ok(info.entries.some((e) => e.path === "docs/report.docx" && e.type === "Document"));
  assert.ok(info.warnings.some((w) => /nested/.test(w)));

  const dest = join(dir, "x", "normal");
  const ex = await zipExtract({ path: p, dest });
  assert.equal(ex.files, 4);
  assert.equal(ex.folder, dest);
  assert.equal(await readFile(join(dest, "docs", "readme.txt"), "utf8"), "Hello from the README. The launch date is 12 March.");
  assert.ok(existsSync(join(dest, "nested.zip")) && !existsSync(join(dest, "nested")), "nested archive kept as a file, not expanded");
  assert.ok(!existsSync(`${dest}.partial`));

  const texts = await zipReadTexts({ path: p, maxBytes: 100_000, maxFiles: 10 });
  assert.deepEqual(texts.docs.map((d) => d.path).sort(), ["docs/readme.txt", "docs/report.docx"]);
  assert.match(texts.docs.find((d) => d.path.endsWith(".docx"))!.text, /Quarterly revenue grew 12 percent\nSecond & last/);

  const s = await zipSearch({ path: p, query: "revenue", maxResults: 10 });
  assert.deepEqual(s.matches.map((m) => [m.path, m.type]), [["docs/report.docx", "content"]]);
  assert.match(s.matches[0].snippet!, /revenue grew/);
  const byName = await zipSearch({ path: p, query: "LOGO", maxResults: 10 });
  assert.equal(byName.matches[0].path, "img/logo.png");
});

test("zip: PDF inside an archive is read and searched", async () => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont("Helvetica");
  pdf.addPage([300, 200]).drawText("Invoice total due 4200 rupees", { x: 20, y: 100, size: 12, font });
  const p = await zipFile("withpdf.zip", zipSync({ "inv.pdf": await pdf.save() }));
  const t = await zipReadTexts({ path: p, maxBytes: 10_000, maxFiles: 5 });
  assert.match(t.docs[0].text, /Invoice total due 4200 rupees/);
  const s = await zipSearch({ path: p, query: "4200", maxResults: 5 });
  assert.equal(s.matches[0].type, "content");
});

test("zip: malicious names, symlinks and encrypted entries are skipped, the rest extracts", async () => {
  const p = await zipFile(
    "evil.zip",
    rawZip([
      { name: "../evil.txt", data: strToU8("x") },
      { name: "C:/Windows/evil.dll", data: strToU8("x") },
      { name: "\\\\server\\share\\x.txt", data: strToU8("x") },
      { name: "safe/..\\..\\escape.txt", data: strToU8("x") },
      { name: "link", data: strToU8("/etc/passwd"), unixMode: 0o120777 },
      { name: "secret.txt", data: strToU8("x"), flags: 1 },
      { name: "ok/fine.txt", data: strToU8("fine"), deflate: true },
    ]),
  );
  const dest = join(dir, "x", "evil");
  const ex = await zipExtract({ path: p, dest });
  assert.equal(ex.files, 1);
  assert.equal(await readFile(join(dest, "ok", "fine.txt"), "utf8"), "fine");
  assert.equal(ex.skipped.length, 6);
  assert.ok(ex.skipped.some((s) => /traversal/.test(s.reason)));
  assert.ok(ex.skipped.some((s) => /symbolic/.test(s.reason)));
  assert.ok(ex.skipped.some((s) => /password/.test(s.reason)));
  assert.ok(!existsSync(join(dir, "x", "evil.txt")) && !existsSync(join(dir, "evil.txt")));
  const info = await zipInspect({ path: p });
  assert.equal(info.encrypted, 1);
});

test("zip: bombs are stopped by the ratio limit and nothing is left behind", async () => {
  const zeros = new Uint8Array(30 * 1024 * 1024);
  const p = await zipFile("bomb.zip", rawZip([{ name: "a.txt", data: strToU8("ok") }, { name: "zeros.bin", data: zeros, deflate: true }]));
  const dest = join(dir, "x", "bomb");
  await assert.rejects(zipExtract({ path: p, dest }), /compression ratio|ZIP bomb/);
  assert.ok(!existsSync(dest) && !existsSync(`${dest}.partial`), "partial extraction removed");
});

test("zip: entries that inflate past their declared size are stopped", async () => {
  const p = await zipFile("liar.zip", rawZip([{ name: "liar.txt", data: new Uint8Array(50_000).fill(65), deflate: true, declaredSize: 1000 }]));
  await assert.rejects(zipExtract({ path: p, dest: join(dir, "x", "liar") }), /declared size/);
});

test("zip: total size and entry count limits", async () => {
  const p = await zipFile("many.zip", zipSync(Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`f${i}.txt`, strToU8(`file ${i} `.repeat(100))]))));
  await assert.rejects(zipExtract({ path: p, dest: join(dir, "x", "many1"), limits: { maxEntries: 10 } }), /entries/);
  await assert.rejects(zipExtract({ path: p, dest: join(dir, "x", "many2"), limits: { maxTotal: 10_000 } }), /limit|allowed size/);
  const ok = await zipExtract({ path: p, dest: join(dir, "x", "many3") });
  assert.equal(ok.files, 50);
  assert.equal((await readdir(join(dir, "x", "many3"))).length, 50);
});

test("zip: damaged archive is reported", async () => {
  const p = await zipFile("damaged.zip", Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(200, 1)]));
  await assert.rejects(zipInspect({ path: p }), /damaged/);
  const good = Buffer.from(zipSync({ "a.txt": strToU8("hello world hello world") }));
  good[40] ^= 0xff; // corrupt the stored data
  const p2 = await zipFile("crc.zip", good);
  await assert.rejects(zipExtract({ path: p2, dest: join(dir, "x", "crc") }), /checksum|damaged/);
});

test("zip handlers: inspect tree, extract stats, summarise with AI, search", async () => {
  const p = await zipFile("h.zip", zipSync({ "a/notes.md": strToU8("# Plan\nShip on Friday"), "b.txt": strToU8("budget 500") }));
  const f = await reg(p);
  const ins = await zipHandlers["zip.inspect"]!(ctx([f]));
  assert.match(ins.text!, /📁 a\/\n  notes\.md/);
  assert.equal(ins.stats!.Files, 2);
  const ex = await zipHandlers["zip.extract"]!(ctx([f], { dest: "" }));
  assert.ok(existsSync(join(String(ex.stats!.folder), "a", "notes.md")));
  const ex2 = await zipHandlers["zip.extract"]!(ctx([f], { dest: "" }));
  assert.notEqual(ex2.stats!.folder, ex.stats!.folder, "second extraction goes to a new folder");
  const sum = await zipHandlers["zip.summarize"]!(ctx([f]));
  assert.match(sum.text!, /^SUMMARY\(zip-summary\)/);
  assert.equal(sum.stats!["Documents read"], 2);
  const s = await zipHandlers["zip.search"]!(ctx([f], { query: "friday" }));
  assert.equal(s.entries!.length, 1);
  await assert.rejects(zipHandlers["zip.search"]!(ctx([f], { query: " " })), /search for/);
});

test("cleanup", async () => {
  await rm(dir, { recursive: true, force: true });
});

test("image.ocr: reads text from an image (BMP-safe pipeline)", { timeout: 300_000 }, async () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="200"><rect width="900" height="200" fill="#fff"/><text x="30" y="120" font-family="Arial" font-size="64" fill="#000">Hello NotchDrop 2026</text></svg>`;
  const p = join(tmpdir(), `nd-ocr-${Date.now()}.png`);
  await sharp(Buffer.from(svg)).png().toFile(p);
  const r = await imageHandlers["image.ocr"]!(ctx([await reg(p)], { ocrLanguages: "eng" }));
  assert.match(r.text!, /Hello\s+NotchDrop\s+2026/);
  assert.ok(Number(String(r.stats!.Confidence).replace("%", "")) > 50);
});
