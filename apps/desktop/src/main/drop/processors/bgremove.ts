import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import * as ort from "onnxruntime-node";
import { dropCacheRoot } from "../paths";
import { DropError, throwIfAborted } from "../job-types";

/**
 * Local background removal: the rembg "silueta" model (U²-Net, Apache-2.0) run with ONNX Runtime on this PC.
 * The model (44 MB) is downloaded once on first use, verified by size and SHA-256, and cached.
 */

export const MODEL = {
  name: "silueta.onnx",
  url: "https://github.com/danielgatis/rembg/releases/download/v0.0.0/silueta.onnx",
  size: 44_173_029,
  sha256: "75da6c8d2f8096ec743d071951be73b4a8bc7b3e51d9a6625d63644f90ffeedb",
};

const SIDE = 320;
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

type Progress = (stage: string, percent?: number) => void;

let session: Promise<ort.InferenceSession> | null = null;
let downloading: Promise<string> | null = null;

export const modelPath = () => join(dropCacheRoot(), "models", MODEL.name);

async function sha256(path: string) {
  const h = createHash("sha256");
  for await (const chunk of createReadStream(path)) h.update(chunk as Buffer);
  return h.digest("hex");
}

async function download(signal: AbortSignal, progress?: Progress): Promise<string> {
  const target = modelPath();
  await mkdir(join(dropCacheRoot(), "models"), { recursive: true });
  const part = `${target}.part`;
  progress?.("Downloading background model (44 MB, first use only)…", 0);
  let res: Response;
  try {
    res = await fetch(MODEL.url, { signal, redirect: "follow" });
  } catch (err) {
    if (signal.aborted) throw new DropError("Cancelled.", "cancelled");
    throw new DropError("Couldn't download the background-removal model. Check your internet connection.", "tool");
  }
  if (!res.ok || !res.body) throw new DropError(`Couldn't download the background-removal model (HTTP ${res.status}).`, "tool");
  const total = Number(res.headers.get("content-length")) || MODEL.size;
  const hash = createHash("sha256");
  const out = createWriteStream(part);
  let got = 0;
  let lastPct = -1;
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      if (signal.aborted) throw new DropError("Cancelled.", "cancelled");
      got += chunk.length;
      if (got > MODEL.size) throw new DropError("The downloaded model is larger than expected.", "tool");
      hash.update(chunk);
      if (!out.write(chunk)) await new Promise<void>((r) => out.once("drain", () => r()));
      const pct = Math.floor((got / total) * 100);
      if (pct !== lastPct) {
        lastPct = pct;
        progress?.("Downloading background model (44 MB, first use only)…", Math.min(99, pct));
      }
    }
    await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())));
    if (got !== MODEL.size || hash.digest("hex") !== MODEL.sha256) throw new DropError("The downloaded model failed its integrity check. Please try again.", "tool");
    await rename(part, target);
    return target;
  } catch (err) {
    out.destroy();
    await rm(part, { force: true });
    throw err;
  }
}

/** Makes sure the verified model is on disk; returns its path. */
export async function ensureModel(signal: AbortSignal, progress?: Progress): Promise<string> {
  const target = modelPath();
  try {
    const s = await stat(target);
    if (s.size === MODEL.size) return target;
    await rm(target, { force: true });
  } catch {
    /* not downloaded yet */
  }
  if (!downloading) downloading = download(signal, progress).finally(() => (downloading = null));
  return downloading;
}

async function getSession(signal: AbortSignal, progress?: Progress) {
  if (!session) {
    session = (async () => {
      const p = await ensureModel(signal, progress);
      // Verify the cached file once per run (a damaged cache is replaced on the next attempt).
      if ((await sha256(p)) !== MODEL.sha256) {
        await rm(p, { force: true });
        throw new DropError("The background model on disk was damaged and has been removed. Please try again.", "tool");
      }
      return ort.InferenceSession.create(p, { graphOptimizationLevel: "all" });
    })();
    session.catch(() => (session = null));
  }
  return session;
}

export async function removeBackground(input: string, out: string, o: { signal: AbortSignal; progress?: Progress; workDir: string }): Promise<void> {
  const s = await getSession(o.signal, o.progress);
  throwIfAborted(o.signal);
  o.progress?.("Finding the subject…");
  const base = sharp(input, { limitInputPixels: 120_000_000 }).rotate();
  const { data: rgba, info } = await base.clone().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;

  // Model input: 320×320 RGB, scaled to 0..1 by the image max (as rembg does), ImageNet-normalised, NCHW.
  const small = await sharp(rgba, { raw: { width, height, channels: 4 } }).removeAlpha().resize(SIDE, SIDE, { fit: "fill", kernel: "lanczos3" }).raw().toBuffer();
  let max = 1;
  for (let i = 0; i < small.length; i++) if (small[i] > max) max = small[i];
  const plane = SIDE * SIDE;
  const tensor = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) tensor[c * plane + i] = (small[i * 3 + c] / max - MEAN[c]) / STD[c];
  }
  const result = await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", tensor, [1, 3, SIDE, SIDE]) });
  throwIfAborted(o.signal);
  const pred = result[s.outputNames[0]].data as Float32Array;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < plane; i++) {
    if (pred[i] < lo) lo = pred[i];
    if (pred[i] > hi) hi = pred[i];
  }
  const range = hi - lo || 1;
  const mask = Buffer.alloc(plane);
  for (let i = 0; i < plane; i++) mask[i] = Math.round(((pred[i] - lo) / range) * 255);

  o.progress?.("Cutting out…");
  // Back to full size, with a light blur to soften the 320 px stair-steps.
  const alpha = await sharp(mask, { raw: { width: SIDE, height: SIDE, channels: 1 } })
    .resize(width, height, { fit: "fill", kernel: "lanczos3" })
    .blur(Math.max(0.3, Math.min(width, height) / 1200))
    .extractChannel(0) // keep it single-channel (libvips may promote to sRGB)
    .raw()
    .toBuffer();
  if (alpha.length !== width * height) throw new DropError("Background removal produced an invalid mask.", "tool");
  // Clean up near-zero / near-full alpha (removes faint halos and pinholes).
  for (let i = 0; i < alpha.length; i++) {
    const a = alpha[i];
    alpha[i] = a < 12 ? 0 : a > 243 ? 255 : a;
  }
  for (let i = 0; i < width * height; i++) rgba[i * 4 + 3] = Math.min(rgba[i * 4 + 3], alpha[i]);
  const tmp = `${out}.part.png`;
  await sharp(rgba, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 9 }).toFile(tmp);
  await rename(tmp, out);
}
