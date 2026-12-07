"use client";

import { motion } from "framer-motion";
import { Briefcase, Code2, GraduationCap, Rocket, Video } from "lucide-react";
import { useRef } from "react";
import { gsap } from "@/lib/gsap";
import { useIsoLayoutEffect } from "@/lib/hooks";

const CASES = [
  { icon: Video, who: "Content creators", line: "Record in one take. Your script lives under the lens and follows your voice.", collapsed: "● REC", open: "Line 12 of 40 · pace 138 wpm", span: "md:col-span-3 md:row-span-2", big: true },
  { icon: Code2, who: "Developers", line: "Ask about an error or an API without leaving your editor.", collapsed: "Copilot", open: "“Explain this regex?” → matches ISO dates", span: "md:col-span-3" },
  { icon: GraduationCap, who: "Students", line: "Quick explanations and voice notes while you study.", collapsed: "Notes", open: "Lecture 4 · 3 key ideas saved", span: "md:col-span-1 lg:col-span-1" },
  { icon: Briefcase, who: "Professionals", line: "Meeting context and next steps at a glance.", collapsed: "3:00", open: "Client call in 5 min · brief ready", span: "md:col-span-1 lg:col-span-1" },
  { icon: Rocket, who: "Entrepreneurs", line: "Rehearse the pitch, then deliver it looking investors in the eye.", collapsed: "Pitch", open: "Slide 6 · 2:40 remaining", span: "md:col-span-1 lg:col-span-1" },
];

export function Workflow() {
  const root = useRef<HTMLElement>(null);

  useIsoLayoutEffect(() => {
    const mm = gsap.matchMedia();
    mm.add(
      "(prefers-reduced-motion: no-preference)",
      () => {
        gsap.fromTo("[data-tile]", { y: 60, opacity: 0 }, { y: 0, opacity: 1, duration: 1.1, ease: "expo.out", stagger: 0.08, scrollTrigger: { trigger: "[data-grid]", start: "top 80%" } });
      },
      root
    );
    return () => mm.revert();
  }, []);

  const spot = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--x", `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty("--y", `${e.clientY - r.top}px`);
  };

  return (
    <section ref={root} className="relative px-5 py-28 sm:py-40" aria-labelledby="wf-title">
      <div className="mx-auto max-w-[1240px]">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div>
            <p className="eyebrow">06 — Built for your workflow</p>
            <h2 id="wf-title" className="display mt-4 text-[clamp(42px,6vw,92px)]">Fits into the way<br /><span className="text-chrome">you work.</span></h2>
          </div>
          <p className="max-w-[380px] text-[17px] leading-relaxed text-mute">Hover a card — each notch opens to show how it helps that kind of day.</p>
        </div>

        <div data-grid className="mt-14 grid gap-4 md:grid-cols-6 md:grid-rows-[auto_auto]">
          {CASES.map((c, k) => (
            <motion.article
              key={c.who}
              data-tile
              onPointerMove={spot}
              whileHover={{ y: -6 }}
              transition={{ type: "spring", stiffness: 300, damping: 24 }}
              tabIndex={0}
              className={`group card relative flex min-h-[260px] flex-col overflow-hidden rounded-[28px] p-6 outline-none ${k < 2 ? "md:col-span-3" : "md:col-span-2"} ${c.big ? "md:min-h-[340px]" : ""}`}
            >
              <div className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-500 group-hover:opacity-100 [background:radial-gradient(320px_circle_at_var(--x)_var(--y),rgba(43,89,255,0.10),transparent_60%)]" />
              <div className="dots pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-700 group-hover:opacity-40" />

              {/* mini screen-top with notch that opens on hover/focus */}
              <div className="relative -mx-6 -mt-6 mb-8 h-[92px] border-b border-black/5 bg-gradient-to-b from-[#eef1f8] to-transparent">
                <div className="absolute inset-x-0 top-0 h-2.5 bg-ink" />
                <div className="notch-shell absolute left-1/2 top-2.5 flex h-8 w-[120px] -translate-x-1/2 items-center justify-center overflow-hidden rounded-b-[16px] px-4 transition-all duration-500 ease-[cubic-bezier(.34,1.56,.64,1)] group-hover:h-[52px] group-hover:w-[min(88%,360px)] group-hover:rounded-b-[22px] group-focus-visible:h-[52px] group-focus-visible:w-[min(88%,360px)]">
                  <span className="absolute text-[11px] font-medium text-white/70 transition-all duration-300 group-hover:-translate-y-3 group-hover:opacity-0 group-focus-visible:opacity-0">{c.collapsed}</span>
                  <span className="translate-y-3 whitespace-nowrap pt-2 text-[12.5px] text-white opacity-0 transition-all delay-150 duration-300 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100">{c.open}</span>
                </div>
              </div>

              <c.icon className="relative size-6 text-volt" strokeWidth={1.8} />
              <h3 className="display relative mt-4 text-[34px] leading-none">{c.who}</h3>
              <p className="relative mt-3 max-w-[360px] text-[15px] leading-relaxed text-mute">{c.line}</p>
              {c.big && (
                <div className="relative mt-auto flex flex-wrap gap-2 pt-8">
                  {["Teleprompter", "Creator mode", "Speaking feedback"].map((t) => <span key={t} className="chip">{t}</span>)}
                </div>
              )}
            </motion.article>
          ))}
        </div>
      </div>
    </section>
  );
}
