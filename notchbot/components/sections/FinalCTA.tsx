"use client";

import { ArrowRight } from "lucide-react";
import { useRef, useState } from "react";
import { gsap } from "@/lib/gsap";
import { useIsoLayoutEffect } from "@/lib/hooks";
import { Desktop, Laptop } from "../Laptop";
import { Notch, type NotchState } from "../notch/Notch";
import { useSite } from "../Providers";
import { WindowsMark } from "../ui/Icons";
import { Magnetic } from "../ui/Magnetic";

export function FinalCTA() {
  const { run, scrollTo } = useSite();
  const root = useRef<HTMLElement>(null);
  const [state, setState] = useState<NotchState>("idle");

  useIsoLayoutEffect(() => {
    const mm = gsap.matchMedia();
    mm.add(
      { motion: "(prefers-reduced-motion: no-preference)", reduce: "(prefers-reduced-motion: reduce)" },
      (c) => {
        if (c.conditions?.reduce) {
          setState("listening");
          return;
        }
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: root.current,
            start: "top 70%",
            end: "center center",
            scrub: 1,
            onUpdate: (s) => setState(s.progress > 0.8 ? "listening" : "idle"),
          },
        });
        tl.fromTo("[data-cta-word]", { yPercent: 100 }, { yPercent: 0, stagger: 0.06, ease: "power3.out" }, 0)
          .fromTo("[data-cta-laptop]", { y: 160, scale: 0.85, rotateX: 18 }, { y: 0, scale: 1, rotateX: 0, ease: "power2.out" }, 0)
          .fromTo("[data-cta-glow]", { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, ease: "none" }, 0.2);
      },
      root
    );
    return () => mm.revert();
  }, []);

  const words = ["Your", "laptop", "is", "ready", "for", "an", "upgrade."];

  return (
    <section ref={root} id="download" className="relative overflow-hidden px-5 pb-10 pt-28 sm:pt-40" aria-labelledby="cta-title">
      <div className="pointer-events-none absolute inset-0">
        <div className="dots dots-fade absolute inset-0" />
        <div data-cta-glow className="absolute left-1/2 top-[52%] h-[700px] w-[700px] -translate-x-1/2 -translate-y-1/2 rounded-full">
          <div className="aurora absolute inset-0 rounded-full bg-[conic-gradient(from_90deg,rgba(43,89,255,0.35),rgba(92,200,255,0.3),rgba(126,240,196,0.25),rgba(43,89,255,0.35))] blur-[90px]" />
        </div>
      </div>

      <div className="relative mx-auto max-w-[1240px] text-center">
        <p className="eyebrow">08 — Get NotchAI</p>
        <h2 id="cta-title" className="display mx-auto mt-5 max-w-[1100px] text-[clamp(48px,8.4vw,136px)]">
          {words.map((w, i) => (
            <span key={i} className="mr-[0.22em] overflow-hidden pb-[0.08em] align-top last:mr-0" style={{ display: "inline-block" }}>
              <span data-cta-word className={`inline-block ${i >= 5 ? "text-volt-gradient" : ""}`}>{w}</span>
            </span>
          ))}
        </h2>
        <p className="mx-auto mt-6 max-w-[440px] text-[19px] leading-relaxed text-mute">Meet the little AI companion that changes how you work.</p>
        <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Magnetic>
            <button onClick={() => run("download")} className="btn btn-volt group h-14 pl-6 pr-2 text-[16px]">
              <WindowsMark className="size-4" /> Download NotchAI for Windows
              <span className="grid size-10 place-items-center rounded-full bg-white/15 transition-transform duration-500 group-hover:translate-x-0.5"><ArrowRight size={18} /></span>
            </button>
          </Magnetic>
          <Magnetic>
            <button onClick={() => scrollTo("#how-it-works")} className="btn btn-ghost h-14 px-6 text-[16px]">See how it works</button>
          </Magnetic>
        </div>
      </div>

      <div className="relative mx-auto mt-16 max-w-[860px]" style={{ perspective: 1400 }}>
        <div data-cta-laptop>
          <Laptop glow notch={<Notch state={state} glow />}>
            <Desktop>
              <div className="absolute inset-0 grid place-items-center pb-10">
                <p className="display text-[64px] text-white/90 drop-shadow-[0_4px_30px_rgba(43,89,255,0.5)]">Hello.</p>
              </div>
            </Desktop>
          </Laptop>
        </div>
      </div>
    </section>
  );
}
