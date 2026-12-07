"use client";

import { motion } from "framer-motion";
import { AudioLines, Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFitScale, useInView } from "@/lib/hooks";
import { NotchFrame } from "../notch/Notch";
import { Presenter } from "./Hero";

const SCRIPT =
  "Hi, I’m Maya. For years I recorded videos staring slightly below the lens, reading notes on the side of my screen. Viewers noticed. It looked like I wasn’t talking to them. Now my script sits right under the camera, inside a tiny notch. It scrolls when I speak and waits when I pause. So I can breathe, think, and keep looking at you. Same words. Real eye contact. That’s the difference.";

export function Teleprompter() {
  const words = useMemo(() => SCRIPT.split(" "), []);
  const { ref: viewRef, inView } = useInView<HTMLDivElement>("0px");
  const { ref: stageRef, scale: stageScale } = useFitScale<HTMLDivElement>(800);
  const [playing, setPlaying] = useState(true);
  const [idx, setIdx] = useState(0);
  const [wpm, setWpm] = useState(140);
  const [size, setSize] = useState(20);
  const [follow, setFollow] = useState(true);
  const [underCam, setUnderCam] = useState(true);
  const [pausedBySpeaker, setPausedBySpeaker] = useState(false);

  const done = idx >= words.length - 1;
  const running = playing && inView && !done;

  // Simulated speaker / scroller
  useEffect(() => {
    if (!running) return;
    let t: ReturnType<typeof setTimeout>;
    const step = (i: number) => {
      const base = 60000 / wpm;
      const w = words[i] ?? "";
      let delay = base;
      if (follow) {
        // natural speech: jitter + breath at punctuation (the prompter waits for the speaker)
        delay = base * (0.75 + Math.random() * 0.5) + w.length * 6;
        if (/[.?!]$/.test(w)) delay += 650;
        else if (/[,—]$/.test(w)) delay += 260;
      }
      setPausedBySpeaker(follow && /[.?!]$/.test(w));
      t = setTimeout(() => {
        setPausedBySpeaker(false);
        setIdx((v) => Math.min(v + 1, words.length - 1));
      }, delay);
    };
    step(idx);
    return () => clearTimeout(t);
  }, [running, idx, wpm, follow, words]);

  // keep current word on the reading line
  const box = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>(`[data-w="${idx}"]`);
    if (el) setOffset(el.offsetTop);
  }, [idx, size]);

  const reset = () => {
    setIdx(0);
    setPlaying(true);
  };

  return (
    <section id="features" className="relative px-5 py-28 sm:py-40" aria-labelledby="tp-title">
      <div className="mx-auto max-w-[1240px]">
        <div className="grid items-end gap-6 lg:grid-cols-[1.5fr_1fr]">
          <div>
            <p className="eyebrow">03 — Smart teleprompter</p>
            <h2 id="tp-title" className="display mt-4 text-[clamp(42px,6vw,92px)]">
              Look into the camera. <span className="text-chrome">Not at your script.</span>
            </h2>
          </div>
          <p className="max-w-[460px] text-[18px] leading-relaxed text-mute lg:justify-self-end">
            Your lines appear millimetres from the lens. Voice-follow scrolls as you speak and holds when you pause — so you never chase the text or lose your place.
          </p>
        </div>

        <div ref={viewRef} className="mt-14 grid gap-5 lg:grid-cols-[1fr_340px]">
          {/* stage */}
          <div className="relative overflow-hidden rounded-[32px] bg-[#0e1424] shadow-[0_40px_80px_-40px_rgba(10,20,60,0.6)]">
            <div ref={stageRef} className="relative" style={{ height: 500 * stageScale }}>
             <div className="absolute left-0 top-0 origin-top-left" style={{ width: 800, height: 500, transform: `scale(${stageScale})` }}>
              <div className="absolute inset-0 bg-gradient-to-b from-[#2a3658] to-[#0e1424]" />
              <div className="absolute inset-x-0 bottom-0 top-[22%]">
                <Presenter talking={running && !pausedBySpeaker} />
              </div>

              {/* notch teleprompter */}
              <div className="absolute left-1/2 top-0 -translate-x-1/2">
                <motion.div animate={{ y: underCam ? 0 : 120 }} transition={{ type: "spring", stiffness: 200, damping: 26 }}>
                  <NotchFrame w={560} h={150} glow radius={30}>
                    <div className="absolute inset-x-0 top-[24px] flex items-center justify-between px-6 font-mono text-[10px] uppercase tracking-[0.12em] text-white/50">
                      <span className="flex items-center gap-1.5">
                        <span className={`size-1.5 rounded-full ${running ? "bg-[#ff3b47] blink" : "bg-white/30"}`} />
                        {done ? "Finished" : !playing ? "Paused" : pausedBySpeaker ? "Waiting for you…" : follow ? "Following your voice" : `Auto-scroll · ${wpm} wpm`}
                      </span>
                      <span>{Math.round((idx / (words.length - 1)) * 100)}%</span>
                    </div>
                    <div className="absolute inset-x-6 bottom-3 top-[44px] overflow-hidden [mask-image:linear-gradient(to_bottom,black_55%,transparent)]">
                      <div
                        ref={box}
                        className="relative text-center font-medium transition-transform duration-500 ease-out"
                        style={{ transform: `translateY(${-offset}px)`, fontSize: size, lineHeight: 1.35 }}
                      >
                        {words.map((w, k) => (
                          <span key={k} data-w={k} className={`transition-colors duration-200 ${k < idx ? "text-white/30" : k === idx ? "text-white" : "text-white/70"}`}>
                            {k === idx ? <span className="rounded bg-volt/60 px-0.5">{w}</span> : w}{" "}
                          </span>
                        ))}
                      </div>
                    </div>
                  </NotchFrame>
                </motion.div>
              </div>

              <div className="absolute bottom-4 left-4 flex items-center gap-2 rounded-full bg-black/40 px-3 py-1.5 font-mono text-[11px] text-white/80 backdrop-blur">
                <span className={`size-2 rounded-full ${underCam ? "bg-mint" : "bg-[#ff8a5c]"}`} />
                Gaze offset {underCam ? "≈ 2°" : "≈ 14°"} · {underCam ? "reads as eye contact" : "looks away"}
              </div>
              <div className="absolute bottom-4 right-4 flex items-center gap-2 rounded-full bg-black/40 px-3 py-1.5 font-mono text-[11px] text-white/80 backdrop-blur">
                <span className="blink size-2 rounded-full bg-[#ff3b47]" /> REC
              </div>
             </div>
            </div>
          </div>

          {/* controls */}
          <div className="card flex flex-col gap-6 rounded-[32px] p-6">
            <div className="flex items-center gap-2">
              <button
                onClick={() => (done ? reset() : setPlaying((v) => !v))}
                className="btn btn-primary h-12 flex-1 text-[15px]"
                aria-label={done ? "Restart" : playing ? "Pause" : "Resume"}
              >
                {done ? <RotateCcw size={17} /> : playing ? <Pause size={17} /> : <Play size={17} />}
                {done ? "Restart" : playing ? "Pause" : "Resume"}
              </button>
              <button onClick={reset} className="btn btn-ghost size-12" aria-label="Restart script"><RotateCcw size={17} /></button>
            </div>

            <Toggle label="Voice-follow" hint="Scrolls with your speech, waits on pauses" icon={<AudioLines size={15} />} on={follow} set={setFollow} />

            <Slider label="Scroll speed" value={wpm} min={90} max={200} step={5} unit="wpm" onChange={setWpm} />
            <Slider label="Text size" value={size} min={14} max={28} step={1} unit="px" onChange={setSize} />

            <div>
              <p className="mb-2 text-[13px] font-medium">Position</p>
              <div className="grid grid-cols-2 gap-1 rounded-full bg-canvas p-1">
                {[
                  { v: true, l: "Under camera" },
                  { v: false, l: "Mid-screen" },
                ].map((o) => (
                  <button
                    key={o.l}
                    onClick={() => setUnderCam(o.v)}
                    aria-pressed={underCam === o.v}
                    className={`rounded-full py-2 text-[13px] font-medium transition ${underCam === o.v ? "bg-white shadow-sm" : "text-mute hover:text-ink"}`}
                  >
                    {o.l}
                  </button>
                ))}
              </div>
            </div>
            <p className="mt-auto text-[12px] leading-relaxed text-mute">Interactive demo — the speaker is simulated. In the app, voice-follow listens to your microphone only while the teleprompter is running.</p>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Toggle({ label, hint, icon, on, set }: { label: string; hint?: string; icon?: React.ReactNode; on: boolean; set: (v: boolean) => void }) {
  return (
    <button onClick={() => set(!on)} role="switch" aria-checked={on} className="flex w-full items-center gap-3 text-left">
      {icon && <span className={`grid size-9 place-items-center rounded-xl transition ${on ? "bg-volt/10 text-volt" : "bg-canvas text-mute"}`}>{icon}</span>}
      <span className="flex-1">
        <span className="block text-[14px] font-medium">{label}</span>
        {hint && <span className="block text-[12px] text-mute">{hint}</span>}
      </span>
      <span className={`relative h-6 w-10 rounded-full transition-colors duration-300 ${on ? "bg-volt" : "bg-black/15"}`}>
        <motion.span layout transition={{ type: "spring", stiffness: 500, damping: 32 }} className={`absolute top-0.5 size-5 rounded-full bg-white shadow ${on ? "right-0.5" : "left-0.5"}`} />
      </span>
    </button>
  );
}

function Slider({ label, value, min, max, step, unit, onChange }: { label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <label className="block">
      <span className="flex items-center justify-between text-[13px]">
        <span className="font-medium">{label}</span>
        <span className="font-mono text-mute">{value} {unit}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="range mt-2.5 w-full"
        style={{ ["--pct" as string]: `${pct}%` }}
      />
    </label>
  );
}
