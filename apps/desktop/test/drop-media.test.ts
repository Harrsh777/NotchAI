import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, stat, writeFile, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventStreamCodec } from "@smithy/eventstream-codec";
import { fromUtf8, toUtf8 } from "@smithy/util-utf8";
import { parseTimestamp, probeMedia, runFfmpeg } from "../src/main/drop/tools/ffmpeg";
import { uniquePath } from "../src/main/drop/paths";
import { mediaHandlers, mediaMeta, transcriptPages } from "../src/main/drop/processors/media";
import {
  formatTs,
  resolveLanguage,
  segmentsFromResults,
  toSrt,
  toTranscriptText,
  toVtt,
  transcribeDefaults,
  type SocketLike,
  type TranscribeResult,
} from "../src/main/drop/processors/transcribe";
import type { AiClient, JobCtx, RegFile } from "../src/main/drop/job-types";
import { DEFAULT_SETTINGS } from "../src/shared/types";
import type { DropFile } from "../src/shared/drop";

let dir: string;
let out: string;
const ff = (args: string[]) => runFfmpeg(args, { signal: new AbortController().signal });

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "nd-media-test-"));
  out = join(dir, "out");
  // 6 s, 440 Hz tone; 4 s 320x240 video with audio; 3 s video without audio; a 20 s video for cancellation.
  await ff(["-f", "lavfi", "-i", "sine=frequency=440:duration=6", "-c:a", "pcm_s16le", join(dir, "tone.wav")]);
  await ff(["-f", "lavfi", "-i", "testsrc=size=320x240:rate=25:duration=4", "-f", "lavfi", "-i", "sine=frequency=330:duration=4", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", join(dir, "clip.mp4")]);
  await ff(["-f", "lavfi", "-i", "testsrc=size=320x240:rate=25:duration=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", join(dir, "silent.mp4")]);
  await ff(["-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30:duration=20", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", join(dir, "long.mp4")]);
  await writeFile(join(dir, "broken.mp4"), Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypmp42"), Buffer.alloc(4000, 7)]));
});

after(async () => {
  await rm(dir, { recursive: true, force: true });
});

const ai: AiClient = {
  provider: "mock",
  async complete(req) {
    return { text: `MOCK ${req.task}${req.image ? " +image" : ""}: ${req.text.slice(0, 40)}`, usage: { requests: 1, inputTokens: 10, outputTokens: 5 } };
  },
};

function reg(name: string, kind: DropFile["kind"] = "video"): RegFile {
  return { path: join(dir, name), info: { id: name, name, ext: name.split(".").pop()!, size: 1, kind, format: "", mime: "" } };
}

function ctxFor(files: RegFile[], options: Record<string, string | number | boolean>, signal = new AbortController().signal): JobCtx & { stages: [string, number | undefined][] } {
  const stages: [string, number | undefined][] = [];
  return {
    jobId: "t",
    files,
    options,
    signal,
    work: dir,
    outDir: out,
    outPath: (name: string, d?: string) => uniquePath(d ?? out, name),
    progress: (s: string, p?: number) => stages.push([s, p]),
    ai,
    speech: { session: async () => ({ url: "wss://fake", sampleRate: 16000, languageCode: "en-US", expiresAt: Date.now() + 60_000 }) },
    settings: DEFAULT_SETTINGS,
    stages,
  };
}

// ---------- probing ----------

test("probeMedia reads duration and streams", async () => {
  const s = new AbortController().signal;
  const a = await probeMedia(join(dir, "tone.wav"), s);
  assert.ok(Math.abs(a.duration - 6) < 0.1);
  assert.ok(a.audio && !a.video);
  const v = await probeMedia(join(dir, "clip.mp4"), s);
  assert.equal(v.video?.width, 320);
  assert.equal(v.video?.height, 240);
  assert.ok(v.audio);
  const n = await probeMedia(join(dir, "silent.mp4"), s);
  assert.ok(n.video && !n.audio);
});

test("mediaMeta gives a thumbnail for video and rejects corrupt files", async () => {
  const s = new AbortController().signal;
  const m = await mediaMeta(join(dir, "clip.mp4"), s);
  assert.ok(m.hasVideo && m.hasAudio);
  assert.match(m.thumb ?? "", /^data:image\/jpeg;base64,\/9j/);
  const a = await mediaMeta(join(dir, "tone.wav"), s);
  assert.equal(a.thumb, undefined);
  await assert.rejects(mediaMeta(join(dir, "broken.mp4"), s), /damaged|no audio or video/i);
});

test("parseTimestamp", () => {
  assert.equal(parseTimestamp("75"), 75);
  assert.equal(parseTimestamp("1:30"), 90);
  assert.equal(parseTimestamp("01:02:03"), 3723);
  assert.equal(parseTimestamp("abc"), null);
});

// ---------- conversions ----------

for (const format of ["mp3", "wav", "flac", "m4a", "ogg"]) {
  test(`audio.convert → ${format}`, async () => {
    const ctx = ctxFor([reg("tone.wav", "audio")], { format, bitrate: "128" });
    const r = await mediaHandlers["audio.convert"]!(ctx);
    assert.equal(r.files?.length, 1);
    const p = await probeMedia(r.files![0], ctx.signal);
    assert.ok(p.audio, "has audio");
    assert.ok(Math.abs(p.duration - 6) < 0.3, `duration ${p.duration}`);
    assert.ok(r.files![0].endsWith(`.${format}`));
    assert.ok(ctx.stages.some(([, pc]) => typeof pc === "number"), "reported measured progress");
  });
}

test("audio.convert handles several files", async () => {
  const ctx = ctxFor([reg("tone.wav", "audio"), reg("clip.mp4")], { format: "mp3", bitrate: "128" });
  const r = await mediaHandlers["audio.convert"]!(ctx);
  assert.equal(r.files?.length, 2);
});

test("video.audio extracts mp3 and wav, and errors on a video without audio", async () => {
  for (const format of ["mp3", "wav"]) {
    const ctx = ctxFor([reg("clip.mp4")], { format });
    const r = await mediaHandlers["video.audio"]!(ctx);
    const p = await probeMedia(r.files![0], ctx.signal);
    assert.ok(p.audio && !p.video);
  }
  const before = existsSync(out) ? (await readdir(out)).length : 0;
  await assert.rejects(mediaHandlers["video.audio"]!(ctxFor([reg("silent.mp4")], { format: "mp3" })), /no audio track/);
  assert.equal((await readdir(out)).length, before, "no partial output left behind");
});

for (const format of ["mp4", "webm", "mov", "mkv", "gif"]) {
  test(`video.convert → ${format}`, async () => {
    const ctx = ctxFor([reg("clip.mp4")], { format, resolution: "0", quality: "small" });
    const r = await mediaHandlers["video.convert"]!(ctx);
    const p = await probeMedia(r.files![0], ctx.signal);
    assert.ok(p.video, "has video");
    if (format !== "gif") assert.ok(p.audio, "kept audio");
    assert.ok(r.files![0].endsWith(`.${format}`));
  });
}

test("video.convert downscales but never upscales", async () => {
  const down = await mediaHandlers["video.convert"]!(ctxFor([reg("long.mp4")], { format: "mp4", resolution: "480", quality: "small" }));
  const p = await probeMedia(down.files![0], new AbortController().signal);
  assert.equal(p.video?.height, 480);
  assert.equal(p.video?.width, 854);
  const up = await mediaHandlers["video.convert"]!(ctxFor([reg("clip.mp4")], { format: "mp4", resolution: "1080", quality: "small" }));
  const q = await probeMedia(up.files![0], new AbortController().signal);
  assert.equal(q.video?.height, 240);
}, );

test("cancelling a conversion rejects and leaves no output", async () => {
  const ac = new AbortController();
  const ctx = ctxFor([reg("long.mp4")], { format: "webm", resolution: "0", quality: "high" }, ac.signal);
  const before = (await readdir(out)).filter((f) => f.startsWith("long") && f.endsWith(".webm")).length;
  setTimeout(() => ac.abort(), 300);
  await assert.rejects(mediaHandlers["video.convert"]!(ctx), /Cancelled/);
  const after = (await readdir(out)).filter((f) => f.startsWith("long") && f.endsWith(".webm")).length;
  assert.equal(after, before);
});

// ---------- frames ----------

test("video.frames thumbnail / interval / times", async () => {
  const t = await mediaHandlers["video.frames"]!(ctxFor([reg("clip.mp4")], { mode: "thumbnail", format: "jpg" }));
  assert.equal(t.files?.length, 1);
  assert.ok((await stat(t.files![0])).size > 0);

  const i = await mediaHandlers["video.frames"]!(ctxFor([reg("clip.mp4")], { mode: "interval", interval: 1, format: "png" }));
  assert.equal(i.files?.length, 4);
  assert.ok(i.files!.every((f) => f.includes("clip frames") && f.endsWith(".png")));

  const m = await mediaHandlers["video.frames"]!(ctxFor([reg("clip.mp4")], { mode: "times", times: "0:01, 2.5", format: "jpg" }));
  assert.equal(m.files?.length, 2);
  await assert.rejects(mediaHandlers["video.frames"]!(ctxFor([reg("clip.mp4")], { mode: "times", times: "0:30", format: "jpg" })), /past the end/);
  await assert.rejects(mediaHandlers["video.frames"]!(ctxFor([reg("clip.mp4")], { mode: "times", times: "soon", format: "jpg" })), /isn't a valid time/);
});

// ---------- transcripts ----------

const R = (items: [number, number, string, string?][], partial = false): TranscribeResult => ({
  IsPartial: partial,
  StartTime: items[0][0],
  EndTime: items[items.length - 1][1],
  Alternatives: [
    {
      Transcript: items.map((i) => i[2]).join(" "),
      Items: items.map(([s, e, c, spk]) => ({ StartTime: s, EndTime: e, Content: c, Type: /^[.,!?]$/.test(c) ? "punctuation" : "pronunciation", Speaker: spk })),
    },
  ],
});

test("segmentsFromResults: finals only, offsets, speaker changes, punctuation", () => {
  const results = [
    R([[0, 0.5, "ignored"]], true),
    R([[0.1, 0.5, "Hello", "0"], [0.5, 0.5, ","], [0.6, 1.0, "everyone", "0"], [1.0, 1.0, "."]]),
    R([[2.0, 2.4, "Thanks", "1"], [2.4, 2.4, "!"]]),
  ];
  const segs = segmentsFromResults(results, 100, true);
  assert.deepEqual(segs, [
    { start: 100.1, end: 101, speaker: "Speaker 1", text: "Hello, everyone." },
    { start: 102, end: 102.4, speaker: "Speaker 2", text: "Thanks!" },
  ]);
  const noSpk = segmentsFromResults(results, 0, false);
  assert.equal(noSpk[0].speaker, undefined);
});

test("segmentsFromResults splits long speech into subtitle-sized pieces", () => {
  const words: [number, number, string][] = [];
  for (let i = 0; i < 40; i++) words.push([i * 0.5, i * 0.5 + 0.4, `w${i}`]);
  const segs = segmentsFromResults([R(words)], 0, false);
  assert.ok(segs.length >= 2);
  assert.ok(segs.every((s) => s.end - s.start <= 12.5));
});

test("SRT / VTT / transcript formatting", () => {
  const segs = [
    { start: 0, end: 1.5, speaker: "Speaker 1", text: "Hi." },
    { start: 3661.25, end: 3663, text: "Later." },
  ];
  assert.equal(toSrt(segs), "1\n00:00:00,000 --> 00:00:01,500\nSpeaker 1: Hi.\n\n2\n01:01:01,250 --> 01:01:03,000\nLater.\n");
  assert.ok(toVtt(segs).startsWith("WEBVTT\n\n00:00:00.000 --> 00:00:01.500\n"));
  assert.equal(formatTs(3725), "01:02:05");
  assert.equal(toTranscriptText(segs, { timestamps: true, speakers: true }), "[00:00:00] Speaker 1: Hi.\n\n[01:01:01] Later.");
  const pages = transcriptPages(segs, 600);
  assert.equal(pages.length, 2);
  assert.equal(pages[1].label, "01:00:00–01:10:00");
});

test("resolveLanguage falls back to supported codes", () => {
  assert.equal(resolveLanguage("", "en-GB"), "en-GB");
  assert.equal(resolveLanguage("de-DE", "en-US"), "de-DE");
  assert.equal(resolveLanguage("xx-YY", "zz"), "en-US");
});

// ---------- transcription with a fake Transcribe socket ----------

const codec = new EventStreamCodec(toUtf8, fromUtf8);

/** Accepts AudioEvents, answers with one final result per second of audio received, closes on end-of-stream. */
function fakeSocket(opts: { failFirst?: boolean } = {}) {
  let calls = 0;
  return (_url: string): SocketLike => {
    calls++;
    let bytes = 0;
    let emitted = 0;
    const fail = opts.failFirst && calls === 1;
    const s: SocketLike = {
      binaryType: "",
      readyState: 0,
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
      send(data) {
        const msg = codec.decode(data);
        const len = msg.body.length;
        if (fail && bytes > 6400) {
          const ex = codec.encode({ headers: { ":message-type": { type: "string", value: "exception" }, ":exception-type": { type: "string", value: "LimitExceededException" } }, body: fromUtf8(JSON.stringify({ Message: "slow down" })) });
          setTimeout(() => s.onmessage?.({ data: ex.buffer.slice(ex.byteOffset, ex.byteOffset + ex.byteLength) }));
          return;
        }
        bytes += len;
        const secs = Math.floor(bytes / 32000);
        const emit = (sec: number) => {
          const body = JSON.stringify({ Transcript: { Results: [R([[sec, sec + 0.8, `word${sec}`, "0"], [sec + 0.8, sec + 0.8, "."]])] } });
          const ev = codec.encode({ headers: { ":message-type": { type: "string", value: "event" }, ":event-type": { type: "string", value: "TranscriptEvent" } }, body: fromUtf8(body) });
          s.onmessage?.({ data: ev.buffer.slice(ev.byteOffset, ev.byteOffset + ev.byteLength) });
        };
        while (emitted < secs) emit(emitted++);
        if (len === 0) setTimeout(() => s.onclose?.({}), 5);
      },
      close() {},
    };
    setTimeout(() => {
      s.readyState = 1;
      s.onopen?.({});
    }, 5);
    return s;
  };
}

test("audio.transcribe streams the file and writes TXT + SRT (+ DOCX when available)", async () => {
  const saved = { ...transcribeDefaults };
  transcribeDefaults.connect = fakeSocket();
  transcribeDefaults.pace = 1000;
  try {
    const ctx = ctxFor([reg("tone.wav", "audio")], { language: "", speakers: true });
    const r = await mediaHandlers["audio.transcribe"]!(ctx);
    assert.match(r.text!, /^\[00:00:00\] Speaker 1: word0\./);
    assert.match(r.text!, /word5/);
    const names = r.files!.map((f) => f.split(/[\\/]/).pop());
    assert.ok(names.some((n) => n!.endsWith("transcript.txt")));
    assert.ok(names.some((n) => n!.endsWith(".srt")));
    const srt = await readFile(r.files!.find((f) => f.endsWith(".srt"))!, "utf8");
    assert.match(srt, /^1\n00:00:00,000 --> 00:00:00,800\nSpeaker 1: word0\./);
    if (!names.some((n) => n!.endsWith(".docx"))) console.log("  (note: DOCX skipped:", r.warnings?.join("; "), ")");
    assert.ok(ctx.stages.some(([, p]) => typeof p === "number" && p > 0), "reported real progress");
  } finally {
    Object.assign(transcribeDefaults, saved);
  }
});

test("long files are split into parallel sessions with offset timestamps; retryable errors are retried", async () => {
  const saved = { ...transcribeDefaults };
  transcribeDefaults.connect = fakeSocket({ failFirst: true });
  transcribeDefaults.pace = 1000;
  transcribeDefaults.segmentSeconds = 2;
  try {
    const ctx = ctxFor([reg("tone.wav", "audio")], { language: "en-US", speakers: false });
    const r = await mediaHandlers["video.subtitles"]!(ctx);
    // 6 s in 2 s parts: each part yields word0 & word1 offset by its start (0, 2, 4).
    const starts = [...r.text!.matchAll(/(\d\d:\d\d:\d\d),000 -->/g)].map((m) => m[1]);
    assert.deepEqual(starts, ["00:00:00", "00:00:01", "00:00:02", "00:00:03", "00:00:04", "00:00:05"]);
    assert.ok(r.files!.some((f) => f.endsWith(".vtt")));
  } finally {
    Object.assign(transcribeDefaults, saved);
  }
});

test("audio.summarize, keypoints, translate and video.summarize use the AI client", async () => {
  const saved = { ...transcribeDefaults };
  transcribeDefaults.connect = fakeSocket();
  transcribeDefaults.pace = 1000;
  try {
    const s = await mediaHandlers["audio.summarize"]!(ctxFor([reg("tone.wav", "audio")], {}));
    assert.match(s.text!, /^MOCK media-summary/);
    assert.equal(s.usage?.requests, 1);
    const k = await mediaHandlers["audio.keypoints"]!(ctxFor([reg("tone.wav", "audio")], {}));
    assert.match(k.text!, /^MOCK keypoints/);
    const t = await mediaHandlers["audio.translate"]!(ctxFor([reg("tone.wav", "audio")], { target: "French" }));
    assert.ok(t.files!.some((f) => f.endsWith("(French).srt")));
    const v = await mediaHandlers["video.summarize"]!(ctxFor([reg("clip.mp4")], { visual: true }));
    assert.match(v.text!, /^MOCK video-summary \+image/);
    // A silent video is summarised from frames alone.
    const sv = await mediaHandlers["video.summarize"]!(ctxFor([reg("silent.mp4")], { visual: true }));
    assert.match(sv.text!, /\+image/);
    assert.equal(sv.stats?.speech, "none");
  } finally {
    Object.assign(transcribeDefaults, saved);
  }
});

test("transcribing a video without audio fails clearly", async () => {
  await assert.rejects(mediaHandlers["video.transcribe"]!(ctxFor([reg("silent.mp4")], {})), /no audio track/);
});

test("transcription is cancellable", async () => {
  const saved = { ...transcribeDefaults };
  transcribeDefaults.connect = fakeSocket();
  transcribeDefaults.pace = 1; // real time: 6 s, so cancel lands mid-stream
  try {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 400);
    await assert.rejects(mediaHandlers["audio.transcribe"]!(ctxFor([reg("tone.wav", "audio")], {}, ac.signal)), /Cancelled/);
  } finally {
    Object.assign(transcribeDefaults, saved);
  }
});
