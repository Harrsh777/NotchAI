"use client";

import { LayoutGroup, motion } from "framer-motion";
import { ArrowDown, ArrowRight, CalendarClock, Check, Mic, MousePointer2, Sparkles, Type } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { gsap } from "@/lib/gsap";
import { useIsoLayoutEffect } from "@/lib/hooks";
import { Desktop, Laptop } from "../Laptop";
import { Notch, type NotchState } from "../notch/Notch";
import { useSite } from "../Providers";
import { WindowsMark } from "../ui/Icons";
import { Magnetic } from "../ui/Magnetic";
import { Waveform } from "../ui/Waveform";

type Mode = "teleprompter" | "assistant";

const VOICE_QA = [
  { q: "Summarize my last meeting", a: "Three decisions: ship v2 on the 14th, move pricing review to Friday, and Arjun owns the launch checklist." },
  { q: "Give me a punchier opening line", a: "“You’re about to stop looking away from the camera — for good.” Short, direct, and it promises a change." },
  { q: "What’s on my plate this afternoon?", a: "Design review at 2:30, then a quiet block until 5. Good window to record the product walkthrough." },
];

const DESIGN_W = 1240;
const DESIGN_H = 880;

export function Hero() {
  const { run, scrollTo } = useSite();
  const root = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);

  const [scale, setScale] = useState(1);
  const [wide, setWide] = useState(true);
  const [booted, setBooted] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [mode, setMode] = useState<Mode>("teleprompter");
  const [talking, setTalking] = useState(false);
  const [qa, setQa] = useState(0);
  const userTouched = useRef(false);

  const notchState: NotchState = !expanded ? "idle" : talking ? "listening" : mode;

  /* ---- fit the composition to the viewport width ---- */
  useIsoLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      const base = w < 640 ? 860 : w < 1024 ? 1060 : DESIGN_W;
      setScale(Math.min(1, w / base));
      setWide(w >= 1024);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* ---- cinematic load sequence ---- */
  useIsoLayoutEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ctx = gsap.context(() => {
      const q = gsap.utils.selector(document);
      if (reduced) {
        gsap.set(q("[data-intro]"), { opacity: 1 });
        setExpanded(true);
        setBooted(true);
        return;
      }
      const tl = gsap.timeline({ defaults: { ease: "expo.out" } });
      tl.fromTo(q('[data-intro="bg"]'), { opacity: 0 }, { opacity: 1, duration: 1.2, ease: "power1.out" }, 0)
        .fromTo(q('[data-intro="nav"]'), { opacity: 0, y: -24 }, { opacity: 1, y: 0, duration: 1 }, 0.15)
        .fromTo(q('[data-intro="chip"]'), { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.8 }, 0.3)
        .set(q('[data-intro="headline"]'), { opacity: 1 }, 0.35)
        .fromTo(q("[data-line]"), { yPercent: 115, rotate: 3 }, { yPercent: 0, rotate: 0, duration: 1.3, stagger: 0.13 }, 0.35)
        .fromTo(q('[data-intro="sub"]'), { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 1 }, 0.85)
        .fromTo(q('[data-intro="cta"]'), { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 1 }, 0.95)
        .fromTo(q('[data-intro="laptop"]'), { opacity: 0, scale: 0.86, y: 80 }, { opacity: 1, scale: 1, y: 0, duration: 1.6 }, 1.0)
        .add(() => setExpanded(true), 2.05)
        .add(() => setBooted(true), 2.35);

      q('[data-intro="card"]').forEach((el: Element, i: number) => {
        const from = (el as HTMLElement).dataset.from ?? "bottom";
        const d = 140;
        const off = { left: { x: -d }, right: { x: d }, top: { y: -d }, bottom: { y: d } }[from] ?? { y: d };
        tl.fromTo(el, { opacity: 0, ...off, scale: 0.9 }, { opacity: 1, x: 0, y: 0, scale: 1, duration: 1.4 }, 1.45 + i * 0.09);
      });
      tl.fromTo(q('[data-intro="controls"]'), { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.8 }, 2.4);
      tl.add(() => document.documentElement.classList.remove("js-intro"));
    }, root);
    return () => {
      document.documentElement.classList.remove("js-intro");
      ctx.revert();
    };
  }, []);

  /* ---- pointer parallax + laptop tilt (fine pointers only) ---- */
  useEffect(() => {
    const el = root.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !window.matchMedia("(pointer: fine)").matches) return;
    const layers = Array.from(el.querySelectorAll<HTMLElement>("[data-depth]")).map((n) => ({
      d: Number(n.dataset.depth),
      x: gsap.quickTo(n, "x", { duration: 1.1, ease: "power3.out" }),
      y: gsap.quickTo(n, "y", { duration: 1.1, ease: "power3.out" }),
    }));
    const tilt = tiltRef.current;
    const rx = tilt ? gsap.quickTo(tilt, "rotationX", { duration: 1.2, ease: "power3.out" }) : null;
    const ry = tilt ? gsap.quickTo(tilt, "rotationY", { duration: 1.2, ease: "power3.out" }) : null;
    const onMove = (e: PointerEvent) => {
      const nx = e.clientX / window.innerWidth - 0.5;
      const ny = e.clientY / window.innerHeight - 0.5;
      layers.forEach((l) => {
        l.x(nx * l.d * 60);
        l.y(ny * l.d * 40);
      });
      rx?.(ny * -5);
      ry?.(nx * 7);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  /* ---- gentle auto-demo until the visitor takes over ---- */
  useEffect(() => {
    if (!booted) return;
    const id = setInterval(() => {
      if (userTouched.current) return clearInterval(id);
      setMode((m) => (m === "teleprompter" ? "assistant" : "teleprompter"));
    }, 7000);
    return () => clearInterval(id);
  }, [booted]);

  const touch = () => (userTouched.current = true);

  const startTalk = useCallback(() => {
    touch();
    setExpanded(true);
    setTalking(true);
  }, []);
  const endTalk = useCallback(() => {
    setTalking((was) => {
      if (was) {
        setQa((i) => (i + 1) % VOICE_QA.length);
        setMode("assistant");
      }
      return false;
    });
  }, []);

  return (
    <section ref={root} id="top" className="relative overflow-x-clip pb-10 pt-28 sm:pt-36" aria-labelledby="hero-title">
      {/* background */}
      <div data-intro="bg" className="pointer-events-none absolute inset-0 -z-10">
        <div className="dots dots-fade absolute inset-0" />
        <div className="aurora absolute left-1/2 top-[38%] h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(43,89,255,0.16),transparent)]" />
        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-canvas" />
      </div>

      {/* copy */}
      <div className="relative z-10 mx-auto max-w-[1240px] px-5 text-center">
        <div data-intro="chip" className="chip mx-auto">
          <span className="relative grid size-2 place-items-center text-volt"><span className="pulse-ring absolute inset-0 rounded-full" /><span className="size-2 rounded-full bg-volt" /></span>
          Introducing NotchAI 1.0 for Windows
        </div>

        <h1 id="hero-title" data-intro="headline" className="display mt-6 text-[clamp(54px,9.2vw,146px)]">
          <span className="line-mask"><span data-line>Your laptop.</span></span>
          <span className="line-mask">
            <span data-line>
              <span className="text-chrome">Meet its new </span>
              <span className="text-volt-gradient">brain.</span>
            </span>
          </span>
        </h1>

        <p data-intro="sub" className="mx-auto mt-5 max-w-[600px] text-[17px] leading-relaxed text-mute sm:text-[19px]">
          Meet the AI companion that lives right beneath your camera. Create, communicate, think and work smarter — without ever switching windows.
        </p>

        <div data-intro="cta" className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Magnetic>
            <button onClick={() => run("download")} className="btn btn-primary group h-14 pl-6 pr-2 text-[16px]">
              Get NotchAI — It’s Free
              <span className="grid size-10 place-items-center rounded-full bg-volt transition-transform duration-500 group-hover:rotate-[-45deg]"><ArrowRight size={18} /></span>
            </button>
          </Magnetic>
          <Magnetic>
            <button onClick={() => scrollTo("#product")} className="btn btn-ghost h-14 px-6 text-[16px]">
              Watch the magic <ArrowDown size={17} className="animate-bounce" />
            </button>
          </Magnetic>
        </div>
        <p data-intro="cta" className="mt-4 flex items-center justify-center gap-2 text-[12.5px] text-mute">
          <WindowsMark className="size-3.5 text-volt" /> Built for Windows 10 &amp; 11 · Works with any laptop webcam
        </p>
      </div>

      {/* product composition */}
      <div ref={stage} className="relative mx-auto mt-10 w-full max-w-[1400px] sm:mt-14" style={{ height: DESIGN_H * scale, marginTop: wide ? -170 * scale : undefined }}>
        <div
          className="absolute left-1/2 top-0 origin-top"
          style={{ width: DESIGN_W, height: DESIGN_H, transform: `translateX(-50%) scale(${scale})` }}
        >
          {/* LAPTOP */}
          <div data-depth="0.15" className="absolute left-1/2 top-[220px] w-[800px] -translate-x-1/2">
            <div data-intro="laptop" style={{ perspective: 1600 }}>
              <div ref={tiltRef} style={{ transformStyle: "preserve-3d" }}>
                <Laptop
                  glow={expanded}
                  notch={
                    <Notch
                      state={notchState}
                      glow={expanded}
                      assistant={VOICE_QA[qa]}
                      onClick={() => {
                        touch();
                        setExpanded((v) => !v);
                      }}
                      ariaLabel={expanded ? "Collapse the notch" : "Expand the notch"}
                    />
                  }
                >
                  <Desktop>
                    <HeroScreenContent />
                  </Desktop>
                </Laptop>
              </div>
            </div>
          </div>

          {/* 1 — teleprompter card */}
          <Floating from="left" depth={0.9} className="left-[10px] top-[60px]" rotate={-7} floatClass="float-a">
            <div className="card w-[270px] rounded-[22px] p-4">
              <div className="flex items-center justify-between">
                <span className="eyebrow flex items-center gap-1.5"><Type size={12} /> Script</span>
                <span className="rounded-full bg-volt/10 px-2 py-0.5 font-mono text-[10px] text-volt">AUTO-SCROLL</span>
              </div>
              <p className="mt-3 text-[13px] font-medium leading-[1.55] text-ink">
                <span className="text-mute-2">Welcome back to the channel.</span> <span className="rounded bg-volt/10 px-0.5 text-ink">Today I’m showing you the one tool</span> <span className="text-mute-2">that changed how I record.</span>
              </p>
              <div className="mt-4 flex items-center gap-3">
                <span className="font-mono text-[10px] text-mute">SPEED</span>
                <div className="relative h-1 flex-1 rounded-full bg-black/10"><span className="absolute inset-y-0 left-0 w-[62%] rounded-full bg-ink" /><span className="absolute left-[62%] top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-ink shadow" /></div>
                <span className="font-mono text-[10px] text-ink">1.2×</span>
              </div>
            </div>
          </Floating>

          {/* 2 — AI conversation card */}
          <Floating from="right" depth={1} className="right-[0px] top-[40px]" rotate={6} floatClass="float-b">
            <div className="card w-[290px] rounded-[22px] p-4">
              <div className="flex items-center gap-2">
                <span className="grid size-6 place-items-center rounded-full bg-ink text-white"><Sparkles size={12} /></span>
                <span className="text-[13px] font-semibold">NotchAI</span>
                <span className="ml-auto font-mono text-[10px] text-mute">now</span>
              </div>
              <div className="mt-3 ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-canvas px-3 py-2 text-[12.5px] text-ink-2">{VOICE_QA[qa].q}</div>
              <TypedReply text={VOICE_QA[qa].a} active={booted} />
            </div>
          </Floating>

          {/* 3 — waveform / hold-to-talk */}
          <Floating from="left" depth={0.6} className="left-[60px] top-[560px]" rotate={-3} floatClass="float-c">
            <div className="card flex w-[300px] items-center gap-3 rounded-[24px] p-3 pr-4">
              <button
                onPointerDown={(e) => { e.preventDefault(); startTalk(); }}
                onPointerUp={endTalk}
                onPointerLeave={endTalk}
                onKeyDown={(e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); startTalk(); } }}
                onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") endTalk(); }}
                aria-pressed={talking}
                aria-label="Hold to talk to NotchAI (simulated)"
                className={`relative grid size-12 shrink-0 touch-none select-none place-items-center rounded-full text-white transition-all duration-300 ${talking ? "scale-110 bg-volt shadow-[0_0_0_8px_rgba(43,89,255,0.18)]" : "bg-ink hover:bg-volt"}`}
              >
                <Mic size={20} />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] font-semibold">{talking ? "Listening…" : "Hold to talk"}</span>
                  <span className="font-mono text-[10px] text-mute">{talking ? "LIVE" : "SIMULATED MIC"}</span>
                </div>
                <div className="mt-1.5 h-8 text-volt"><Waveform bars={28} level={talking ? 1 : booted ? 0.32 : 0} gap={2.5} seed={3} /></div>
              </div>
            </div>
          </Floating>

          {/* 4 — voice activity indicator */}
          <Floating from="top" depth={1.3} className="right-[150px] top-[300px]" rotate={-2} floatClass="float-c">
            <div className="glass flex items-center gap-2 rounded-full px-3 py-2 text-[12px] font-medium">
              <span className={`relative grid size-2.5 place-items-center ${talking ? "text-volt" : "text-mint"}`}>
                <span className="pulse-ring absolute inset-0 rounded-full" />
                <span className={`size-2.5 rounded-full ${talking ? "bg-volt" : "bg-[#22c55e]"}`} />
              </span>
              {talking ? "Voice detected" : "Mic ready"}
              <span className="flex h-3 items-end gap-[2px]">
                {[0.4, 0.8, 0.55, 1].map((h, i) => <span key={i} className={`w-[3px] rounded-full ${talking ? "bg-volt" : "bg-black/20"}`} style={{ height: `${h * 100}%` }} />)}
              </span>
            </div>
          </Floating>

          {/* 5 — creator mode indicator */}
          <Floating from="right" depth={0.7} className="right-[40px] top-[560px]" rotate={4} floatClass="float-a">
            <div className="card w-[230px] rounded-[20px] p-3.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[12px] font-semibold"><span className="blink size-2 rounded-full bg-[#ff3b47]" /> Creator mode</span>
                <span className="font-mono text-[10.5px] text-mute">REC 00:42</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                <Stat label="Eye contact" value="96%" />
                <Stat label="Pace" value="138 wpm" />
              </div>
            </div>
          </Floating>

          {/* 6 — productivity bits */}
          <Floating from="bottom" depth={1.2} className="left-[170px] top-[730px]" rotate={-4} floatClass="float-b">
            <div className="glass flex items-center gap-2.5 rounded-2xl px-3 py-2.5 text-[12px]">
              <span className="grid size-7 place-items-center rounded-lg bg-[#ffb02e]/15 text-[#c47a00]"><CalendarClock size={15} /></span>
              <div><p className="font-semibold leading-tight">Stand-up in 5 min</p><p className="text-mute">Notes ready in the notch</p></div>
            </div>
          </Floating>
          <Floating from="bottom" depth={1.4} className="right-[130px] top-[720px]" rotate={3} floatClass="float-c">
            <div className="card w-[200px] rounded-2xl p-3 text-[12px]">
              <p className="eyebrow mb-2">Action items</p>
              {["Send deck to Priya", "Record v2 demo"].map((t, i) => (
                <p key={t} className="flex items-center gap-2 py-0.5">
                  <span className={`grid size-4 place-items-center rounded-[5px] ${i === 0 ? "bg-volt text-white" : "border border-black/15"}`}>{i === 0 && <Check size={10} strokeWidth={3.5} />}</span>
                  <span className={i === 0 ? "text-mute line-through" : ""}>{t}</span>
                </p>
              ))}
            </div>
          </Floating>
          <div data-depth="1.6" className="pointer-events-none absolute left-[700px] top-[470px]">
            <div data-intro="card" data-from="bottom"><MousePointer2 className="size-7 -rotate-12 fill-ink text-white drop-shadow-[0_6px_10px_rgba(0,0,0,0.25)]" /></div>
          </div>

          {/* demo controls */}
          <div data-intro="controls" className="absolute bottom-[8px] left-1/2 flex -translate-x-1/2 items-center gap-3">
            <LayoutGroup id="hero-mode">
              <div role="tablist" aria-label="Notch demo mode" className="glass flex rounded-full p-1">
                {(["teleprompter", "assistant"] as Mode[]).map((m) => {
                  const active = expanded && !talking && mode === m;
                  return (
                    <button
                      key={m}
                      role="tab"
                      aria-selected={active}
                      onClick={() => { touch(); setExpanded(true); setMode(m); }}
                      className={`relative rounded-full px-4 py-2 text-[13px] font-medium transition-colors ${active ? "text-white" : "text-ink-2 hover:text-ink"}`}
                    >
                      {active && <motion.span layoutId="hero-pill" className="absolute inset-0 rounded-full bg-ink" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                      <span className="relative">{m === "teleprompter" ? "Teleprompter" : "AI Assistant"}</span>
                    </button>
                  );
                })}
              </div>
            </LayoutGroup>
            <span className="hidden text-[12px] text-mute sm:block">← try it · or click the notch</span>
          </div>
        </div>
      </div>
    </section>
  );
}

function Floating({
  children,
  className,
  depth,
  rotate,
  from,
  floatClass,
}: {
  children: React.ReactNode;
  className: string;
  depth: number;
  rotate: number;
  from: "left" | "right" | "top" | "bottom";
  floatClass: string;
}) {
  return (
    <div data-depth={depth} className={`absolute ${className}`} style={{ zIndex: Math.round(depth * 10) + 20 }}>
      <div data-intro="card" data-from={from}>
        <div className={floatClass}>
          <motion.div style={{ rotate }} whileHover={{ y: -10, scale: 1.03, rotate: rotate * 0.5 }} transition={{ type: "spring", stiffness: 300, damping: 20 }}>
            {children}
          </motion.div>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-canvas px-2.5 py-2">
      <p className="text-mute">{label}</p>
      <p className="mt-0.5 text-[14px] font-semibold tracking-tight">{value}</p>
    </div>
  );
}

function TypedReply({ text, active }: { text: string; active: boolean }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    setN(0);
    let i = 0;
    const id = setInterval(() => {
      i += 2;
      setN(i);
      if (i >= text.length) clearInterval(id);
    }, 24);
    return () => clearInterval(id);
  }, [text, active]);
  return (
    <p className={`mt-2 min-h-[58px] max-w-[92%] rounded-2xl rounded-bl-md bg-ink px-3 py-2 text-[12.5px] leading-[1.5] text-white ${active && n < text.length ? "caret" : ""}`}>
      {active ? text.slice(0, n) : " "}
    </p>
  );
}

/** What's on the laptop screen behind the notch: a calm "recording" setup. */
function HeroScreenContent() {
  return (
    <div className="absolute inset-0">
      {/* video call / recording window */}
      <div className="absolute left-1/2 top-[150px] h-[300px] w-[560px] -translate-x-1/2 overflow-hidden rounded-xl border border-white/70 bg-white/70 shadow-[0_20px_50px_-20px_rgba(20,40,120,0.45)] backdrop-blur">
        <div className="flex h-8 items-center gap-1.5 border-b border-black/5 px-3">
          <span className="size-2.5 rounded-full bg-black/10" /><span className="size-2.5 rounded-full bg-black/10" />
          <span className="ml-2 text-[11px] text-black/50">Studio — Recording</span>
          <span className="ml-auto flex items-center gap-1 text-[10px] font-semibold text-[#ff3b47]"><span className="blink size-1.5 rounded-full bg-[#ff3b47]" />REC</span>
        </div>
        <div className="relative h-[268px] bg-gradient-to-b from-[#26324f] to-[#0e1424]">
          <Presenter />
        </div>
      </div>
    </div>
  );
}

/** Abstract presenter silhouette (no stock photography). */
export function Presenter({ talking = true }: { talking?: boolean }) {
  return (
    <svg viewBox="0 0 560 268" className="absolute inset-0 h-full w-full" aria-hidden>
      <defs>
        <radialGradient id="pr-light" cx="50%" cy="20%" r="70%">
          <stop offset="0" stopColor="#5b7cff" stopOpacity=".55" />
          <stop offset="1" stopColor="#5b7cff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="pr-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e9ecf5" />
          <stop offset="1" stopColor="#aeb6cc" />
        </linearGradient>
      </defs>
      <rect width="560" height="268" fill="url(#pr-light)" />
      <rect x="40" y="40" width="70" height="110" rx="6" fill="#ffffff" opacity=".05" />
      <rect x="450" y="60" width="60" height="80" rx="30" fill="#ffffff" opacity=".04" />
      <path d="M150 268c8-62 60-96 130-96s122 34 130 96Z" fill="#1c2540" />
      <path d="M220 268c4-40 28-64 60-64s56 24 60 64Z" fill="#2b59ff" opacity=".85" />
      <circle cx="280" cy="118" r="46" fill="url(#pr-body)" />
      <path d="M234 110c2-30 22-46 46-46s44 16 46 46c-14-14-30-20-46-20s-32 6-46 20Z" fill="#1c2540" />
      <g fill="#1c2540">
        <circle cx="264" cy="120" r="3.2" />
        <circle cx="296" cy="120" r="3.2" />
      </g>
      <ellipse cx="280" cy="140" rx="8" ry={talking ? 4 : 1.5} fill="#1c2540">
        {talking && <animate attributeName="ry" values="1.5;4.5;2;5;1.5" dur="0.9s" repeatCount="indefinite" />}
      </ellipse>
    </svg>
  );
}
