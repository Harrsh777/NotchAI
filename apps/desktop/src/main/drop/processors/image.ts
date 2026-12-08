import sharp, { type Sharp } from "sharp";
import { join } from "node:path";
import { mkdir, stat } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { DROP_LIMITS, type ActionId } from "../../../shared/drop";
import { DropError, throwIfAborted, type Handler, type JobCtx, type RegFile } from "../job-types";
import { runFfmpeg } from "../tools/ffmpeg";
import { stemOf } from "../paths";
import { runTask } from "../worker-client";

/**
 * Image processing on this PC with sharp (libvips). BMP (and anything else libvips can't read but FFmpeg can)
 * is decoded through FFmpeg to a temporary PNG first. Originals are never modified.
 */

sharp.cache(false);

const SHARP_OPTS = { limitInputPixels: DROP_LIMITS.maxImagePixels, failOn: "error" as const };

/** Formats libvips reads natively in the bundled sharp build. */
const NATIVE = new Set(["PNG", "JPEG", "WEBP", "TIFF", "GIF"]);

/** Returns a path sharp can decode: the original, or an FFmpeg-decoded PNG in `workDir`. */
export async function decodablePath(path: string, format: string, workDir: string, signal: AbortSignal): Promise<string> {
  if (NATIVE.has(format.toUpperCase())) {
    try {
      await sharp(path, SHARP_OPTS).metadata();
      return path;
    } catch (err) {
      if (/pixel limit/i.test((err as Error).message)) throw new DropError("This image is too large to process (over 120 megapixels).", "limit");
      // fall through to FFmpeg (e.g. unusual TIFF compression)
    }
  }
  await mkdir(workDir, { recursive: true });
  const out = join(workDir, `decoded-${randomUUID()}.png`);
  try {
    await runFfmpeg(["-i", path, "-frames:v", "1", out], { signal, timeoutMs: 60_000 });
  } catch (err) {
    if (err instanceof DropError && err.code === "cancelled") throw err;
    throw new DropError("This image is damaged or in a format that can't be read.", "invalid");
  }
  return out;
}

/** A sharp pipeline for the image, EXIF-oriented. */
export async function loadImage(path: string, format: string, workDir: string, signal: AbortSignal): Promise<Sharp> {
  const p = await decodablePath(path, format, workDir, signal);
  const img = sharp(p, SHARP_OPTS).rotate();
  const meta = await sharp(p, SHARP_OPTS).metadata();
  if ((meta.width ?? 0) * (meta.height ?? 0) > DROP_LIMITS.maxImagePixels) throw new DropError("This image is too large to process (over 120 megapixels).", "limit");
  return img;
}

export async function imageMeta(path: string, format: string): Promise<{ width: number; height: number; hasAlpha: boolean; thumb: string }> {
  const work = join(tmpdir(), "NotchAI-meta");
  const ctrl = new AbortController();
  let p: string;
  try {
    p = await decodablePath(path, format, work, ctrl.signal);
  } catch (err) {
    if (err instanceof DropError) throw err;
    throw new DropError("This image is damaged or can't be read.", "invalid");
  }
  try {
    const meta = await sharp(p, SHARP_OPTS).metadata();
    if (!meta.width || !meta.height) throw new Error("no size");
    const rotated = (meta.orientation ?? 1) >= 5;
    const width = rotated ? meta.height : meta.width;
    const height = rotated ? meta.width : meta.height;
    if (width * height > DROP_LIMITS.maxImagePixels) throw new DropError("This image is too large to process (over 120 megapixels).", "limit");
    const thumb = await sharp(p, SHARP_OPTS)
      .rotate()
      .resize(240, 240, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 78 })
      .toBuffer();
    return { width, height, hasAlpha: !!meta.hasAlpha, thumb: `data:image/jpeg;base64,${thumb.toString("base64")}` };
  } catch (err) {
    if (err instanceof DropError) throw err;
    if (/pixel limit/i.test((err as Error).message)) throw new DropError("This image is too large to process (over 120 megapixels).", "limit");
    throw new DropError("This image is damaged or can't be read.", "invalid");
  }
}

type OutFormat = "png" | "jpg" | "webp";

function encode(img: Sharp, format: OutFormat, quality: number, opts: { background?: string; palette?: boolean } = {}) {
  // keepIccProfile keeps colour accurate; orientation was already applied by rotate().
  img = img.keepIccProfile();
  if (format === "jpg") return img.flatten({ background: opts.background ?? "#ffffff" }).jpeg({ quality, mozjpeg: true });
  if (format === "webp") return img.webp({ quality, effort: 5, alphaQuality: Math.max(quality, 80) });
  return img.png(opts.palette ? { palette: true, quality, effort: 8, compressionLevel: 9 } : { compressionLevel: 9, adaptiveFiltering: true });
}

const EXT: Record<OutFormat, string> = { png: "png", jpg: "jpg", webp: "webp" };

function sameFormat(f: RegFile): OutFormat {
  if (f.info.format === "JPEG") return "jpg";
  if (f.info.format === "WEBP") return "webp";
  return "png";
}

async function eachFile<T>(ctx: JobCtx, label: string, fn: (f: RegFile, i: number) => Promise<T>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ctx.files.length; i++) {
    throwIfAborted(ctx.signal);
    const f = ctx.files[i];
    ctx.progress(ctx.files.length > 1 ? `${label} ${i + 1} of ${ctx.files.length}…` : `${label}…`, ctx.files.length > 1 ? Math.round((i / ctx.files.length) * 100) : undefined);
    out.push(await fn(f, i));
  }
  return out;
}

const fmtSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// ---------- handlers ----------

const enhance: Handler = async (ctx) => {
  const scale = Number(ctx.options.upscale ?? 1) || 1;
  const strength = String(ctx.options.strength ?? "balanced");
  const denoise = ctx.options.denoise !== false;
  const k = strength === "subtle" ? 0.6 : strength === "strong" ? 1.6 : 1;
  const warnings: string[] = [];
  const files = await eachFile(ctx, "Enhancing", async (f) => {
    const img = await loadImage(f.path, f.info.format, ctx.work, ctx.signal);
    const meta = await img.clone().metadata();
    const rotated = (meta.orientation ?? 1) >= 5;
    let w = (rotated ? meta.height : meta.width) ?? 0;
    let h = (rotated ? meta.width : meta.height) ?? 0;
    let s = scale;
    while (s > 1 && w * s * h * s > DROP_LIMITS.maxImagePixels) s /= 2;
    if (s < scale) warnings.push(`${f.info.name}: upscaled ${s}× instead of ${scale}× to stay under 120 megapixels.`);
    let p = img;
    if (denoise) p = p.median(strength === "strong" ? 5 : 3);
    if (s > 1) {
      w = Math.round(w * s);
      h = Math.round(h * s);
      p = p.resize(w, h, { kernel: "lanczos3" });
    }
    p = p
      .clahe({ width: Math.max(8, Math.round(w / 8)), height: Math.max(8, Math.round(h / 8)), maxSlope: Math.round(2 + k) })
      .modulate({ saturation: 1 + 0.08 * k, brightness: 1 })
      .sharpen({ sigma: 0.8 + 0.5 * k, m1: 0.5, m2: 1.5 + k, x1: 2, y2: 10, y3: 20 });
    const fmt: OutFormat = f.info.format === "JPEG" ? "jpg" : "png";
    const out = await ctx.outPath(`${stemOf(f.info.name)} (enhanced).${EXT[fmt]}`);
    await encode(p, fmt, 92).toFile(out);
    return out;
  });
  return {
    files,
    warnings,
    text: `Enhanced on this PC with local image processing (noise reduction, ${scale > 1 ? `${scale}× Lanczos upscaling, ` : ""}local contrast and sharpening). This isn't generative AI, so no details are invented. The original is unchanged.`,
    textFormat: "plain",
  };
};

const compress: Handler = async (ctx) => {
  const quality = Number(ctx.options.quality ?? 75);
  const target = String(ctx.options.format ?? "same");
  const maxEdge = Number(ctx.options.maxEdge ?? 0);
  const warnings: string[] = [];
  let before = 0;
  let after = 0;
  const files = await eachFile(ctx, "Compressing", async (f) => {
    let img = await loadImage(f.path, f.info.format, ctx.work, ctx.signal);
    if (maxEdge > 0) img = img.resize(maxEdge, maxEdge, { fit: "inside", withoutEnlargement: true });
    const fmt: OutFormat = target === "same" ? sameFormat(f) : (target as OutFormat);
    let buf = await encode(img.clone(), fmt, quality, { palette: fmt === "png" }).toBuffer();
    if (fmt === "png" && buf.length >= f.info.size) {
      // Palette quantisation didn't help (photos): try lossless max compression.
      const alt = await encode(img.clone(), "png", quality).toBuffer();
      if (alt.length < buf.length) buf = alt;
    }
    const out = await ctx.outPath(`${stemOf(f.info.name)} (compressed).${EXT[fmt]}`);
    await sharp(buf).toFile(out);
    const size = (await stat(out)).size;
    before += f.info.size;
    after += size;
    if (size >= f.info.size) warnings.push(`${f.info.name} is already well compressed: the new file isn't smaller (${fmtSize(size)}). Try a lower quality, a smaller size, or WEBP.`);
    return out;
  });
  const saved = before > 0 ? Math.round((1 - after / before) * 100) : 0;
  return {
    files,
    warnings,
    stats: { "Original size": fmtSize(before), "New size": fmtSize(after), Saved: `${Math.max(0, saved)}%` },
  };
};

const convert: Handler = async (ctx) => {
  const fmt = String(ctx.options.format ?? "png") as OutFormat;
  if (!["png", "jpg", "webp"].includes(fmt)) throw new DropError("Choose PNG, JPG or WEBP.", "invalid");
  const background = String(ctx.options.background ?? "#ffffff");
  const warnings: string[] = [];
  const files = await eachFile(ctx, "Converting", async (f) => {
    const img = await loadImage(f.path, f.info.format, ctx.work, ctx.signal);
    if (fmt === "jpg" && f.info.meta?.hasAlpha) warnings.push(`${f.info.name}: JPG has no transparency, so transparent areas were filled with ${background === "#000000" ? "black" : "white"}.`);
    const out = await ctx.outPath(`${stemOf(f.info.name)}.${EXT[fmt]}`);
    await encode(img, fmt, fmt === "png" ? 100 : 90, { background }).toFile(out);
    return out;
  });
  return { files, warnings };
};

const removeBg: Handler = async (ctx) => {
  const files = await eachFile(ctx, "Removing background", async (f, i) => {
    const input = await decodablePath(f.path, f.info.format, ctx.work, ctx.signal);
    const out = await ctx.outPath(`${stemOf(f.info.name)} (no background).png`);
    // Loaded on first use: ONNX Runtime is large and most sessions never need it.
    const { removeBackground } = await import("./bgremove");
    await removeBackground(input, out, {
      signal: ctx.signal,
      workDir: ctx.work,
      progress: (stage, pct) => ctx.progress(ctx.files.length > 1 ? `${stage} (${i + 1}/${ctx.files.length})` : stage, pct),
    });
    return out;
  });
  return { files };
};

const ocr: Handler = async (ctx) => {
  const languages = String(ctx.options.ocrLanguages || ctx.settings?.drop?.ocrLanguages || "eng");
  ctx.progress("Preparing images…");
  const buffers: Buffer[] = [];
  for (const f of ctx.files) {
    throwIfAborted(ctx.signal);
    const img = await loadImage(f.path, f.info.format, ctx.work, ctx.signal);
    // Grayscale and a sensible size help Tesseract with phone photos and tiny screenshots alike.
    const meta = await img.clone().metadata();
    const longEdge = Math.max(meta.width ?? 0, meta.height ?? 0);
    let p = img.flatten({ background: "#ffffff" }).grayscale();
    if (longEdge && longEdge < 1200) p = p.resize({ width: Math.round(((meta.width ?? 1) * 1800) / longEdge), kernel: "lanczos3" });
    else if (longEdge > 5000) p = p.resize(5000, 5000, { fit: "inside" });
    buffers.push(await p.png().toBuffer());
  }
  ctx.progress("Reading text…", 0);
  const { ocrImages } = await import("./ocr");
  const results: { text: string; confidence: number }[] = await ocrImages(buffers, {
    languages,
    signal: ctx.signal,
    progress: (done: number, total: number) => ctx.progress(total > 1 ? `Reading text (${done}/${total})…` : "Reading text…", Math.round((done / total) * 100)),
  });
  const multi = ctx.files.length > 1;
  const text = results
    .map((r, i) => (multi ? `## ${ctx.files[i].info.name}\n\n${r.text.trim() || "(no text found)"}` : r.text.trim()))
    .join("\n\n")
    .trim();
  const conf = results.length ? Math.round(results.reduce((a, r) => a + r.confidence, 0) / results.length) : 0;
  const warnings: string[] = [];
  if (!text || results.every((r) => !r.text.trim())) warnings.push("No text was found in the image.");
  else if (conf < 60) warnings.push("Low confidence: the image may be blurry, rotated or in another language. Check the text, or pick the right OCR language.");
  return {
    text,
    textFormat: "plain",
    textName: multi ? "OCR text" : `${stemOf(ctx.files[0].info.name)} (text)`,
    stats: { Confidence: `${conf}%`, Characters: text.length },
    warnings,
  };
};

const toPdf: Handler = async (ctx) => {
  const pageSize = String(ctx.options.pageSize ?? "fit") as "fit" | "a4" | "letter";
  const images: { path: string; format: "jpg" | "png"; width: number; height: number }[] = [];
  await mkdir(ctx.work, { recursive: true });
  await eachFile(ctx, "Preparing image", async (f, i) => {
    const img = await loadImage(f.path, f.info.format, ctx.work, ctx.signal);
    const meta = await img.clone().metadata();
    const alpha = !!meta.hasAlpha;
    const format = alpha ? "png" : "jpg";
    const p = join(ctx.work, `page-${i}.${format}`);
    const info = await (alpha ? img.png({ compressionLevel: 9 }) : img.flatten({ background: "#ffffff" }).jpeg({ quality: 90 })).toFile(p);
    images.push({ path: p, format, width: info.width, height: info.height });
  });
  ctx.progress("Building PDF…");
  const name = ctx.files.length === 1 ? `${stemOf(ctx.files[0].info.name)}.pdf` : `Images (${ctx.files.length} pages).pdf`;
  const out = await ctx.outPath(name);
  const r = await runTask("pdf.fromImages", { images, out, pageSize }, { signal: ctx.signal, onProgress: ctx.progress });
  return { files: [out], stats: { Pages: r.pages, Size: fmtSize(r.size) } };
};

export const imageHandlers: Partial<Record<ActionId, Handler>> = {
  "image.enhance": enhance,
  "image.compress": compress,
  "image.convert": convert,
  "image.removeBg": removeBg,
  "image.ocr": ocr,
  "image.toPdf": toPdf,
};
