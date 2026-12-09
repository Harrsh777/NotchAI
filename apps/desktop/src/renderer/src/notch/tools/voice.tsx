import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Cloud, Download, FolderOpen, Mic, Pause, Play, Trash2 } from "lucide-react";
import { ago, EmptyState, fmtT, setLive, ToolActions, type ToolDef } from "../kit";
import { useNotch } from "../context";
import { addMessage, cap, type AddResult } from "./capture-api";
import "../../styles/tiles-capture.css";

/* The recorder lives at module level so recording carries on when the view is closed. Nothing ticks while idle. */

interface Memo {
  id: string;
  name: string;
  dur: number;
  at: number;
  size: number;
  ext: string;
}
interface Rec {
  active: boolean;
  start: number;
  elapsed: number;
  stream: MediaStream | null;
  mr: MediaRecorder | null;
  ctx: AudioContext | null;
  an: AnalyserNode | null;
  chunks: Blob[];
  bytes: number;
  timer: ReturnType<typeof setInterval> | null;
}
const rec: Rec = { active: false, start: 0, elapsed: 0, stream: null, mr: null, ctx: null, an: null, chunks: [], bytes: 0, timer: null };
const MAX_BYTES = 190 * 1024 ** 2;

let version = 0;
const subs = new Set<() => void>();
const bump = () => {
  version++;
  subs.forEach((f) => f());
};
const useVersion = () =>
  useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
    () => version,
  );

let memos: Memo[] = [];
let loaded = false;
let notice: ((text: string, tone: "ok" | "warn" | "error") => void) | null = null;
async function loadMemos() {
  try {
    memos = (await cap<Memo[] | undefined>("voice-list")) ?? memos;
    loaded = true;
    bump();
  } catch {
    /* main not ready */
  }
}

function releaseMedia() {
  if (rec.timer) clearInterval(rec.timer);
  rec.timer = null;
  rec.stream?.getTracks().forEach((t) => t.stop());
  void rec.ctx?.close().catch(() => undefined);
  Object.assign(rec, { active: false, stream: null, mr: null, ctx: null, an: null });
  setLive("voice", null);
}

async function startRec() {
  if (rec.active) return;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    notice?.("Microphone access was blocked. Allow it in Windows privacy settings.", "warn");
    return;
  }
  const mime = ["audio/webm;codecs=opus", "audio/webm"].find((m) => MediaRecorder.isTypeSupported(m));
  const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const ctx = new AudioContext();
  const an = ctx.createAnalyser();
  an.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(an);
  Object.assign(rec, { active: true, start: Date.now(), elapsed: 0, stream, mr, ctx, an, chunks: [], bytes: 0 });
  mr.ondataavailable = (e) => {
    if (!e.data.size) return;
    rec.chunks.push(e.data);
    rec.bytes += e.data.size;
    if (rec.bytes > MAX_BYTES) stopRec();
  };
  mr.onstop = () => void finish(mr);
  mr.start(1000);
  setLive("voice", { kind: "rec", text: "Recording 0:00" });
  rec.timer = setInterval(() => {
    rec.elapsed = (Date.now() - rec.start) / 1000;
    setLive("voice", { kind: "rec", text: `Recording ${fmtT(rec.elapsed)}` });
    bump();
  }, 1000);
  bump();
}

function stopRec() {
  if (rec.mr?.state === "recording") rec.mr.stop();
}

async function finish(mr: MediaRecorder) {
  const dur = (Date.now() - rec.start) / 1000;
  const blob = new Blob(rec.chunks, { type: mr.mimeType || "audio/webm" });
  rec.chunks = [];
  releaseMedia();
  bump();
  try {
    const r = await cap<Memo | { error: string }>("voice-save", await blob.arrayBuffer(), dur, "webm");
    if (r && "error" in r) notice?.(r.error, "warn");
    else {
      notice?.("Memo saved", "ok");
      await loadMemos();
    }
  } catch {
    notice?.("Couldn't save that memo", "error");
  }
}

/* ---- playback ---- */
let audio: HTMLAudioElement | null = null;
let audioUrl: string | null = null;
let playing: string | null = null;
function stopPlayback() {
  audio?.pause();
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = null;
  playing = null;
}
async function togglePlay(id: string) {
  if (playing === id) {
    stopPlayback();
    return bump();
  }
  stopPlayback();
  const bytes = await cap<Uint8Array | null>("voice-read", id);
  if (!bytes) return notice?.("That recording is no longer there", "warn");
  audioUrl = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "audio/webm" }));
  audio ??= new Audio();
  audio.onended = () => {
    stopPlayback();
    bump();
  };
  audio.src = audioUrl;
  playing = id;
  bump();
  try {
    await audio.play();
  } catch {
    stopPlayback();
    bump();
    notice?.("Couldn't play that memo", "warn");
  }
}

function Waveform() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const g = cv.getContext("2d")!;
    let raf = 0;
    const size = () => {
      const r = cv.getBoundingClientRect();
      cv.width = Math.max(1, r.width * devicePixelRatio);
      cv.height = Math.max(1, r.height * devicePixelRatio);
    };
    const paint = () => {
      const W = cv.width;
      const H = cv.height;
      g.clearRect(0, 0, W, H);
      const n = 64;
      const bw = W / n;
      const live = rec.active && rec.an;
      let data: Uint8Array<ArrayBuffer> | null = null;
      if (live) {
        data = new Uint8Array(rec.an!.fftSize);
        rec.an!.getByteTimeDomainData(data);
      }
      g.fillStyle = live ? getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#ffb347" : "rgba(255,255,255,.18)";
      for (let i = 0; i < n; i++) {
        let v = 0.04;
        if (data) {
          let mx = 0;
          const st = Math.floor((i * data.length) / n);
          for (let j = 0; j < data.length / n; j++) mx = Math.max(mx, Math.abs(data[st + j] - 128));
          v = Math.max(0.04, (mx / 128) * 1.6);
        }
        const h = Math.min(H * 0.9, v * H);
        g.beginPath();
        g.roundRect(i * bw + bw * 0.3, (H - h) / 2, bw * 0.4, h, bw * 0.2);
        g.fill();
      }
    };
    const loop = () => {
      paint();
      if (rec.active) raf = requestAnimationFrame(loop);
      else raf = 0;
    };
    const t = setTimeout(() => {
      size();
      loop();
    }, 450); // the view animates in first; measure once it has its final size
    // Repaint (and keep animating) whenever recording starts or stops.
    const sub = () => {
      if (cv.width > 1 && !raf) loop();
    };
    subs.add(sub);
    return () => {
      clearTimeout(t);
      cancelAnimationFrame(raf);
      subs.delete(sub);
    };
  }, []);
  return <canvas ref={ref} />;
}

function VoiceView() {
  const { flash } = useNotch();
  useVersion();
  const [editing, setEditing] = useState<string | null>(null);

  useEffect(() => {
    notice = flash;
    void loadMemos();
    return () => {
      if (notice === flash) notice = null;
      stopPlayback();
    };
  }, [flash]);

  const act = async (op: string, id: string) => {
    const r = await cap<AddResult | string | null | boolean>(op, id);
    if (op === "voice-to-space") {
      const m = addMessage(r as AddResult);
      flash(m.text, m.tone);
    } else if (op === "voice-export" && r) flash("Memo saved", "ok");
  };
  const remove = async (m: Memo) => {
    if (playing === m.id) stopPlayback();
    await cap("voice-delete", m.id);
    await loadMemos();
  };
  const rename = async (m: Memo, name: string) => {
    setEditing(null);
    if (name.trim() && name.trim() !== m.name) {
      await cap("voice-rename", m.id, name.trim());
      await loadMemos();
    }
  };

  return (
    <>
      <ToolActions>
        <span className="v-meta">
          {memos.length} memo{memos.length === 1 ? "" : "s"}
        </span>
      </ToolActions>
      <div className="voice">
        <div className="v-rec">
          <Waveform />
          <div className="v-recrow">
            <button type="button" className={`recbtn${rec.active ? " on" : ""}`} title={rec.active ? "Stop" : "Record"} aria-label={rec.active ? "Stop recording" : "Record"} onClick={() => (rec.active ? stopRec() : void startRec())}>
              <i />
            </button>
            <div>
              <div className="v-time">{rec.active ? fmtT(rec.elapsed) : "0:00"}</div>
              <div className="v-sub">{rec.active ? "Recording · tap to stop. It keeps going if you close this." : "Tap to record"}</div>
            </div>
          </div>
        </div>
        <div className="v-list list">
          {memos.length ? (
            memos.map((m) => (
              <div className="li" key={m.id}>
                <button type="button" className="playb" onClick={() => void togglePlay(m.id)} title={playing === m.id ? "Pause" : "Play"}>
                  {playing === m.id ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                </button>
                <div className="li-main">
                  {editing === m.id ? (
                    <input
                      className="input v-name"
                      autoFocus
                      defaultValue={m.name}
                      maxLength={80}
                      onBlur={(e) => void rename(m, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                        if (e.key === "Escape") {
                          e.stopPropagation();
                          setEditing(null);
                        }
                      }}
                    />
                  ) : (
                    <div className="t" title="Double-click to rename" onDoubleClick={() => setEditing(m.id)}>
                      {m.name}
                    </div>
                  )}
                  <span className="li-sub">
                    {fmtT(m.dur)} · {ago(m.at)}
                  </span>
                </div>
                <button type="button" className="iconbtn sm" title="Save as…" onClick={() => void act("voice-export", m.id)}>
                  <Download size={13} />
                </button>
                <button type="button" className="iconbtn sm" title="Save to Space" onClick={() => void act("voice-to-space", m.id)}>
                  <Cloud size={13} />
                </button>
                <button type="button" className="iconbtn sm" title="Show in folder" onClick={() => void act("voice-reveal", m.id)}>
                  <FolderOpen size={13} />
                </button>
                <button type="button" className="iconbtn sm" title="Delete" onClick={() => void remove(m)}>
                  <Trash2 size={13} />
                </button>
              </div>
            ))
          ) : (
            <EmptyState icon={<Mic size={22} />}>{loaded ? "Your recordings appear here" : "Loading…"}</EmptyState>
          )}
        </div>
      </div>
    </>
  );
}

export const tool: ToolDef = {
  key: "voice",
  name: "Voice memos",
  icon: Mic,
  size: [800, 340],
  View: VoiceView,
  keywords: "record audio microphone memo",
};
