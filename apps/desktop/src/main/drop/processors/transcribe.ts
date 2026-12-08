import { EventStreamCodec } from "@smithy/eventstream-codec";
import { fromUtf8, toUtf8 } from "@smithy/util-utf8";
import { DROP_LIMITS } from "../../../shared/drop";
import { DropError, throwIfAborted, type JobCtx } from "../job-types";
import { runFfmpeg } from "../tools/ffmpeg";

/**
 * File transcription over Amazon Transcribe streaming (WebSocket, presigned by the NotchAI server, so no AWS keys
 * on this PC). The file is decoded by FFmpeg to 16 kHz mono PCM and streamed in 100 ms frames, paced at a bounded
 * multiple of real time. Long files are split into segments that run as parallel sessions (each with a fresh
 * presigned URL, which is only valid for 60 s), and timestamps are offset back into file time.
 */

export interface Segment {
  start: number;
  end: number;
  speaker?: string;
  text: string;
}

export const TRANSCRIBE_LANGUAGES = [
  "en-US", "en-GB", "en-IN", "en-AU", "hi-IN", "es-US", "es-ES", "fr-FR", "fr-CA", "de-DE", "it-IT", "pt-BR", "ja-JP", "ko-KR", "zh-CN",
] as const;

export function resolveLanguage(option: unknown, fallback: string): string {
  const v = typeof option === "string" && option ? option : fallback;
  if ((TRANSCRIBE_LANGUAGES as readonly string[]).includes(v)) return v;
  if ((TRANSCRIBE_LANGUAGES as readonly string[]).includes(fallback)) return fallback;
  return "en-US";
}

const SAMPLE_RATE = 16000;
const BYTES_PER_SEC = SAMPLE_RATE * 2;
const FRAME_BYTES = 3200; // 100 ms

/** Minimal WebSocket surface, so tests can inject a fake socket. */
export interface SocketLike {
  binaryType: string;
  readyState: number;
  send(data: Uint8Array): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
}

export const transcribeDefaults = {
  connect: (url: string): SocketLike => new WebSocket(url) as unknown as SocketLike,
  /**
   * Audio is sent at this multiple of real time. Measured against the live service (190 s file): at 2×, 4× and 8×
   * every word came back and each run took ~100 s, because one session only processes ~1.9× real time.
   * Sending faster buys nothing, so speed comes from parallel sessions instead.
   */
  pace: 2,
  /** Files longer than this are split into parallel sessions (3 at once ≈ 5–6× real time overall). */
  segmentSeconds: 5 * 60,
  concurrency: 3,
  /**
   * After end-of-stream the service keeps working through buffered audio (it processes at only ~1.5–2× real
   * time however fast audio is sent), then closes the socket. Give up only after this long with no messages.
   */
  idleMs: 30_000,
};

const codec = new EventStreamCodec(toUtf8, fromUtf8);

function audioEvent(pcm: Uint8Array) {
  return codec.encode({
    headers: {
      ":message-type": { type: "string", value: "event" },
      ":event-type": { type: "string", value: "AudioEvent" },
      ":content-type": { type: "string", value: "application/octet-stream" },
    },
    body: pcm,
  });
}

// ---------- result parsing ----------

export interface TranscribeItem {
  StartTime?: number;
  EndTime?: number;
  Type?: "pronunciation" | "punctuation" | string;
  Content?: string;
  Speaker?: string;
}

export interface TranscribeResult {
  IsPartial?: boolean;
  StartTime?: number;
  EndTime?: number;
  Alternatives?: { Transcript?: string; Items?: TranscribeItem[] }[];
}

const speakerName = (s?: string) => {
  if (s === undefined || s === null || s === "") return undefined;
  const n = /(\d+)$/.exec(String(s));
  return n ? `Speaker ${Number(n[1]) + 1}` : String(s);
};

const SENTENCE_END = /[.!?。！？]$/;
const MAX_SEG = 7;
const HARD_SEG = 12;
const GAP = 1.5;

/** Final results -> readable, subtitle-sized segments in file time. */
export function segmentsFromResults(results: TranscribeResult[], offset = 0, speakers = true): Segment[] {
  const out: Segment[] = [];
  let cur: Segment | null = null;
  let lastWordEnd = 0;
  const flush = () => {
    if (cur && cur.text.trim()) out.push({ ...cur, text: cur.text.trim() });
    cur = null;
  };
  for (const r of results) {
    if (r.IsPartial) continue;
    const alt = r.Alternatives?.[0];
    const items = alt?.Items ?? [];
    if (!items.length) {
      const text = (alt?.Transcript ?? "").trim();
      if (text) {
        flush();
        out.push({ start: offset + (r.StartTime ?? 0), end: offset + (r.EndTime ?? r.StartTime ?? 0), text });
      }
      continue;
    }
    for (const it of items) {
      const content = it.Content ?? "";
      if (!content) continue;
      if (it.Type === "punctuation") {
        if (cur) {
          (cur as Segment).text += content;
          if (SENTENCE_END.test(content) && (cur as Segment).end - (cur as Segment).start >= MAX_SEG * 0.6) flush();
        }
        continue;
      }
      const start = offset + (it.StartTime ?? 0);
      const end = offset + (it.EndTime ?? it.StartTime ?? 0);
      const spk = speakers ? speakerName(it.Speaker) : undefined;
      const c = cur as Segment | null;
      const newSeg =
        !c ||
        (speakers && spk !== c.speaker) ||
        start - lastWordEnd > GAP ||
        end - c.start > HARD_SEG ||
        (end - c.start > MAX_SEG && SENTENCE_END.test(c.text.trim())) ||
        (end - c.start > MAX_SEG && /[,;:]$/.test(c.text.trim()));
      if (newSeg) {
        flush();
        cur = { start, end, text: content, ...(spk ? { speaker: spk } : {}) };
      } else {
        c!.text += ` ${content}`;
        c!.end = end;
      }
      lastWordEnd = end;
    }
    // A Transcribe result ends at a natural pause: close the segment there if it's already a sentence.
    const c = cur as Segment | null;
    if (c && SENTENCE_END.test(c.text.trim())) flush();
  }
  flush();
  return out;
}

// ---------- formatting ----------

const pad = (n: number, w = 2) => String(Math.floor(n)).padStart(w, "0");

export function formatTs(sec: number) {
  const s = Math.max(0, sec);
  return `${pad(s / 3600)}:${pad((s % 3600) / 60)}:${pad(s % 60)}`;
}

function subTime(sec: number, sep: "," | ".") {
  const ms = Math.round(Math.max(0, sec) * 1000);
  return `${pad(ms / 3_600_000)}:${pad((ms % 3_600_000) / 60_000)}:${pad((ms % 60_000) / 1000)}${sep}${pad(ms % 1000, 3)}`;
}

const subtitleText = (s: Segment) => (s.speaker ? `${s.speaker}: ${s.text}` : s.text);

export function toSrt(segs: Segment[]): string {
  return (
    segs
      .map((s, i) => `${i + 1}\n${subTime(s.start, ",")} --> ${subTime(Math.max(s.end, s.start + 0.5), ",")}\n${subtitleText(s)}\n`)
      .join("\n")
  );
}

export function toVtt(segs: Segment[]): string {
  return `WEBVTT\n\n${segs.map((s) => `${subTime(s.start, ".")} --> ${subTime(Math.max(s.end, s.start + 0.5), ".")}\n${subtitleText(s)}\n`).join("\n")}`;
}

/** Joins consecutive segments of the same speaker into paragraphs: `[00:01:23] Speaker 1: …`. */
export function toTranscriptText(segs: Segment[], o: { timestamps: boolean; speakers: boolean }): string {
  const lines: string[] = [];
  let cur: { start: number; speaker?: string; text: string } | null = null;
  const push = () => {
    if (!cur) return;
    const who = o.speakers && cur.speaker ? `${cur.speaker}: ` : "";
    lines.push(`${o.timestamps ? `[${formatTs(cur.start)}] ` : ""}${who}${cur.text}`);
    cur = null;
  };
  for (const s of segs) {
    const c = cur as { start: number; speaker?: string; text: string } | null;
    // New paragraph on speaker change, or every ~45 s so timestamps stay useful.
    if (!c || (o.speakers && s.speaker !== c.speaker) || s.start - c.start > 45) {
      push();
      cur = { start: s.start, speaker: s.speaker, text: s.text };
    } else c.text += ` ${s.text}`;
  }
  push();
  return lines.join("\n\n");
}

// ---------- streaming ----------

const FRIENDLY: Record<string, string> = {
  BadRequestException: "The speech service couldn't read this audio",
  LimitExceededException: "The speech service is busy (too many sessions)",
  ServiceUnavailableException: "The speech service is temporarily unavailable",
  InternalFailureException: "The speech service had an internal error",
  ConflictException: "The speech session conflicted with another one",
};

class StreamError extends Error {
  constructor(message: string, public retryable: boolean) {
    super(message);
  }
}

interface SegmentJob {
  index: number;
  offset: number;
  length: number;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

/** One streaming session for [offset, offset+length) of the file. */
async function streamSegment(
  ctx: JobCtx,
  path: string,
  seg: SegmentJob,
  o: { language: string; speakers: boolean; pace: number },
  onAck: (seconds: number) => void,
): Promise<TranscribeResult[]> {
  const signal = ctx.signal;
  throwIfAborted(signal);
  // Decode first (fast), so the presigned URL (60 s TTL) is fetched right before connecting.
  const local = new AbortController();
  const onAbort = () => local.abort();
  signal.addEventListener("abort", onAbort, { once: true });
  const chunks: Buffer[] = [];
  let decoded = 0;
  let decodeDone = false;
  let decodeError: unknown = null;
  const decode = runFfmpeg(
    ["-ss", String(seg.offset), "-t", String(seg.length), "-i", path, "-vn", "-sn", "-dn", "-ac", "1", "-ar", String(SAMPLE_RATE), "-f", "s16le", "-acodec", "pcm_s16le", "pipe:1"],
    { signal: local.signal, onStdout: (c) => (chunks.push(c), (decoded += c.length)) },
  )
    .then(() => (decodeDone = true))
    .catch((e) => {
      decodeError = e;
      decodeDone = true;
    });

  const session = await ctx.speech.session(o.language, o.speakers);
  throwIfAborted(signal);
  const ws = transcribeDefaults.connect(session.url);
  ws.binaryType = "arraybuffer";
  const results: TranscribeResult[] = [];

  try {
    return await new Promise<TranscribeResult[]>((resolve, reject) => {
      let finished = false;
      let ended = false;
      let drainTimer: ReturnType<typeof setTimeout> | undefined;
      const finish = (err?: unknown) => {
        if (finished) return;
        finished = true;
        clearTimeout(drainTimer);
        signal.removeEventListener("abort", abortSocket);
        ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
        try {
          ws.close();
        } catch {
          /* already closed */
        }
        if (err) reject(err);
        else resolve(results);
      };
      const abortSocket = () => finish(new DropError("Cancelled.", "cancelled"));
      const armDrain = () => {
        clearTimeout(drainTimer);
        drainTimer = setTimeout(() => finish(new StreamError("The speech service stopped responding before finishing.", true)), transcribeDefaults.idleMs);
      };
      signal.addEventListener("abort", abortSocket, { once: true });
      const openTimer = setTimeout(() => finish(new StreamError("Couldn't connect to the speech service.", true)), 15_000);

      ws.onmessage = (e) => {
        let msg;
        try {
          msg = codec.decode(new Uint8Array(e.data as ArrayBuffer));
        } catch {
          return;
        }
        const type = msg.headers[":message-type"]?.value;
        let body: any = {};
        try {
          body = JSON.parse(toUtf8(msg.body) || "{}");
        } catch {
          /* ignore */
        }
        if (ended) armDrain();
        if (type === "exception") {
          const kind = String(msg.headers[":exception-type"]?.value ?? "");
          const text = `${FRIENDLY[kind] ?? "Speech service error"}: ${body.Message ?? kind}`;
          finish(new StreamError(text, kind !== "BadRequestException" || /too (fast|much|big)|rate/i.test(String(body.Message))));
          return;
        }
        for (const r of (body.Transcript?.Results ?? []) as TranscribeResult[]) {
          if (r.IsPartial) continue;
          results.push(r);
          if (typeof r.EndTime === "number") onAck(r.EndTime);
        }
      };
      ws.onerror = () => finish(new StreamError("Lost connection to the speech service.", true));
      ws.onclose = () => {
        if (ended) finish();
        else finish(new StreamError("The speech session ended unexpectedly.", true));
      };
      ws.onopen = async () => {
        clearTimeout(openTimer);
        const started = Date.now();
        let sent = 0;
        let pending = Buffer.alloc(0);
        try {
          while (!finished) {
            if (chunks.length) {
              pending = pending.length ? Buffer.concat([pending, ...chunks.splice(0)]) : Buffer.concat(chunks.splice(0));
            }
            while (pending.length >= FRAME_BYTES && !finished) {
              const frame = pending.subarray(0, FRAME_BYTES);
              pending = pending.subarray(FRAME_BYTES);
              ws.send(audioEvent(frame));
              sent += FRAME_BYTES;
              // Pace: never further ahead of real time than `pace` allows.
              const ahead = (sent / BYTES_PER_SEC / o.pace) * 1000 - (Date.now() - started);
              if (ahead > 5) await sleep(ahead, signal);
            }
            if (decodeDone && !chunks.length) break;
            await sleep(20, signal);
          }
          if (finished) return;
          if (decodeError) throw decodeError;
          if (pending.length) ws.send(audioEvent(pending));
          if (sent + pending.length === 0 && decoded === 0) {
            ended = true;
            finish();
            return;
          }
          ended = true;
          ws.send(audioEvent(new Uint8Array(0))); // end of stream
          armDrain();
        } catch (err) {
          finish(err);
        }
      };
    });
  } finally {
    signal.removeEventListener("abort", onAbort);
    local.abort();
    await decode;
  }
}

/**
 * Transcribes a whole file. `duration` comes from probeMedia; it drives segmenting and percent progress.
 */
export async function transcribeFile(ctx: JobCtx, path: string, o: { language: string; speakers: boolean; duration: number }): Promise<Segment[]> {
  const duration = Math.max(0, o.duration || 0);
  if (duration > DROP_LIMITS.maxTranscribeSeconds) {
    throw new DropError(`This recording is ${Math.round(duration / 60)} minutes long. NotchDrop transcribes up to ${DROP_LIMITS.maxTranscribeSeconds / 3600} hours.`, "limit");
  }
  const segLen = transcribeDefaults.segmentSeconds;
  const jobs: SegmentJob[] = [];
  if (!duration || duration <= segLen * 1.1) jobs.push({ index: 0, offset: 0, length: duration ? duration + 1 : DROP_LIMITS.maxTranscribeSeconds });
  else for (let off = 0, i = 0; off < duration; off += segLen, i++) jobs.push({ index: i, offset: off, length: Math.min(segLen, duration - off) });

  const acked = new Array(jobs.length).fill(0);
  const report = () => {
    const total = duration || 1;
    const done = acked.reduce((a, b) => a + b, 0);
    ctx.progress(jobs.length > 1 ? `Transcribing (${jobs.length} parts in parallel)…` : "Transcribing…", duration ? Math.min(99, (done / total) * 100) : undefined);
  };
  report();

  const perSegment: Segment[][] = new Array(jobs.length);
  let next = 0;
  const run = async () => {
    while (next < jobs.length) {
      throwIfAborted(ctx.signal);
      const job = jobs[next++];
      let pace = transcribeDefaults.pace;
      let lastErr: unknown;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          acked[job.index] = 0;
          const results = await streamSegment(ctx, path, job, { language: o.language, speakers: o.speakers, pace }, (sec) => {
            acked[job.index] = Math.min(job.length, Math.max(acked[job.index], sec));
            report();
          });
          perSegment[job.index] = segmentsFromResults(results, job.offset, o.speakers).filter((s) => s.start < job.offset + job.length + 1);
          acked[job.index] = job.length;
          report();
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (err instanceof DropError) throw err;
          if (!(err instanceof StreamError) || !err.retryable) break;
          pace = Math.max(1, pace / 2); // back off: slower sending, then retry this part
          await sleep(1500 * (attempt + 1), ctx.signal);
        }
      }
      if (lastErr) {
        if (lastErr instanceof StreamError) throw new DropError(lastErr.message, "cloud");
        throw lastErr;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(transcribeDefaults.concurrency, jobs.length) }, run));
  return perSegment.flat();
}
