import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AArrowDown,
  AArrowUp,
  FlipHorizontal2,
  Gauge,
  Mic,
  MicOff,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import type { Script } from "../../../shared/types";
import { formatDuration, parseScript, ScriptFollower, type Word } from "../lib/script";
import { Transcriber, type TranscriberState } from "../lib/transcriber";
import { useNotch, useBus } from "./context";
import { awardXP } from "./kit";

type Phase = "countdown" | "playing" | "paused" | "done";

const READING_LINE = 0.3; // fraction of the viewport height where the current line sits
const MIN_WPM = 60;
const MAX_WPM = 260;

export function Prompter() {
  const { snap, settings, scriptId, close } = useNotch();
  const script = snap.scripts.find((s) => s.id === (scriptId ?? settings.activeScriptId)) ?? snap.scripts[0];
  if (!script || !script.body.trim()) {
    return (
      <div className="prompter-empty">
        <p>No script yet.</p>
        <button className="btn primary" onClick={() => window.notch.studio.open("scripts", { new: "1" })}>
          Write a script
        </button>
        <button className="btn" onClick={close}>
          Close
        </button>
      </div>
    );
  }
  return <PrompterRun key={script.id} script={script} />;
}

function PrompterRun({ script }: { script: Script }) {
  const { settings, close, setLevel, setListening, flash } = useNotch();
  const p = settings.prompter;
  const words = useMemo(() => parseScript(script.body), [script.body]);
  const n = words.length;
  const paragraphs = useMemo(() => {
    const out: { idx: number; w: Word }[][] = [];
    words.forEach((w, idx) => (out[w.paragraph] ??= []).push({ idx, w }));
    return out.filter(Boolean);
  }, [words]);

  const [phase, setPhase] = useState<Phase>(p.countdown > 0 ? "countdown" : "playing");
  // Finishing a read feeds the pet.
  useEffect(() => {
    if (phase === "done") awardXP(15);
  }, [phase]);
  const [count, setCount] = useState(p.countdown);
  const [voiceOn, setVoiceOn] = useState(p.voiceFollow);
  const [voiceState, setVoiceState] = useState<TranscriberState>("idle");
  const [wpm, setWpm] = useState(p.wpm);
  const [hovered, setHovered] = useState(false);
  const [stats, setStats] = useState({ spokenWpm: 0, eta: (n / p.wpm) * 60, elapsed: 0, progress: 0 });

  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const wordEls = useRef<(HTMLSpanElement | null)[]>([]);
  const vals = useRef<Float64Array>(new Float64Array(n + 1));
  const f = useRef(0); // displayed position (fractional word index)
  const target = useRef(0); // voice-follow target position
  const readIdx = useRef(0);
  const follower = useMemo(() => new ScriptFollower(words), [words]);
  const samples = useRef<[number, number][]>([]);
  const elapsed = useRef(0);
  const live = useRef({ phase, voiceOn, wpm, voiceState });
  live.current = { phase, voiceOn, wpm, voiceState };

  // ---------- layout: map word index -> vertical offset ----------

  const measure = useCallback(() => {
    const els = wordEls.current;
    const v = new Float64Array(n + 1);
    const tops = els.map((e) => e?.offsetTop ?? 0);
    let a = 0;
    while (a < n) {
      let b = a;
      while (b < n && tops[b] === tops[a]) b++;
      const top = tops[a];
      const next = b < n ? tops[b] : top + (els[a]?.offsetHeight ?? 0);
      for (let k = a; k < b; k++) v[k] = top + ((k - a) / (b - a)) * (next - top);
      a = b;
    }
    v[n] = n ? tops[n - 1] + (els[n - 1]?.offsetHeight ?? 0) : 0;
    vals.current = v;
  }, [n]);

  useLayoutEffect(() => {
    measure();
    const ro = new ResizeObserver(measure);
    if (viewportRef.current) ro.observe(viewportRef.current);
    return () => ro.disconnect();
  }, [measure, p.fontSize, p.align]);

  const yAt = (pos: number) => {
    const v = vals.current;
    if (pos <= 0) return v[0] ?? 0;
    if (pos >= n) return v[n];
    const i = Math.floor(pos);
    return v[i] + (v[i + 1] - v[i]) * (pos - i);
  };
  const posAt = (y: number) => {
    const v = vals.current;
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (v[mid] < y) lo = mid + 1;
      else hi = mid;
    }
    if (lo === 0) return 0;
    const span = v[lo] - v[lo - 1];
    return lo - 1 + (span > 0 ? (y - v[lo - 1]) / span : 0);
  };

  const jumpTo = useCallback(
    (pos: number) => {
      const clamped = Math.max(0, Math.min(n, pos));
      f.current = clamped;
      target.current = clamped;
      follower.reset(Math.round(clamped));
      samples.current = [];
      if (live.current.phase === "done") setPhase("paused");
    },
    [follower, n],
  );

  // ---------- animation loop ----------

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const { phase, voiceOn, wpm, voiceState } = live.current;
      if (phase === "playing") {
        elapsed.current += dt;
        if (voiceOn && voiceState !== "error") {
          // Ease toward where the speaker is; never overshoot.
          f.current += (target.current - f.current) * (1 - Math.exp(-dt * 6));
        } else {
          f.current = Math.min(n, f.current + (wpm / 60) * dt);
        }
        if (f.current >= n - 0.02 || (voiceOn && target.current >= n)) {
          f.current = n;
          setPhase("done");
        }
      }
      const vp = viewportRef.current;
      const track = trackRef.current;
      if (vp && track) {
        const y = yAt(f.current) - vp.clientHeight * READING_LINE;
        track.style.transform = `translate3d(0, ${(-y).toFixed(2)}px, 0)`;
        // Words already read fade back; update only the words that changed.
        const idx = Math.floor(f.current + 0.15);
        if (idx !== readIdx.current) {
          const [a, b] = idx > readIdx.current ? [readIdx.current, idx] : [idx, readIdx.current];
          for (let k = a; k < b; k++) wordEls.current[k]?.classList.toggle("read", k < idx);
          wordEls.current[readIdx.current]?.classList.remove("current");
          wordEls.current[idx]?.classList.add("current");
          readIdx.current = idx;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // yAt reads refs only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);

  // ---------- countdown ----------

  useEffect(() => {
    if (phase !== "countdown") return;
    if (count <= 0) {
      setPhase("playing");
      return;
    }
    const t = window.setTimeout(() => setCount((c) => c - 1), 900);
    return () => window.clearTimeout(t);
  }, [phase, count]);

  // ---------- voice follow (Amazon Transcribe) ----------

  const listening = voiceOn && (phase === "countdown" || phase === "playing");
  useEffect(() => {
    if (!listening) return;
    follower.reset(Math.round(f.current));
    const onSpeech = (text: string, final: boolean) => {
      const moved = follower.update(text, final);
      if (moved !== null) {
        target.current = moved;
        samples.current.push([performance.now(), moved]);
        if (samples.current.length > 200) samples.current.shift();
      }
    };
    const t = new Transcriber("prompter", {
      onPartial: (s) => onSpeech(s, false),
      onFinal: (s) => onSpeech(s, true),
      onLevel: setLevel,
      onState: setVoiceState,
      onError: (msg) => {
        flash(msg, "error");
        setVoiceOn(false);
      },
    });
    void t.start();
    setListening(true);
    return () => {
      t.abort();
      setListening(false);
      setLevel(0);
      setVoiceState("idle");
    };
  }, [listening, follower, flash, setLevel, setListening]);

  // ---------- stats (pace, ETA) ----------

  useEffect(() => {
    const t = window.setInterval(() => {
      const now = performance.now();
      const recent = samples.current.filter(([ts]) => now - ts < 20_000);
      let spokenWpm = 0;
      if (recent.length >= 2) {
        const [t0, p0] = recent[0];
        const [t1, p1] = recent[recent.length - 1];
        if (t1 - t0 > 5000) spokenWpm = Math.round(((p1 - p0) / (t1 - t0)) * 60_000);
      }
      const pace = live.current.voiceOn ? spokenWpm || live.current.wpm : live.current.wpm;
      setStats({ spokenWpm, eta: ((n - f.current) / pace) * 60, elapsed: elapsed.current, progress: n ? f.current / n : 0 });
    }, 500);
    return () => window.clearInterval(t);
  }, [n]);

  // ---------- controls ----------

  const persist = (patch: Partial<typeof p>) => void window.notch.store.updateSettings({ prompter: patch });

  const playPause = useCallback(() => {
    const ph = live.current.phase;
    if (ph === "playing" || ph === "countdown") setPhase("paused");
    else if (ph === "paused") setPhase("playing");
    else {
      jumpTo(0);
      elapsed.current = 0;
      setCount(p.countdown);
      setPhase(p.countdown > 0 ? "countdown" : "playing");
    }
  }, [jumpTo, p.countdown]);

  const changeSpeed = useCallback(
    (delta: number) => {
      setWpm((w) => {
        const next = Math.max(MIN_WPM, Math.min(MAX_WPM, w + delta));
        persist({ wpm: next });
        return next;
      });
      if (live.current.voiceOn) flash("Voice follow sets the pace", "warn");
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flash],
  );

  const restart = () => {
    jumpTo(0);
    elapsed.current = 0;
    setCount(p.countdown);
    setPhase(p.countdown > 0 ? "countdown" : "playing");
  };

  const toggleVoice = () => {
    const next = !voiceOn;
    setVoiceOn(next);
    persist({ voiceFollow: next });
    if (!next) target.current = f.current;
  };

  useBus("playpause", playPause);
  useBus("speed", (d: number) => changeSpeed(d));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === " ") {
        e.preventDefault();
        playPause();
      } else if (e.key === "ArrowUp") changeSpeed(10);
      else if (e.key === "ArrowDown") changeSpeed(-10);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playPause, changeSpeed]);

  const onWheel = (e: React.WheelEvent) => {
    const vp = viewportRef.current;
    if (!vp) return;
    jumpTo(posAt(yAt(f.current) + e.deltaY * 0.45));
  };

  // ---------- render ----------

  const height = p.width === "wide" ? 212 : 180;
  const showControls = hovered || phase === "paused" || phase === "done";
  const tooFast = voiceOn && stats.spokenWpm > 175;
  const status =
    phase === "done"
      ? "Finished"
      : phase === "paused"
        ? "Paused"
        : voiceOn
          ? voiceState === "listening"
            ? stats.spokenWpm
              ? `${stats.spokenWpm} wpm`
              : "Listening"
            : voiceState === "starting"
              ? "Connecting mic…"
              : "Voice"
          : `${wpm} wpm`;

  return (
    <div className="prompter" style={{ height }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <div
        ref={viewportRef}
        className={`pr-viewport ${p.mirror ? "mirror" : ""}`}
        style={{ fontSize: p.fontSize, textAlign: p.align }}
        onWheel={onWheel}
      >
        <div ref={trackRef} className="pr-track">
          {paragraphs.map((para, i) => (
            <p key={i}>
              {para.map(({ idx, w }) => (
                <span key={idx}>
                  <span
                    ref={(el) => {
                      wordEls.current[idx] = el;
                    }}
                    className={`w${w.emphasis ? " em" : ""}`}
                    onClick={() => jumpTo(idx)}
                  >
                    {w.text}
                  </span>{" "}
                </span>
              ))}
            </p>
          ))}
        </div>
      </div>

      <div className="pr-progress" style={{ transform: `scaleX(${stats.progress})` }} />

      {phase === "countdown" && (
        <div className="pr-overlay">
          <span key={count} className="pr-count">
            {count}
          </span>
        </div>
      )}

      {phase === "done" && (
        <div className="pr-overlay done">
          <div className="pr-done-title">That's a wrap</div>
          <div className="pr-done-meta">
            {formatDuration(stats.elapsed)} · {n} words
          </div>
          <div className="pr-done-actions">
            <button className="btn primary" onClick={restart}>
              <RotateCcw size={14} /> Again
            </button>
            <button className="btn" onClick={close}>
              Done
            </button>
          </div>
        </div>
      )}

      {tooFast && phase === "playing" && <div className="pr-hint warn">Slow down a little</div>}

      <div className={`pr-controls ${showControls ? "show" : ""}`}>
        <div className="pr-top">
          <button className="round-btn" onClick={close} title="Close (Esc)">
            <X size={15} />
          </button>
          <div className={`pr-status ${voiceOn && voiceState === "listening" ? "live" : ""}`}>
            {voiceOn ? <Mic size={12} /> : <Gauge size={12} />}
            <span>{status}</span>
            {phase !== "done" && <span className="pr-eta">· {formatDuration(stats.eta)} left</span>}
          </div>
          <button className="round-btn" onClick={playPause} title="Play / pause (Space)">
            {phase === "playing" || phase === "countdown" ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
          </button>
        </div>
        <div className="pr-bottom">
          <div className="seg" title="Pace (↑/↓)">
            <button onClick={() => changeSpeed(-10)} disabled={voiceOn}>
              <Minus size={13} />
            </button>
            <span className="seg-label">{voiceOn ? "auto" : wpm}</span>
            <button onClick={() => changeSpeed(10)} disabled={voiceOn}>
              <Plus size={13} />
            </button>
          </div>
          <div className="seg" title="Text size">
            <button onClick={() => persist({ fontSize: Math.max(16, p.fontSize - 2) })}>
              <AArrowDown size={14} />
            </button>
            <button onClick={() => persist({ fontSize: Math.min(48, p.fontSize + 2) })}>
              <AArrowUp size={14} />
            </button>
          </div>
          <button className={`chip ${voiceOn ? "on" : ""}`} onClick={toggleVoice} title="Scroll as I speak">
            {voiceOn ? <Mic size={13} /> : <MicOff size={13} />}
            Voice follow
          </button>
          <button className={`chip icon ${p.mirror ? "on" : ""}`} onClick={() => persist({ mirror: !p.mirror })} title="Mirror text (for beam-splitter rigs)">
            <FlipHorizontal2 size={14} />
          </button>
          <button className="chip icon" onClick={restart} title="Restart">
            <RotateCcw size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
