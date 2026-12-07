"use client";

import { motion } from "framer-motion";
import { useRef, useState } from "react";
import { gsap, ScrollTrigger } from "@/lib/gsap";
import { useIsoLayoutEffect } from "@/lib/hooks";
import { Desktop, Laptop } from "../Laptop";
import { Notch, NOTCH_DIMS, type NotchState } from "../notch/Notch";

const STEPS: { state: NotchState; label: string; note: string }[] = [
  { state: "idle", label: "Collapsed", note: "Quietly waits around your webcam. Glance up — it’s there." },
  { state: "teleprompter", label: "Teleprompter", note: "Your script, right under the lens, following your voice." },
  { state: "assistant", label: "AI conversation", note: "Ask anything. Concise answers appear where you’re already looking." },
  { state: "listening", label: "Voice listening", note: "Speak naturally. A live waveform shows it’s listening — only when you say so." },
  { state: "meeting", label: "Meeting assistant", note: "Action items and context, captured with everyone’s permission." },
];

export function States() {
  const root = useRef<HTMLElement>(null);
  const st = useRef<ScrollTrigger | null>(null);
  const [i, setI] = useState(0);
  const bars = useRef<(HTMLSpanElement | null)[]>([]);

  useIsoLayoutEffect(() => {
    const mm = gsap.matchMedia();
    mm.add(
      "(prefers-reduced-motion: no-preference)",
      () => {
        st.current = ScrollTrigger.create({
          trigger: root.current,
          start: "top top",
          end: "+=320%",
          pin: "[data-pin]",
          scrub: true,
          onUpdate: (s) => {
            bars.current.forEach((b, k) => b && (b.style.transform = `scaleX(${Math.max(0, Math.min(1, s.progress * STEPS.length - k))})`));
            setI(Math.min(STEPS.length - 1, Math.floor(s.progress * STEPS.length * 0.999)));
          },
        });
        gsap.fromTo("[data-states-laptop]", { scale: 0.9, y: 40 }, { scale: 1, y: 0, ease: "none", scrollTrigger: { trigger: root.current, start: "top 80%", end: "top top", scrub: true } });
        return () => (st.current = null);
      },
      root
    );
    return () => mm.revert();
  }, []);

  const jump = (k: number) => {
    const s = st.current;
    if (!s) return setI(k);
    const y = s.start + ((k + 0.5) / STEPS.length) * (s.end - s.start);
    window.scrollTo({ top: y, behavior: "smooth" });
  };

  const d = NOTCH_DIMS[STEPS[i].state];

  return (
    <section ref={root} id="how-it-works" className="relative" aria-labelledby="states-title">
      <div data-pin className="relative flex h-[100svh] min-h-[600px] flex-col items-center justify-center overflow-hidden px-5 pb-6 pt-24">
        <div className="dots pointer-events-none absolute inset-0 opacity-50 [mask-image:radial-gradient(ellipse_at_50%_40%,black,transparent_70%)]" />
        <div className="relative z-10 text-center">
          <p className="eyebrow">02 — Introducing NotchAI</p>
          <h2 id="states-title" className="display mt-4 text-[clamp(38px,min(6vw,9vh),92px)]">
            Small notch. <span className="text-chrome">Limitless possibilities.</span>
          </h2>
        </div>

        <div className="relative z-10 mt-6 grid w-full max-w-[1240px] items-center gap-6 lg:mt-8 lg:grid-cols-[1fr_260px]">
          <div data-states-laptop className="relative mx-auto w-full" style={{ maxWidth: "min(900px, calc((100svh - 330px) * 1.56))" }}>
            <Laptop glow={i > 0} notch={<Notch state={STEPS[i].state} glow={i > 0} />}>
              <Desktop>
                <div className="absolute bottom-16 left-8 font-mono text-[11px] text-black/45">
                  notch.size = <motion.span key={d.w} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="text-volt">{d.w}×{d.h}</motion.span>
                </div>
              </Desktop>
            </Laptop>
          </div>

          <ol className="flex gap-2 overflow-x-auto pb-1 no-scrollbar lg:flex-col lg:gap-1 lg:overflow-visible" aria-label="Notch states">
            {STEPS.map((s, k) => {
              const active = k === i;
              return (
                <li key={s.state} className="shrink-0 lg:shrink">
                  <button
                    onClick={() => jump(k)}
                    aria-current={active ? "step" : undefined}
                    className={`relative w-full rounded-2xl px-4 py-3 text-left transition-all duration-500 ${active ? "card" : "opacity-55 hover:opacity-100"}`}
                  >
                    <span className="flex items-center gap-3">
                      <span className="font-mono text-[11px] text-mute">0{k + 1}</span>
                      <span className="text-[15px] font-semibold tracking-tight">{s.label}</span>
                    </span>
                    <span className={`mt-1 hidden text-[13px] leading-snug text-mute lg:block ${active ? "" : "lg:hidden"}`}>{s.note}</span>
                    <span className="absolute inset-x-4 bottom-1.5 hidden h-[2px] overflow-hidden rounded-full bg-black/5 lg:block">
                      <span ref={(el) => { bars.current[k] = el; }} className="block h-full origin-left bg-volt" style={{ transform: "scaleX(0)" }} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
        <p className="relative z-10 mt-5 max-w-md text-center text-[15px] text-mute lg:hidden">{STEPS[i].note}</p>
      </div>
    </section>
  );
}
