"use client";

import { motion } from "framer-motion";
import { Activity, AppWindow, Clapperboard, CloudSun, FileUp, Image as ImageIcon, LayoutGrid, Mic, Music2, ScanText, ShieldOff, Sparkles, Timer } from "lucide-react";
import { useRef } from "react";
import { gsap } from "@/lib/gsap";
import { useIsoLayoutEffect } from "@/lib/hooks";

const FEATURES = [
  { icon: Activity, title: "System monitor", line: "Live CPU, memory and GPU usage right under your camera, with a history graph and colour that warns you before things get hot.", tag: "New", big: true },
  { icon: AppWindow, title: "macOS-style dock", line: "Flip one switch and the Windows taskbar tucks away. A floating dock with magnifying icons shows your pinned and running apps. Switch it off and your taskbar returns exactly as it was.", tag: "New", big: true },
  { icon: Clapperboard, title: "Smart screen recording", line: "Record your screen and get a polished demo without editing. The camera follows your pointer and eases in on what you click, type or scroll, with a cursor highlight and up to 4K. Your untouched original is always saved too.", tag: "New", big: true },
  { icon: ImageIcon, title: "Wallpapers", line: "Pick a wallpaper from the notch. It becomes your desktop, and the notch recolours itself to match.", tag: "New" },
  { icon: LayoutGrid, title: "A board of tiles", line: "Swipe through weather, timer, reminders, to-dos, clipboard history, calculator, colour picker, QR codes and more. Build your own tile too." },
  { icon: Sparkles, title: "Luma, your AI copilot", line: "Chat, voice and screen context. Say “Hey Luma”, or bring your own Claude, OpenAI, Gemini or local model." },
  { icon: FileUp, title: "NotchDrop", line: "Drop a file on the notch to convert, compress, OCR, remove backgrounds, zip, summarise, translate or transcribe it." },
  { icon: ScanText, title: "Capture tools", line: "Screenshots, grab text from anywhere on screen, and search everything you’ve captured." },
  { icon: Mic, title: "Voice-follow teleprompter", line: "Your script scrolls as you speak, tolerant of ad-libs and skipped lines." },
  { icon: Music2, title: "Now playing and calendar", line: "Control Spotify and browser media, and see your next meeting without opening anything." },
  { icon: CloudSun, title: "Weather and time", line: "Forecast, a world clock, timers and a focus coffee switch, always one hover away." },
  { icon: ShieldOff, title: "Invisible on screen share", line: "The notch is excluded from recordings and screen shares, so your audience never sees it." },
  { icon: Timer, title: "Reminders and to-dos", line: "Quick capture with your voice, and gentle nudges when it’s time." },
];

export function Features() {
  const root = useRef<HTMLElement>(null);

  useIsoLayoutEffect(() => {
    const mm = gsap.matchMedia();
    mm.add(
      "(prefers-reduced-motion: no-preference)",
      () => {
        gsap.fromTo("[data-feat]", { y: 50, opacity: 0 }, { y: 0, opacity: 1, duration: 1, ease: "expo.out", stagger: 0.06, scrollTrigger: { trigger: "[data-feat-grid]", start: "top 82%" } });
      },
      root
    );
    return () => mm.revert();
  }, []);

  return (
    <section ref={root} id="tiles" className="relative px-5 py-28 sm:py-40" aria-labelledby="feat-title">
      <div className="mx-auto max-w-[1240px]">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div>
            <p className="eyebrow">06 — And so much more</p>
            <h2 id="feat-title" className="display mt-4 text-[clamp(42px,6vw,92px)]">One notch.<br /><span className="text-chrome">A whole toolkit.</span></h2>
          </div>
          <p className="max-w-[400px] text-[17px] leading-relaxed text-mute">NotchAI keeps growing. Here is what lives behind the notch today.</p>
        </div>

        <div data-feat-grid className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <motion.article
              key={f.title}
              data-feat
              whileHover={{ y: -5 }}
              transition={{ type: "spring", stiffness: 300, damping: 24 }}
              className={`card relative flex flex-col rounded-[24px] p-6 ${f.big ? "sm:col-span-2" : ""}`}
            >
              <div className="flex items-center justify-between">
                <f.icon className="size-6 text-volt" strokeWidth={1.8} />
                {f.tag && <span className="chip !py-0.5 text-[11px] font-medium text-volt">{f.tag}</span>}
              </div>
              <h3 className="display mt-5 text-[26px] leading-none">{f.title}</h3>
              <p className="mt-3 text-[14.5px] leading-relaxed text-mute">{f.line}</p>
            </motion.article>
          ))}
        </div>
      </div>
    </section>
  );
}
