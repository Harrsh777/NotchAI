import { existsSync } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";

/**
 * Locations of bundled tools and NotchDrop's working folders. Kept free of Electron imports so the processors
 * can be unit-tested with plain Node.
 */

const req = createRequire(__filename);

/** Packaged builds keep native binaries in app.asar.unpacked (child processes can't run from inside an asar). */
export function unpacked(p: string) {
  return p.replace(/app\.asar([\\/])/, "app.asar.unpacked$1");
}

let ffmpeg: string | null = null;
export function ffmpegPath(): string {
  if (ffmpeg) return ffmpeg;
  const p = unpacked(String(req("ffmpeg-static")));
  if (!p || !existsSync(p)) throw new Error("The bundled FFmpeg is missing. Reinstall NotchAI.");
  ffmpeg = p;
  return p;
}

/** A package's install folder (for data files such as pdf.js fonts). */
export function packageDir(name: string) {
  return unpacked(join(req.resolve(`${name}/package.json`), ".."));
}

let tempRoot = join(tmpdir(), "NotchAI-drop");
let cacheRoot = join(tmpdir(), "NotchAI-cache");
export function configureRoots(temp: string, cache: string) {
  tempRoot = temp;
  cacheRoot = cache;
}
export const dropTempRoot = () => tempRoot;
/** Downloaded models / OCR language data (kept between runs). */
export const dropCacheRoot = () => cacheRoot;

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** Safe Windows file name: no path separators, control or reserved characters, bounded length. */
export function sanitizeName(name: string, fallback = "file") {
  let base = basename(String(name ?? "")).normalize("NFC");
  base = base.replace(/[\u0000-\u001f<>:"/\\|?*\u007f]/g, "_").replace(/[. ]+$/, "").trim();
  const ext = extname(base);
  let stem = ext ? base.slice(0, -ext.length) : base;
  if (!stem || RESERVED.test(stem)) stem = `${fallback}${stem ? `_${stem}` : ""}`;
  stem = stem.slice(0, 120);
  return `${stem}${ext.slice(0, 16)}`;
}

/** "report.pdf" -> "report (2).pdf" when it already exists. */
export async function uniquePath(dir: string, name: string) {
  await mkdir(dir, { recursive: true });
  const safe = sanitizeName(name);
  const ext = extname(safe);
  const stem = safe.slice(0, safe.length - ext.length);
  for (let i = 1; i < 10_000; i++) {
    const candidate = join(dir, i === 1 ? safe : `${stem} (${i})${ext}`);
    try {
      await stat(candidate);
    } catch {
      return candidate;
    }
  }
  throw new Error("Couldn't find a free file name in the output folder.");
}

export function stemOf(name: string) {
  const ext = extname(name);
  return ext ? name.slice(0, -ext.length) : name;
}
