"use client";

import { Check, Mic, Sparkles } from "lucide-react";
import { useRef, useState } from "react";
import { gsap } from "@/lib/gsap";
import { useFitScale, useIsoLayoutEffect } from "@/lib/hooks";
import { Notch, type NotchState } from "../notch/Notch";
import { Waveform } from "../ui/Waveform";

const MODES: { n: string; title: string; state: NotchState; body: string; points: string[]; tint: string }[] = [
  { n: "01", title: "Creator Mode", state: "creator", body: "Record while you read. Live feedback on pace, pauses and eye contact keeps every take sharp.", points: ["Speaking-pace meter", "Pause detection", "Eye-contact cue"], tint: "#ff3b47" },
  { n: "02", title: "AI Copilot", state: "copilot", body: "Stuck on a sentence, a bug or a plan? Ask about what you’re working on and get suggestions without leaving it.", points: ["Writing help", "Explanations", "Idea generation"], tint: "#2bd4a0" },
  { n: "03", title: "Meeting Intelligence", state: "meeting", body: "With everyone’s permission, NotchAI captures what matters and hands you summaries and action items.", points: ["Consent-first capture", "Summaries", "Action items"], tint: "#2b59ff" },
  { n: "04", title: "Voice Assistant", state: "listening", body: "Talk naturally. Ask a question, set the next step, or think out loud — answers appear in the notch.", points: ["Push-to-talk or wake", "Concise answers", "Voice-reactive UI"], tint: "#5cc8ff" },
  { n: "05", title: "Quick Notes", state: "notes", body: "Catch a thought the second it arrives. One shortcut, type or speak, and it’s saved — no app to open.", points: ["Global shortcut", "Voice-to-note", "Search later"], tint: "#ffb02e" },
];

export function Modes() {
  const root = useRef<HTMLElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const { ref: notchFit, scale } = useFitScale<HTMLDivElement>(760, 1);

  useIsoLayoutEffect(() => {
    const mm = gsap.matchMedia();
    mm.add(
      "(min-width: 1024px) and (prefers-reduced-motion: no-preference)",
      () => {
        const el = track.current!;
        const dist = () => el.scrollWidth - window.innerWidth;
        gsap.to(el, {
          x: () => -dist(),
          ease: "none",
          scrollTrigger: {
            trigger: root.current,
            start: "top top",
            end: () => `+=${dist() * 1.15}`,
            pin: "[data-pin]",
            scrub: 0.6,
            invalidateOnRefresh: true,
            onUpdate: (s) => setI(Math.round(s.progress * (MODES.length - 1))),
          },
        });
        // panels inside the track: subtle depth as they pass
        gsap.utils.toArray<HTMLElement>("[data-panel-visual]").forEach((v) => {
          gsap.fromTo(v, { rotate: 4, scale: 0.92 }, {
            rotate: -2, scale: 1, ease: "none",
            scrollTrigger: { trigger: root.current, start: "top top", end: () => `+=${dist() * 1.15}`, scrub: true },
          });
        });
      },
      root
    );
    return () => mm.revert();
  }, []);

  const m = MODES[i];

  return (
    <section ref={root} className="relative bg-ink text-white" aria-labelledby="modes-title">
      <div data-pin className="relative overflow-hidden lg:h-[100svh]">
        <div className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:radial-gradient(white_1px,transparent_1.2px)] [background-size:18px_18px]" />
        <div className="pointer-events-none absolute left-1/2 top-0 h-[420px] w-[900px] -translate-x-1/2 rounded-full opacity-40 blur-[120px] transition-colors duration-700" style={{ background: m.tint }} />

        {/* header + central notch (desktop) */}
        <div className="relative z-10 flex flex-col items-center px-5 pt-24 lg:pt-[84px]">
          
          <div ref={notchFit} className="relative hidden w-full max-w-[760px] justify-center lg:flex" style={{ height: 120 * scale }}>
            <div className="absolute left-1/2 top-0 origin-top" style={{ transform: `translateX(-50%) scale(${scale})` }}>
              <Notch state={m.state} glow />
            </div>
          </div>
          <p className="eyebrow mt-2 !text-white/45 lg:mt-0">05 — Modes</p>
          <h2 id="modes-title" className="display mt-2 text-center text-[clamp(38px,min(5vw,7.5vh),72px)]">
            One notch. <span className="text-white/35">Many possibilities.</span>
          </h2>
          <div className="mt-4 hidden items-center gap-2 lg:flex" aria-hidden>
            {MODES.map((x, k) => (
              <span key={x.n} className={`h-1 rounded-full transition-all duration-500 ${k === i ? "w-10 bg-white" : "w-4 bg-white/25"}`} />
            ))}
          </div>
        </div>

        {/* horizontal track */}
        <div ref={track} className="relative z-10 mt-10 flex flex-col gap-6 px-5 pb-24 lg:mt-6 lg:w-max lg:flex-row lg:gap-10 lg:px-[10vw] lg:pb-0">
          {MODES.map((x, k) => (
            <article
              key={x.n}
              className={`grid w-full items-center gap-8 rounded-[32px] border border-white/10 bg-white/[0.04] p-6 transition-opacity duration-500 sm:p-8 lg:w-[min(1000px,78vw)] lg:grid-cols-[1fr_1.1fr] lg:p-10 ${k === i ? "lg:opacity-100" : "lg:opacity-40"}`}
            >
              <div>
                <div className="flex items-baseline gap-4">
                  <span className="display text-[72px] text-transparent [-webkit-text-stroke:1.5px_rgba(255,255,255,0.35)] lg:text-[96px]">{x.n}</span>
                  <span className="size-2.5 rounded-full" style={{ background: x.tint, boxShadow: `0 0 18px ${x.tint}` }} />
                </div>
                <h3 className="display mt-2 text-[40px] lg:text-[52px]">{x.title}</h3>
                <p className="mt-4 max-w-[420px] text-[16px] leading-relaxed text-white/60">{x.body}</p>
                <ul className="mt-6 flex flex-wrap gap-2">
                  {x.points.map((p) => (
                    <li key={p} className="rounded-full border border-white/15 px-3 py-1.5 text-[13px] text-white/75">{p}</li>
                  ))}
                </ul>
              </div>
              <div data-panel-visual className="relative h-[280px] lg:h-[min(320px,34vh)]">
                <ModeVisual k={k} tint={x.tint} />
              </div>
              <div className="flex justify-center lg:hidden">
                <MobileNotch state={x.state} />
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function MobileNotch({ state }: { state: NotchState }) {
  const { ref, scale } = useFitScale<HTMLDivElement>(480);
  return (
    <div ref={ref} className="relative w-full" style={{ height: 150 * scale }}>
      <div className="absolute left-1/2 top-0 origin-top" style={{ transform: `translateX(-50%) scale(${scale})` }}>
        <Notch state={state} />
      </div>
    </div>
  );
}

function ModeVisual({ k, tint }: { k: number; tint: string }) {
  if (k === 0)
    return (
      <div className="absolute inset-0 overflow-hidden rounded-3xl bg-gradient-to-b from-[#26324f] to-[#0e1424]">
        {/* viewfinder brackets */}
        {["left-4 top-4 border-l-2 border-t-2", "right-4 top-4 border-r-2 border-t-2", "left-4 bottom-4 border-l-2 border-b-2", "right-4 bottom-4 border-r-2 border-b-2"].map((c) => (
          <span key={c} className={`absolute size-7 rounded-sm border-white/70 ${c}`} />
        ))}
        <span className="absolute left-6 top-6 flex items-center gap-1.5 font-mono text-[11px]"><span className="blink size-2 rounded-full bg-[#ff3b47]" />REC 02:14</span>
        <svg viewBox="0 0 400 120" className="absolute inset-x-6 bottom-10 h-28 w-[calc(100%-3rem)]" aria-hidden>
          <defs><linearGradient id="pace" x1="0" x2="1"><stop offset="0" stopColor={tint} stopOpacity=".2" /><stop offset="1" stopColor={tint} /></linearGradient></defs>
          <path d="M0 80 C 40 60, 60 90, 100 70 S 160 40, 200 60 S 260 85, 300 55 S 360 45, 400 50" fill="none" stroke="url(#pace)" strokeWidth="3" />
          <line x1="0" x2="400" y1="60" y2="60" stroke="white" strokeOpacity=".15" strokeDasharray="4 6" />
          <text x="0" y="112" fill="white" fillOpacity=".45" fontSize="11" fontFamily="monospace">PACE · TARGET 140 WPM</text>
        </svg>
        <div className="absolute right-6 top-6 rounded-full bg-white/10 px-3 py-1 text-[12px] backdrop-blur">Eye contact 96%</div>
      </div>
    );
  if (k === 1)
    return (
      <div className="absolute inset-0 overflow-hidden rounded-3xl border border-white/10 bg-[#0f1115] p-6 font-mono text-[13px] leading-7">
        <p className="text-white/35">// checkout.ts</p>
        <p><span className="text-[#ff7b72]">export function</span> <span className="text-[#d2a8ff]">applyDiscount</span>(cart, code) {"{"}</p>
        <p className="pl-5 text-white/80">const rule = rules.get(code);</p>
        <p className="pl-5 text-white/30">if (!rule) return cart; <span className="rounded bg-[#2bd4a0]/15 px-1 text-[#2bd4a0]">⇥ suggested</span></p>
        <p className="pl-5 text-white/30">return {"{"} ...cart, total: cart.total * (1 - rule.pct) {"}"};</p>
        <p>{"}"}</p>
        <div className="absolute bottom-5 left-6 right-6 flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 font-sans text-[13px] text-white/75">
          <Sparkles size={14} style={{ color: tint }} /> Guard against unknown codes before applying the rule.
        </div>
      </div>
    );
  if (k === 2)
    return (
      <div className="absolute inset-0 grid grid-rows-[auto_1fr] gap-4 rounded-3xl border border-white/10 bg-white/[0.03] p-6">
        <div className="flex -space-x-2">
          {["#ffb02e", "#2b59ff", "#2bd4a0", "#ff3b47"].map((c, i) => (
            <span key={c} className="grid size-10 place-items-center rounded-full border-2 border-ink text-[12px] font-semibold text-ink" style={{ background: c }}>{"APMR"[i]}</span>
          ))}
          <span className="ml-4 self-center pl-3 font-mono text-[11px] text-white/50">● Captured with consent</span>
        </div>
        <div className="space-y-2.5">
          <p className="eyebrow !text-white/40">Action items</p>
          {["Priya — revised pricing by Friday", "Arjun — owns launch checklist", "Team — ship v2 on the 14th"].map((t) => (
            <p key={t} className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5 text-[14px]">
              <span className="grid size-5 place-items-center rounded-md" style={{ background: tint }}><Check size={12} strokeWidth={3} /></span>{t}
            </p>
          ))}
        </div>
      </div>
    );
  if (k === 3)
    return (
      <div className="absolute inset-0 grid place-items-center rounded-3xl border border-white/10 bg-white/[0.03]">
        {[1, 2, 3].map((r) => (
          <span key={r} className="absolute rounded-full border border-white/10" style={{ width: 90 + r * 70, height: 90 + r * 70 }} />
        ))}
        <span className="relative grid size-24 place-items-center rounded-full text-ink" style={{ background: tint, boxShadow: `0 0 60px ${tint}` }}>
          <Mic size={30} />
        </span>
        <div className="absolute bottom-8 h-10 w-[70%]" style={{ color: tint }}><Waveform bars={36} level={0.85} gap={3} seed={11} /></div>
      </div>
    );
  return (
    <div className="absolute inset-0">
      {[
        { r: -8, x: "6%", y: "8%", c: "#ffe58a", t: "Pin notch per-app" },
        { r: 5, x: "40%", y: "4%", c: "#bfe7ff", t: "Ask Priya re: pricing tiers" },
        { r: -3, x: "18%", y: "44%", c: "#c9f5df", t: "Video idea: ‘one week, no Alt-Tab’" },
        { r: 7, x: "52%", y: "40%", c: "#ffd2c2", t: "Book dentist — Thu" },
      ].map((n) => (
        <div key={n.t} className="absolute w-[46%] rounded-xl p-4 text-[15px] font-medium leading-snug text-ink shadow-[0_20px_40px_-16px_rgba(0,0,0,0.6)]" style={{ left: n.x, top: n.y, rotate: `${n.r}deg`, background: n.c }}>
          {n.t}
          <p className="mt-6 font-mono text-[10px] text-black/40">Ctrl + Shift + N</p>
        </div>
      ))}
    </div>
  );
}
