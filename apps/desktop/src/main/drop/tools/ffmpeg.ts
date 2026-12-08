import { spawn } from "node:child_process";
import { ffmpegPath } from "../paths";
import { DropError } from "../job-types";

/**
 * FFmpeg as a child process with an argument array (never a shell string, so file names can't inject commands).
 * Progress comes from `-progress pipe:1` and is only reported when the input duration is known.
 */

export interface MediaProbe {
  duration: number; // seconds, 0 if unknown
  video?: { codec: string; width: number; height: number; fps?: number };
  audio?: { codec: string; sampleRate?: number; channels?: string };
  bitrate?: number; // kb/s
}

export interface RunOptions {
  signal: AbortSignal;
  /** Total media duration in seconds (for percentages). */
  duration?: number;
  onProgress?(percent: number): void;
  /** Hard limit; the process is killed after this. */
  timeoutMs?: number;
  /** Collect stdout (e.g. raw PCM). */
  onStdout?(chunk: Buffer): void;
}

function parseTime(s: string) {
  const m = /(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(s);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}

/** Runs ffmpeg; resolves with stderr text on success. */
export function runFfmpeg(args: string[], o: RunOptions): Promise<string> {
  return new Promise((resolve, reject) => {
    if (o.signal.aborted) return reject(new DropError("Cancelled.", "cancelled"));
    const withProgress = !o.onStdout && !!o.onProgress;
    const full = ["-hide_banner", "-nostdin", "-y", ...(withProgress ? ["-progress", "pipe:1", "-nostats"] : []), ...args];
    const child = spawn(ffmpegPath(), full, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    let progressBuf = "";
    const kill = () => {
      try {
        child.kill("SIGKILL");
      } catch {
        /* already gone */
      }
    };
    const onAbort = () => kill();
    o.signal.addEventListener("abort", onAbort, { once: true });
    const timer = o.timeoutMs ? setTimeout(kill, o.timeoutMs) : undefined;
    child.stdout.on("data", (chunk: Buffer) => {
      if (o.onStdout) return o.onStdout(chunk);
      if (!withProgress) return;
      progressBuf += chunk.toString("latin1");
      let nl: number;
      while ((nl = progressBuf.indexOf("\n")) >= 0) {
        const line = progressBuf.slice(0, nl).trim();
        progressBuf = progressBuf.slice(nl + 1);
        const m = /^out_time_(?:us|ms)=(\d+)/.exec(line);
        if (m && o.duration && o.duration > 0) {
          const sec = Number(m[1]) / 1_000_000;
          o.onProgress!(Math.max(0, Math.min(99, (sec / o.duration) * 100)));
        }
      }
    });
    child.stderr.on("data", (c: Buffer) => {
      stderr += c.toString("utf8");
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      o.signal.removeEventListener("abort", onAbort);
      reject(new DropError(`Couldn't start FFmpeg: ${err.message}`, "tool"));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      o.signal.removeEventListener("abort", onAbort);
      if (o.signal.aborted) return reject(new DropError("Cancelled.", "cancelled"));
      if (code === 0) return resolve(stderr);
      const last = stderr.trim().split(/\r?\n/).filter((l) => !/^\s*(Stream|Metadata|Duration|Input|Output|configuration|built with|lib)/.test(l)).slice(-2).join(" ");
      reject(new DropError(friendly(last) || `FFmpeg failed (exit code ${code}).`, "tool"));
    });
  });
}

function friendly(msg: string) {
  if (/Invalid data found when processing input/i.test(msg)) return "The file is damaged or isn't a valid media file.";
  if (/does not contain any stream|Output file .* does not contain any stream|matches no streams/i.test(msg)) return "This file has no audio/video stream for that operation.";
  if (/No space left/i.test(msg)) return "The disk is full.";
  if (/Permission denied/i.test(msg)) return "Windows denied access to the file or output folder.";
  return msg.slice(0, 300);
}

/** Reads duration and stream info from `ffmpeg -i` (no ffprobe needed). */
export async function probeMedia(path: string, signal: AbortSignal): Promise<MediaProbe> {
  const text = await new Promise<string>((resolve, reject) => {
    const child = spawn(ffmpegPath(), ["-hide_banner", "-nostdin", "-i", path], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    const onAbort = () => child.kill("SIGKILL");
    signal.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => child.kill("SIGKILL"), 20_000);
    child.stderr.on("data", (c: Buffer) => (err += c.toString("utf8")));
    child.on("error", (e) => reject(new DropError(`Couldn't start FFmpeg: ${e.message}`, "tool")));
    // `ffmpeg -i` without an output always exits 1; the info is in stderr.
    child.on("close", () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      resolve(err);
    });
  });
  if (/Invalid data found when processing input|moov atom not found|EBML header parsing failed/i.test(text)) throw new DropError("The file is damaged or isn't a valid media file.", "invalid");
  const out: MediaProbe = { duration: 0 };
  const dur = /Duration:\s*(\d+:\d+:\d+(?:\.\d+)?)/.exec(text);
  if (dur) out.duration = parseTime(dur[1]);
  const br = /bitrate:\s*(\d+)\s*kb\/s/.exec(text);
  if (br) out.bitrate = Number(br[1]);
  const v = /Stream #\S+?(?:\[\w+\])?(?:\(\w+\))?: Video: (\w+)[^\n]*?, (\d{2,5})x(\d{2,5})[^\n]*?(?:, ([\d.]+) fps)?/.exec(text);
  // Cover art in MP3/M4A shows up as a "Video: mjpeg/png (attached pic)" stream; that isn't a video.
  if (v && !/attached pic/.test(v[0])) out.video = { codec: v[1], width: Number(v[2]), height: Number(v[3]), fps: v[4] ? Number(v[4]) : undefined };
  const a = /Stream #[^\n]*?Audio: (\w+)[^\n]*?(?:, (\d+) Hz)?(?:, ([\w.() ]+?))?(?:,|\n)/.exec(text);
  if (a) out.audio = { codec: a[1], sampleRate: a[2] ? Number(a[2]) : undefined, channels: a[3] };
  return out;
}

/** "1:23", "01:02:03", "75", "75.5" -> seconds. */
export function parseTimestamp(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const parts = t.split(":").map(Number);
  if (parts.some((p) => !Number.isFinite(p)) || parts.length > 3) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}
