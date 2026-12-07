"use client";

import { useRef, useState } from "react";
import { gsap } from "@/lib/gsap";
import { useIsoLayoutEffect } from "@/lib/hooks";
import { Desktop, Laptop } from "../Laptop";
import { Notch, type NotchState } from "../notch/Notch";

type Win = { x: number; y: number; w: number; h: number; r: number; title: string; kind: "browser" | "doc" | "chat" | "cal" | "term" | "sheet" | "ai" | "notes"; fly: [number, number] };

const WINDOWS: Win[] = [
  { x: 30, y: 60, w: 380, h: 250, r: -2, title: "Search — 14 tabs", kind: "browser", fly: [-900, -200] },
  { x: 470, y: 40, w: 400, h: 230, r: 2, title: "Q3 Launch Plan.docx", kind: "doc", fly: [900, -260] },
  { x: 250, y: 170, w: 330, h: 220, r: -1, title: "Team chat — #launch", kind: "chat", fly: [-200, 700] },
  { x: 600, y: 250, w: 290, h: 220, r: 3, title: "Calendar", kind: "cal", fly: [900, 300] },
  { x: 20, y: 300, w: 300, h: 190, r: 1.5, title: "Terminal", kind: "term", fly: [-900, 420] },
  { x: 360, y: 300, w: 320, h: 200, r: -2.5, title: "Budget.xlsx", kind: "sheet", fly: [300, 800] },
  { x: 140, y: 110, w: 260, h: 170, r: 4, title: "AI chat — new tab", kind: "ai", fly: [-600, -600] },
  { x: 660, y: 120, w: 220, h: 160, r: -4, title: "Sticky notes", kind: "notes", fly: [700, -700] },
];

export function Problem() {
  const root = useRef<HTMLElement>(null);
  const [notch, setNotch] = useState<NotchState>("idle");

  useIsoLayoutEffect(() => {
    const mm = gsap.matchMedia();
    mm.add(
        { motion: "(prefers-reduced-motion: no-preference)", reduce: "(prefers-reduced-motion: reduce)" },
        (c) => {
          const wins = gsap.utils.toArray<HTMLElement>("[data-win]");
          const counter = root.current!.querySelector<HTMLElement>("[data-counter]")!;
          if (c.conditions?.reduce) {
            gsap.set(wins, { autoAlpha: 0 });
            gsap.set("[data-after]", { autoAlpha: 1, y: 0 });
            gsap.set("[data-before]", { autoAlpha: 0.25 });
            counter.textContent = "0";
            setNotch("assistant");
            return;
          }
          const obj = { v: 47 };
          const tl = gsap.timeline({
            defaults: { ease: "power2.inOut" },
            scrollTrigger: {
              trigger: root.current,
              start: "top top",
              end: "+=170%",
              scrub: 0.8,
              pin: "[data-pin]",
              onUpdate: (st) => setNotch(st.progress > 0.62 ? "assistant" : st.progress > 0.45 ? "listening" : "idle"),
            },
          });
          // shake-in of clutter (subtle)
          tl.fromTo(wins, { scale: 0.96 }, { scale: 1, duration: 0.2, stagger: 0.02 }, 0);
          wins.forEach((w, i) => {
            const [fx, fy] = WINDOWS[i].fly;
            tl.to(w, { x: fx, y: fy, rotate: WINDOWS[i].r * 6, autoAlpha: 0, filter: "blur(6px)", duration: 0.55, ease: "power3.in" }, 0.15 + i * 0.05);
          });
          tl.to(obj, { v: 0, duration: 0.7, ease: "none", onUpdate: () => (counter.textContent = String(Math.round(obj.v))) }, 0.1)
            .to("[data-before]", { autoAlpha: 0.22, duration: 0.3 }, 0.55)
            .fromTo("[data-after]", { autoAlpha: 0, y: 40 }, { autoAlpha: 1, y: 0, duration: 0.35, stagger: 0.08 }, 0.6)
            .to("[data-spot]", { autoAlpha: 1, duration: 0.3 }, 0.55);
        },
        root
      );
    return () => mm.revert();
  }, []);

  return (
    <section ref={root} id="product" className="relative" aria-labelledby="problem-title">
      <div data-pin className="relative flex h-[100svh] min-h-[600px] flex-col items-center justify-center overflow-hidden px-5 pb-6 pt-24">
        <div className="grid-lines pointer-events-none absolute inset-0 opacity-60 [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]" />

        <div className="relative z-10 mx-auto max-w-[1100px] text-center">
          <p className="eyebrow">01 — The problem</p>
          <h2 id="problem-title" className="display mt-4 text-[clamp(40px,min(7vw,11vh),104px)]">
            <span data-before className="block">Stop switching windows.</span>
            <span data-after className="block text-volt-gradient">Start thinking.</span>
          </h2>
        </div>

        <div className="relative z-10 mt-6 w-full sm:mt-8" style={{ maxWidth: "min(880px, calc((100svh - 430px) * 1.56))" }}>
          <div data-spot className="pointer-events-none absolute left-1/2 top-0 h-40 w-[60%] -translate-x-1/2 rounded-full bg-volt/30 opacity-0 blur-[60px]" />
          <Laptop
            glow={notch !== "idle"}
            notch={<Notch state={notch} glow={notch !== "idle"} assistant={{ q: "Where did I leave the launch plan?", a: "In Q3 Launch Plan.docx — section 4 has the timeline you were editing at 11:20. Want the key dates here?" }} />}
          >
            <Desktop>
              {WINDOWS.map((w) => (
                <div
                  key={w.title}
                  data-win
                  className="absolute overflow-hidden rounded-lg border border-black/10 bg-white shadow-[0_18px_40px_-16px_rgba(10,20,60,0.45)]"
                  style={{ left: w.x, top: w.y, width: w.w, height: w.h, rotate: `${w.r}deg` }}
                >
                  <div className="flex h-7 items-center gap-1.5 border-b border-black/5 bg-[#f6f6f4] px-2.5">
                    <span className="text-[10.5px] font-medium text-black/60">{w.title}</span>
                    <span className="ml-auto flex gap-2 text-[10px] text-black/35">— ▢ ✕</span>
                  </div>
                  <WindowBody kind={w.kind} />
                </div>
              ))}
            </Desktop>
          </Laptop>
        </div>

        <div className="relative z-10 mt-6 flex flex-col items-center gap-3 sm:mt-8 sm:flex-row sm:gap-10">
          <div className="text-center sm:text-left">
            <p className="eyebrow">Context switches today</p>
            <p className="display mt-1 text-[40px] tabular-nums sm:text-[48px]" data-counter>47</p>
          </div>
          <p data-after className="max-w-[420px] text-center text-[18px] leading-relaxed text-ink-2 sm:text-left">
            Your ideas shouldn’t have to wait while you search for another application. NotchAI stays put — everything else can go.
          </p>
        </div>
      </div>
    </section>
  );
}

function Lines({ n, className = "bg-black/10" }: { n: number; className?: string }) {
  return (
    <div className="space-y-1.5">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className={`h-1.5 rounded-full ${className}`} style={{ width: `${55 + ((i * 37) % 45)}%` }} />
      ))}
    </div>
  );
}

function WindowBody({ kind }: { kind: Win["kind"] }) {
  switch (kind) {
    case "browser":
      return (
        <div className="p-2.5">
          <div className="flex gap-1">{Array.from({ length: 7 }).map((_, i) => <span key={i} className="h-4 flex-1 rounded-t bg-black/[0.06]" />)}</div>
          <div className="mt-2 h-5 rounded-full bg-black/[0.05]" />
          <div className="mt-3 grid grid-cols-3 gap-2">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-14 rounded bg-gradient-to-br from-[#dbe5ff] to-[#f0f4ff]" />)}</div>
        </div>
      );
    case "doc":
      return <div className="p-4"><div className="mb-3 h-3 w-1/2 rounded bg-black/70" /><Lines n={8} /></div>;
    case "chat":
      return (
        <div className="space-y-2 p-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-start gap-2">
              <span className="size-5 shrink-0 rounded-full" style={{ background: ["#ffb02e", "#2b59ff", "#16a34a", "#e11d48"][i] }} />
              <div className="flex-1"><Lines n={i % 2 ? 1 : 2} /></div>
            </div>
          ))}
        </div>
      );
    case "cal":
      return (
        <div className="grid grid-cols-5 gap-1 p-2.5">
          {Array.from({ length: 20 }).map((_, i) => <div key={i} className={`h-7 rounded ${[2, 6, 9, 13, 17].includes(i) ? "bg-volt/70" : [4, 11].includes(i) ? "bg-[#ffb02e]/70" : "bg-black/[0.04]"}`} />)}
        </div>
      );
    case "term":
      return (
        <div className="h-full bg-[#0d1117] p-3 font-mono text-[9.5px] leading-[1.6] text-[#7ee787]">
          <p>$ npm run build</p><p className="text-white/50">compiling 214 modules…</p><p className="text-[#ffa657]">warn: 3 deprecations</p><p>✓ done in 8.2s</p><p>$ git status</p>
        </div>
      );
    case "sheet":
      return (
        <div className="grid grid-cols-5 gap-px bg-black/5 p-px">
          {Array.from({ length: 30 }).map((_, i) => <div key={i} className={`h-5 bg-white ${i % 5 === 0 ? "bg-[#f3f6ff]" : ""}`} />)}
        </div>
      );
    case "ai":
      return <div className="space-y-2 p-3"><div className="ml-auto h-5 w-2/3 rounded-lg bg-black/[0.06]" /><Lines n={4} className="bg-black/10" /></div>;
    case "notes":
      return <div className="h-full bg-[#fff6c9] p-3"><Lines n={5} className="bg-black/15" /></div>;
  }
}
