import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp, { type OverlayOptions } from "sharp";
import type { ActionId, AiUsage } from "../../../shared/drop";
import { addUsage, DropError, throwIfAborted, type Block, type DocPage, type Handler, type HandlerResult, type JobCtx, type RegFile } from "../job-types";
import { runLongTask, translatePieces, WHOLE_DOC_CHARS } from "../ai-ops";
import { stemOf } from "../paths";
import { parseTimestamp, probeMedia, runFfmpeg, type MediaProbe } from "../tools/ffmpeg";
import { formatTs, resolveLanguage, toSrt, toTranscriptText, toVtt, transcribeFile, type Segment } from "./transcribe";

/**
 * Audio & video operations: FFmpeg conversions (real progress, cancellable, outputs validated by probing them),
 * frame extraction, and speech-to-text based transcripts, subtitles and AI summaries.
 */

// ---------- helpers ----------

const file0 = (ctx: JobCtx) => {
  const f = ctx.files[0];
  if (!f) throw new DropError("No file to process.");
  return f;
};

async function probe(ctx: JobCtx, f: RegFile): Promise<MediaProbe> {
  const p = await probeMedia(f.path, ctx.signal);
  if (!p.audio && !p.video) throw new DropError(`"${f.info.name}" has no audio or video that FFmpeg can read.`, "invalid");
  return p;
}

async function removeQuietly(p: string) {
  await rm(p, { force: true, recursive: true }).catch(() => {});
}

/** Throws unless `out` is a real, non-empty media file with the expected stream. */
async function validateOutput(out: string, expect: "audio" | "video", signal: AbortSignal, needDuration = true) {
  const st = await stat(out).catch(() => null);
  if (!st || st.size === 0) throw new DropError("FFmpeg didn't produce an output file.", "tool");
  const p = await probeMedia(out, signal).catch(() => null);
  if (!p) throw new DropError("The output file couldn't be read back, so it was discarded.", "tool");
  if (expect === "audio" && !p.audio) throw new DropError("The output has no audio stream.", "tool");
  if (expect === "video" && !p.video) throw new DropError("The output has no video stream.", "tool");
  if (needDuration && !(p.duration > 0)) throw new DropError("The output file is empty (zero length).", "tool");
}

/** Runs one FFmpeg conversion into the output folder; partial output is removed on failure or cancel. */
async function convert(
  ctx: JobCtx,
  input: string,
  outName: string,
  args: string[],
  o: { duration: number; stage: string; expect: "audio" | "video"; needDuration?: boolean; base?: number; span?: number },
): Promise<string> {
  const out = await ctx.outPath(outName);
  const base = o.base ?? 0;
  const span = o.span ?? 100;
  ctx.progress(o.stage, o.duration ? base : undefined);
  try {
    await runFfmpeg(["-i", input, ...args, out], {
      signal: ctx.signal,
      duration: o.duration,
      onProgress: (p) => ctx.progress(o.stage, base + (p / 100) * span),
      timeoutMs: Math.max(10 * 60_000, o.duration * 1000 * 6),
    });
    await validateOutput(out, o.expect, ctx.signal, o.needDuration ?? true);
    return out;
  } catch (err) {
    await removeQuietly(out);
    throw err;
  }
}

const AUDIO_CODECS: Record<string, { ext: string; args: (kbps: string) => string[] }> = {
  mp3: { ext: "mp3", args: (b) => ["-c:a", "libmp3lame", "-b:a", `${b}k`] },
  wav: { ext: "wav", args: () => ["-c:a", "pcm_s16le"] },
  flac: { ext: "flac", args: () => ["-c:a", "flac"] },
  m4a: { ext: "m4a", args: (b) => ["-c:a", "aac", "-b:a", `${b}k`, "-movflags", "+faststart"] },
  ogg: { ext: "ogg", args: (b) => ["-c:a", "libvorbis", "-b:a", `${b}k`] },
};

const opt = (ctx: JobCtx, key: string, def = "") => (ctx.options[key] === undefined ? def : String(ctx.options[key]));

// ---------- transcripts ----------

async function transcriptFor(ctx: JobCtx, f: RegFile, speakers: boolean) {
  const p = await probe(ctx, f);
  if (!p.audio) throw new DropError(`"${f.info.name}" has no audio track, so there's nothing to transcribe.`, "invalid");
  const language = resolveLanguage(ctx.options.language, ctx.settings.language);
  const segs = await transcribeFile(ctx, f.path, { language, speakers, duration: p.duration });
  return { segs, probe: p, language };
}

function requireSpeech(segs: Segment[], name: string) {
  if (!segs.length) throw new DropError(`No speech was detected in "${name}". Check the spoken language option.`, "invalid");
}

const hasSpeakers = (segs: Segment[]) => new Set(segs.map((s) => s.speaker).filter(Boolean)).size > 0;

async function writeText(ctx: JobCtx, name: string, text: string) {
  const out = await ctx.outPath(name);
  await writeFile(out, text.endsWith("\n") ? text : `${text}\n`, "utf8");
  return out;
}

/** DOCX export via the shared document generator; a missing generator is a warning, not a failure. */
async function writeTranscriptDocx(ctx: JobCtx, name: string, title: string, segs: Segment[], speakers: boolean, warnings: string[]) {
  const blocks: Block[] = [{ type: "heading", level: 1, text: title }];
  for (const para of toTranscriptText(segs, { timestamps: true, speakers }).split(/\n{2,}/)) blocks.push({ type: "paragraph", text: para });
  const out = await ctx.outPath(name);
  try {
    const { writeDocx } = await import("./docgen");
    await writeDocx(blocks, out, title);
    return out;
  } catch (err) {
    await removeQuietly(out);
    warnings.push(`The Word (DOCX) copy couldn't be created: ${(err as Error).message}`);
    return null;
  }
}

/** The transcript as time-labelled pages, for page-aware chunking of long recordings. */
export function transcriptPages(segs: Segment[], windowSec = 600): DocPage[] {
  const pages: DocPage[] = [];
  for (const s of segs) {
    const n = Math.floor(s.start / windowSec) + 1;
    let page = pages[pages.length - 1];
    if (!page || page.n !== n) {
      page = { n, label: `${formatTs((n - 1) * windowSec)}–${formatTs(n * windowSec)}`, text: "" };
      pages.push(page);
    }
    page.text += `${page.text ? "\n" : ""}[${formatTs(s.start)}] ${s.speaker ? `${s.speaker}: ` : ""}${s.text}`;
  }
  return pages;
}

async function transcribeHandler(ctx: JobCtx, kind: "audio" | "video"): Promise<HandlerResult> {
  const f = file0(ctx);
  const speakers = ctx.options.speakers !== false;
  const { segs } = await transcriptFor(ctx, f, speakers);
  requireSpeech(segs, f.info.name);
  const spk = speakers && hasSpeakers(segs);
  const stem = stemOf(f.info.name);
  const text = toTranscriptText(segs, { timestamps: true, speakers: spk });
  const warnings: string[] = [];
  ctx.progress("Saving transcript…");
  const files = [await writeText(ctx, `${stem} transcript.txt`, text), await writeText(ctx, `${stem}.srt`, toSrt(segs))];
  const docx = await writeTranscriptDocx(ctx, `${stem} transcript.docx`, `Transcript: ${f.info.name}`, segs, spk, warnings);
  if (docx) files.push(docx);
  return {
    files,
    text,
    textFormat: "plain",
    textName: `${stem} transcript`,
    stats: { segments: segs.length, duration: formatTs(segs[segs.length - 1].end), ...(spk ? { speakers: new Set(segs.map((s) => s.speaker)).size } : {}), source: kind },
    warnings,
  };
}

async function summaryHandler(ctx: JobCtx, task: "media-summary" | "keypoints"): Promise<HandlerResult> {
  const f = file0(ctx);
  const { segs } = await transcriptFor(ctx, f, true);
  requireSpeech(segs, f.info.name);
  throwIfAborted(ctx.signal);
  const stem = stemOf(f.info.name);
  const instruction =
    task === "media-summary"
      ? "This is a timestamped transcript of a recording. Write: a short summary, a detailed summary, the important discussion points, action items (with owners if named), and the important timestamps (as [HH:MM:SS] with what happens there)."
      : "This is a timestamped transcript of a recording. List the key points in order, each with its [HH:MM:SS] timestamp.";
  const r = await runLongTask(ctx.ai, task, transcriptPages(segs), { signal: ctx.signal, progress: ctx.progress, instruction });
  const transcriptFile = await writeText(ctx, `${stem} transcript.txt`, toTranscriptText(segs, { timestamps: true, speakers: hasSpeakers(segs) }));
  return {
    files: [transcriptFile],
    text: r.text,
    textFormat: "markdown",
    textName: `${stem} ${task === "keypoints" ? "key points" : "summary"}`,
    usage: r.usage,
    stats: { duration: formatTs(segs[segs.length - 1].end), ...(r.chunks > 1 ? { parts: r.chunks } : {}) },
  };
}

async function translateHandler(ctx: JobCtx): Promise<HandlerResult> {
  const f = file0(ctx);
  const target = opt(ctx, "target", ctx.settings.drop?.translateTo || "English");
  const { segs } = await transcriptFor(ctx, f, true);
  requireSpeech(segs, f.info.name);
  ctx.progress(`Translating to ${target}…`, 0);
  const { out, usage } = await translatePieces(ctx.ai, segs.map((s) => s.text), target, { signal: ctx.signal, progress: ctx.progress });
  const translated: Segment[] = segs.map((s, i) => ({ ...s, text: out[i] || s.text }));
  const stem = stemOf(f.info.name);
  const spk = hasSpeakers(translated);
  const text = toTranscriptText(translated, { timestamps: true, speakers: spk });
  const files = [await writeText(ctx, `${stem} (${target}).txt`, text), await writeText(ctx, `${stem} (${target}).srt`, toSrt(translated))];
  return { files, text, textFormat: "plain", textName: `${stem} (${target})`, usage, stats: { segments: translated.length, language: target } };
}

// ---------- frames ----------

async function grabFrame(ctx: JobCtx, input: string, at: number, out: string, args: string[] = []) {
  await runFfmpeg(["-ss", at.toFixed(3), "-i", input, "-frames:v", "1", ...args, out], { signal: ctx.signal, timeoutMs: 60_000 });
  const st = await stat(out).catch(() => null);
  if (!st || st.size === 0) throw new DropError(`Couldn't read a frame at ${formatTs(at)}.`, "tool");
}

/** 3×3 contact sheet of evenly spaced frames with timestamps, as a JPEG data URL (for one vision request). */
export async function contactSheet(ctx: JobCtx, input: string, p: MediaProbe): Promise<string> {
  const cellW = 480;
  const vw = p.video?.width || 16;
  const vh = p.video?.height || 9;
  const cellH = Math.max(2, Math.round((cellW * vh) / vw / 2) * 2);
  const dur = p.duration || 1;
  const tiles: OverlayOptions[] = [];
  for (let i = 0; i < 9; i++) {
    throwIfAborted(ctx.signal);
    const at = Math.min(Math.max(0, dur - 0.1), ((i + 0.5) / 9) * dur);
    const tmp = join(ctx.work, `sheet_${i}.jpg`);
    try {
      await grabFrame(ctx, input, at, tmp, ["-vf", `scale=${cellW}:${cellH}`, "-q:v", "3"]);
    } catch {
      continue; // a frame that can't be decoded just leaves a gap
    }
    const label = Buffer.from(
      `<svg width="${cellW}" height="${cellH}"><rect x="6" y="${cellH - 30}" width="92" height="24" rx="5" fill="black" fill-opacity="0.65"/><text x="12" y="${cellH - 12}" font-family="Segoe UI, Arial" font-size="16" fill="white">${formatTs(at)}</text></svg>`,
    );
    const tile = await sharp(tmp).resize(cellW, cellH, { fit: "cover" }).composite([{ input: label }]).jpeg().toBuffer();
    tiles.push({ input: tile, left: (i % 3) * cellW, top: Math.floor(i / 3) * cellH });
    ctx.progress("Looking at the video…", ((i + 1) / 9) * 100);
  }
  if (!tiles.length) throw new DropError("Couldn't read any frames from the video.", "tool");
  const canvas = sharp({ create: { width: cellW * 3, height: cellH * 3, channels: 3, background: "#000" } }).composite(tiles);
  let quality = 70;
  let buf = await canvas.clone().jpeg({ quality }).toBuffer();
  while (buf.length > 1_100_000 && quality > 30) {
    quality -= 15;
    buf = await canvas.clone().jpeg({ quality }).toBuffer();
  }
  return `data:image/jpeg;base64,${buf.toString("base64")}`;
}

async function framesHandler(ctx: JobCtx): Promise<HandlerResult> {
  const f = file0(ctx);
  const p = await probe(ctx, f);
  if (!p.video) throw new DropError(`"${f.info.name}" has no video track.`, "invalid");
  const mode = opt(ctx, "mode", "thumbnail");
  const ext = opt(ctx, "format", "jpg") === "png" ? "png" : "jpg";
  const quality = ext === "jpg" ? ["-q:v", "2"] : [];
  const stem = stemOf(f.info.name);
  const dur = p.duration;

  if (mode === "thumbnail") {
    const out = await ctx.outPath(`${stem} thumbnail.${ext}`);
    ctx.progress("Picking a representative frame…");
    try {
      // The thumbnail filter picks the most representative frame from the ~100 frames after the 10% mark.
      await grabFrame(ctx, f.path, dur > 1 ? dur * 0.1 : 0, out, ["-vf", "thumbnail=100", ...quality]);
    } catch {
      await grabFrame(ctx, f.path, dur > 1 ? dur * 0.1 : 0, out, quality);
    }
    return { files: [out], stats: { frames: 1 } };
  }

  let times: number[];
  if (mode === "interval") {
    const every = Math.max(1, Number(ctx.options.interval) || 10);
    if (!dur) throw new DropError("The video's length is unknown, so frames can't be taken at intervals.", "invalid");
    const count = Math.floor(dur / every) + 1;
    if (count > 500) throw new DropError(`That would be ${count} frames. Choose a longer interval (at most 500 frames).`, "limit");
    times = Array.from({ length: count }, (_, i) => i * every).filter((t) => t < dur);
  } else {
    const raw = opt(ctx, "times", "").split(/[,;\s]+/).filter(Boolean);
    if (!raw.length) throw new DropError("Enter at least one time, e.g. 0:05, 1:30.", "invalid");
    times = [];
    for (const r of raw) {
      const t = parseTimestamp(r);
      if (t === null) throw new DropError(`"${r}" isn't a valid time. Use seconds or m:ss.`, "invalid");
      if (dur && t > dur) throw new DropError(`${r} is past the end of the video (${formatTs(dur)}).`, "invalid");
      times.push(t);
    }
    if (times.length > 500) throw new DropError("At most 500 frames at a time.", "limit");
  }

  const single = times.length === 1;
  const dir = single ? ctx.outDir : await ctx.outPath(`${stem} frames`);
  if (!single) await mkdir(dir, { recursive: true });
  const files: string[] = [];
  try {
    for (let i = 0; i < times.length; i++) {
      throwIfAborted(ctx.signal);
      const t = Math.min(times[i], Math.max(0, dur - 0.05));
      const out = await ctx.outPath(`${stem} ${formatTs(times[i]).replace(/:/g, "-")}.${ext}`, dir);
      await grabFrame(ctx, f.path, t, out, quality);
      files.push(out);
      ctx.progress(`Saved frame ${i + 1} of ${times.length}`, ((i + 1) / times.length) * 100);
    }
  } catch (err) {
    if (!single) await removeQuietly(dir);
    else for (const x of files) await removeQuietly(x);
    throw err;
  }
  return { files, stats: { frames: files.length } };
}

// ---------- video conversion ----------

function scaleFilter(p: MediaProbe, target: number): string | null {
  const h = p.video?.height ?? 0;
  if (!target || !h || target >= h) return null; // never upscale
  return `scale=-2:${target}`;
}

async function videoConvert(ctx: JobCtx): Promise<HandlerResult> {
  const f = file0(ctx);
  const p = await probe(ctx, f);
  if (!p.video) throw new DropError(`"${f.info.name}" has no video track.`, "invalid");
  const format = opt(ctx, "format", "mp4");
  const quality = opt(ctx, "quality", "balanced");
  const res = Number(opt(ctx, "resolution", "0")) || 0;
  const stem = stemOf(f.info.name);
  const stage = `Converting to ${format.toUpperCase()}…`;
  const scale = scaleFilter(p, res);

  if (format === "gif") {
    const fit = scale ? `scale=-2:${res}` : "scale='min(640,iw)':-2";
    const args = ["-an", "-filter_complex", `[0:v]fps=12,${fit}:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`, "-loop", "0"];
    const out = await convert(ctx, f.path, `${stem}.gif`, args, { duration: p.duration, stage, expect: "video", needDuration: false });
    return { files: [out] };
  }

  const audio = p.audio ? [] : ["-an"];
  const vf = scale ? ["-vf", scale] : [];
  let args: string[];
  if (format === "webm") {
    const crf = { high: "28", balanced: "33", small: "38" }[quality] ?? "33";
    args = ["-map", "0:v:0", "-map", "0:a:0?", ...vf, "-c:v", "libvpx-vp9", "-crf", crf, "-b:v", "0", "-row-mt", "1", "-deadline", "good", "-cpu-used", "4", ...(p.audio ? ["-c:a", "libopus", "-b:a", "128k"] : audio)];
  } else {
    const crf = { high: "18", balanced: "23", small: "28" }[quality] ?? "23";
    const preset = quality === "high" ? "medium" : "faster";
    args = [
      "-map", "0:v:0", "-map", "0:a:0?", ...vf,
      "-c:v", "libx264", "-preset", preset, "-crf", crf, "-pix_fmt", "yuv420p",
      ...(p.audio ? ["-c:a", "aac", "-b:a", quality === "small" ? "96k" : "160k"] : audio),
      ...(format === "mp4" || format === "mov" ? ["-movflags", "+faststart"] : []),
    ];
  }
  const ext = ["mp4", "webm", "mov", "mkv"].includes(format) ? format : "mp4";
  const out = await convert(ctx, f.path, `${stem}.${ext}`, args, { duration: p.duration, stage, expect: "video" });
  return { files: [out] };
}

// ---------- audio conversion / extraction (multi-file) ----------

async function audioOut(ctx: JobCtx, format: string, bitrate: string, label: string): Promise<HandlerResult> {
  const codec = AUDIO_CODECS[format] ?? AUDIO_CODECS.mp3;
  const files: string[] = [];
  const n = ctx.files.length;
  for (let i = 0; i < n; i++) {
    throwIfAborted(ctx.signal);
    const f = ctx.files[i];
    const p = await probe(ctx, f);
    if (!p.audio) throw new DropError(`"${f.info.name}" has no audio track.`, "invalid");
    const stage = n > 1 ? `${label} ${i + 1} of ${n}…` : `${label}…`;
    const out = await convert(ctx, f.path, `${stemOf(f.info.name)}.${codec.ext}`, ["-map", "0:a:0", "-vn", "-sn", "-map_metadata", "0", ...codec.args(bitrate)], {
      duration: p.duration,
      stage,
      expect: "audio",
      base: (i / n) * 100,
      span: 100 / n,
    });
    files.push(out);
  }
  return { files };
}

// ---------- video summary ----------

async function videoSummary(ctx: JobCtx): Promise<HandlerResult> {
  const f = file0(ctx);
  const p = await probe(ctx, f);
  const visual = ctx.options.visual !== false && !!p.video;
  let segs: Segment[] = [];
  if (p.audio) {
    const language = resolveLanguage(ctx.options.language, ctx.settings.language);
    segs = await transcribeFile(ctx, f.path, { language, speakers: true, duration: p.duration });
  }
  if (!segs.length && !visual) throw new DropError("No speech was detected, and frames are turned off, so there's nothing to summarise.", "invalid");
  const image = visual ? await contactSheet(ctx, f.path, p) : undefined;
  throwIfAborted(ctx.signal);

  let usage: AiUsage | undefined;
  const pages = transcriptPages(segs);
  let spoken = pages.map((pg) => pg.text).join("\n");
  if (spoken.length > WHOLE_DOC_CHARS) {
    const r = await runLongTask(ctx.ai, "media-summary", pages, {
      signal: ctx.signal,
      progress: ctx.progress,
      instruction: "Timestamped transcript of a video. Write a detailed summary with the important timestamps.",
    });
    usage = r.usage;
    spoken = `Summary of everything that is said (the transcript was long):\n${r.text}`;
  }
  ctx.progress("Writing the summary…");
  const parts = [
    `Video: ${f.info.name} (${formatTs(p.duration)})`,
    segs.length ? `Transcript:\n${spoken}` : "There is no speech in this video.",
    image ? "The attached image is a 3×3 grid of frames sampled evenly through the video (left to right, top to bottom), each labelled with its timestamp." : "",
  ].filter(Boolean);
  const r = await ctx.ai.complete(
    {
      task: "video-summary",
      text: parts.join("\n\n"),
      image,
      instruction: "Summarise the video: what it's about, what is said and what is shown, key moments with timestamps, and any action items. Say which points come from the speech and which from the frames.",
    },
    { signal: ctx.signal },
  );
  usage = addUsage(usage, r.usage);
  const stem = stemOf(f.info.name);
  const files: string[] = [];
  if (segs.length) files.push(await writeText(ctx, `${stem} transcript.txt`, toTranscriptText(segs, { timestamps: true, speakers: hasSpeakers(segs) })));
  return { files, text: r.text, textFormat: "markdown", textName: `${stem} summary`, usage, stats: { duration: formatTs(p.duration), speech: segs.length ? "yes" : "none", frames: visual ? 9 : 0 } };
}

// ---------- metadata for the drop card ----------

export async function mediaMeta(path: string, signal: AbortSignal): Promise<{ duration: number; width?: number; height?: number; hasAudio: boolean; hasVideo: boolean; thumb?: string }> {
  const p = await probeMedia(path, signal);
  if (!p.audio && !p.video) throw new DropError("This file has no audio or video that can be read. It may be damaged.", "invalid");
  const out = { duration: p.duration, width: p.video?.width, height: p.video?.height, hasAudio: !!p.audio, hasVideo: !!p.video } as Awaited<ReturnType<typeof mediaMeta>>;
  if (p.video) {
    const chunks: Buffer[] = [];
    try {
      await runFfmpeg(["-ss", (p.duration > 1 ? p.duration * 0.1 : 0).toFixed(2), "-i", path, "-frames:v", "1", "-vf", "scale=240:-2", "-f", "image2pipe", "-c:v", "mjpeg", "-q:v", "5", "pipe:1"], {
        signal,
        timeoutMs: 20_000,
        onStdout: (c) => chunks.push(c),
      });
      const buf = Buffer.concat(chunks);
      if (buf.length) out.thumb = `data:image/jpeg;base64,${buf.toString("base64")}`;
    } catch {
      /* a thumbnail is optional */
    }
  }
  return out;
}

// ---------- registry ----------

export const mediaHandlers: Partial<Record<ActionId, Handler>> = {
  "audio.transcribe": (ctx) => transcribeHandler(ctx, "audio"),
  "video.transcribe": (ctx) => transcribeHandler(ctx, "video"),
  "audio.summarize": (ctx) => summaryHandler(ctx, "media-summary"),
  "audio.keypoints": (ctx) => summaryHandler(ctx, "keypoints"),
  "audio.translate": translateHandler,
  "audio.convert": (ctx) => audioOut(ctx, opt(ctx, "format", "mp3"), opt(ctx, "bitrate", "192"), "Converting"),
  "video.audio": (ctx) => audioOut(ctx, opt(ctx, "format", "mp3") === "wav" ? "wav" : "mp3", "192", "Extracting audio"),
  "video.subtitles": async (ctx) => {
    const f = file0(ctx);
    const { segs } = await transcriptFor(ctx, f, false);
    requireSpeech(segs, f.info.name);
    const stem = stemOf(f.info.name);
    const srt = toSrt(segs);
    const files = [await writeText(ctx, `${stem}.srt`, srt), await writeText(ctx, `${stem}.vtt`, toVtt(segs))];
    return { files, text: srt, textFormat: "plain", textName: stem, stats: { subtitles: segs.length, duration: formatTs(segs[segs.length - 1].end) } };
  },
  "video.summarize": videoSummary,
  "video.frames": framesHandler,
  "video.convert": videoConvert,
};
