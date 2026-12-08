import { mkdirSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { createWorker, type Worker } from "tesseract.js";
import { dropCacheRoot } from "../paths";
import { DropError } from "../job-types";

/**
 * Smart OCR: Tesseract (tesseract.js, WebAssembly) running on this PC. Language data is downloaded once per
 * language into the NotchAI cache. Images are cleaned up first (EXIF rotation, grayscale, contrast, upscaling
 * of small text) and pages are auto-rotated. One worker is kept warm for a couple of minutes between jobs.
 */

const LANGS = /^[a-z_]{3,8}(\+[a-z_]{3,8})*$/;
const IDLE_MS = 2 * 60_000;

let cached: { langs: string; worker: Promise<Worker>; timer?: NodeJS.Timeout } | null = null;

async function getWorker(langs: string): Promise<Worker> {
  if (cached && cached.langs === langs) {
    clearTimeout(cached.timer);
    return cached.worker;
  }
  await disposeOcr();
  const cachePath = join(dropCacheRoot(), "tessdata");
  mkdirSync(cachePath, { recursive: true });
  const worker = createWorker(langs.split("+"), 1, { cachePath, errorHandler: () => {} }).catch((err) => {
    cached = null;
    const msg = String((err as Error)?.message ?? err);
    if (/fetch|network|ENOTFOUND|ECONN|download/i.test(msg)) throw new DropError("Couldn't download the OCR language data. Check your internet connection (only needed once per language).", "tool");
    throw new DropError(`OCR couldn't start: ${msg.slice(0, 200)}`, "tool");
  });
  cached = { langs, worker };
  return worker;
}

function scheduleIdle() {
  if (!cached) return;
  clearTimeout(cached.timer);
  cached.timer = setTimeout(() => void disposeOcr(), IDLE_MS);
  cached.timer.unref?.();
}

export async function disposeOcr() {
  const c = cached;
  cached = null;
  if (!c) return;
  clearTimeout(c.timer);
  try {
    await (await c.worker).terminate();
  } catch {
    /* already gone */
  }
}

/** Grayscale, normalised, sensibly sized PNG for Tesseract. */
async function prepare(input: string | Buffer): Promise<Buffer> {
  let img = sharp(input, { failOn: "none", limitInputPixels: 200_000_000 }).rotate();
  const meta = await img.metadata();
  const w = meta.autoOrient?.width ?? meta.width ?? 0;
  const h = meta.autoOrient?.height ?? meta.height ?? 0;
  if (!w || !h) throw new DropError("This image couldn't be read.", "invalid");
  const longEdge = Math.max(w, h);
  // Tesseract likes text ~30 px tall; small screenshots get upscaled, giant scans downscaled.
  const scale = longEdge < 1400 ? Math.min(3, 1800 / longEdge) : longEdge > 4000 ? 4000 / longEdge : 1;
  if (scale !== 1) img = img.resize(Math.round(w * scale), Math.round(h * scale), { kernel: "lanczos3" });
  return img.flatten({ background: "#ffffff" }).grayscale().normalise().png().toBuffer();
}

interface TBlock {
  paragraphs?: { text: string }[];
  text?: string;
}

export async function ocrImages(
  inputs: (string | Buffer)[],
  o: { languages: string; signal: AbortSignal; progress?(done: number, total: number): void },
): Promise<{ text: string; confidence: number }[]> {
  const langs = (o.languages || "eng").trim();
  if (!LANGS.test(langs)) throw new DropError("Unknown OCR language.", "invalid");
  if (o.signal.aborted) throw new DropError("Cancelled.", "cancelled");
  const onAbort = () => void disposeOcr();
  o.signal.addEventListener("abort", onAbort, { once: true });
  try {
    const worker = await getWorker(langs);
    const out: { text: string; confidence: number }[] = [];
    for (let i = 0; i < inputs.length; i++) {
      if (o.signal.aborted) throw new DropError("Cancelled.", "cancelled");
      o.progress?.(i, inputs.length);
      const png = await prepare(inputs[i]);
      const { data } = await worker.recognize(png, { rotateAuto: true }, { text: true, blocks: true });
      if (o.signal.aborted) throw new DropError("Cancelled.", "cancelled");
      const blocks = (data.blocks ?? []) as TBlock[];
      const paras = blocks.flatMap((b) => (b.paragraphs?.length ? b.paragraphs.map((p) => p.text) : [b.text ?? ""]));
      const text = (paras.length ? paras : [data.text ?? ""])
        .map((p) => p.replace(/[ \t]+\n/g, "\n").replace(/\n{2,}/g, "\n").trim())
        .filter(Boolean)
        .join("\n\n");
      out.push({ text, confidence: Math.round(data.confidence ?? 0) });
    }
    o.progress?.(inputs.length, inputs.length);
    return out;
  } catch (err) {
    if (o.signal.aborted) throw new DropError("Cancelled.", "cancelled");
    throw err;
  } finally {
    o.signal.removeEventListener("abort", onAbort);
    scheduleIdle();
  }
}
