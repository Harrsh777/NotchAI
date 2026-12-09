"use client";

import { motion } from "framer-motion";
import { Activity, AppWindow, Clapperboard, ClipboardList, CloudSun, Coffee, FileUp, Image as ImageIcon, Keyboard, LayoutGrid, Layers, Link2, Mail, Mic, Music2, Palette, PawPrint, ScanText, Search, ShieldOff, Sparkles, Sunrise, Timer } from "lucide-react";
import { useRef } from "react";
import { gsap } from "@/lib/gsap";
import { useIsoLayoutEffect } from "@/lib/hooks";

const FEATURES = [
  { icon: Clapperboard, title: "Smart screen recording", line: "Record your screen and get a polished demo without editing. The camera follows your pointer and eases in on what you click or type, with a cursor highlight and quality up to 4K. Your untouched original is always saved too.", tag: "New", big: true },
  { icon: Mail, title: "Mailbox: send and triage", line: "Connect Gmail, Outlook, Yahoo, iCloud or any SMTP/IMAP account with an app password. Send mail with attachments right from the notch, and see the emails that matter, sorted into needs a reply, deadlines, meetings, money and security. Sorting runs on your PC; AI refinement is optional. Passwords stay encrypted on your device.", tag: "New", big: true },
  { icon: AppWindow, title: "macOS-style dock", line: "Flip one switch and the Windows taskbar tucks away. A floating dock shows exactly the apps you pinned, with magnifying icons, readable names, adjustable size and animated styles like snow. Switch it off and your taskbar returns exactly as it was.", tag: "New", big: true },
  { icon: Activity, title: "System monitor", line: "Live CPU, memory and GPU usage under your camera, with a history graph and colour that warns you before things get hot.", tag: "New", big: true },
  { icon: Sparkles, title: "Luma, your AI copilot", line: "A big ask bar on the home screen, plus chat, voice and screen context. Say “Hey Luma”, or bring your own Claude, OpenAI, Gemini or local model.", big: true },
  { icon: Link2, title: "Shareable links", line: "Send a file as a short link, with an expiry and an optional password. Revoke it any time.", tag: "New" },
  { icon: Sunrise, title: "Morning hello", line: "Open your laptop in the morning and the notch writes out a friendly hello, with the date.", tag: "New" },
  { icon: PawPrint, title: "Your pet", line: "A little companion that sits inside the notch, on the left or right. Pat it, level it up, pick a new one.", tag: "New" },
  { icon: ImageIcon, title: "Wallpapers", line: "Pick a wallpaper from the notch. It becomes your desktop, and the notch recolours itself to match.", tag: "New" },
  { icon: FileUp, title: "NotchDrop", line: "Drop a file on the notch to convert, compress, OCR, remove backgrounds, zip, summarise, translate or transcribe it.", big: true },
  { icon: Layers, title: "Notch Space", line: "A shelf to park files while you work, then drag them out where you need them." },
  { icon: ScanText, title: "Capture tools", line: "Screenshots, grab text from anywhere on screen, and search everything you’ve captured." },
  { icon: Search, title: "Find files fast", line: "Press Ctrl Alt F to search files, folders and tools, like Spotlight for Windows." },
  { icon: ClipboardList, title: "Clipboard history", line: "Everything you copied recently, ready to paste again." },
  { icon: Mic, title: "Voice-follow teleprompter", line: "Your script scrolls as you speak, tolerant of ad-libs and skipped lines." },
  { icon: Mic, title: "Voice memos and quick notes", line: "Dictate a quick note with Ctrl Alt J, or record a voice memo." },
  { icon: Music2, title: "Now playing and calendar", line: "Control Spotify and browser media, and see your next meeting without opening anything." },
  { icon: CloudSun, title: "Weather and time", line: "Forecast, a world clock and timers, always one hover away." },
  { icon: Timer, title: "Reminders and to-dos", line: "Quick capture with your voice, and gentle nudges when it’s time." },
  { icon: Coffee, title: "Coffee: keep awake", line: "One tap stops your PC from sleeping during a long download or a talk." },
  { icon: LayoutGrid, title: "A board of tiles", line: "Swipe through calculator, colour picker, QR codes and more. Build your own tile with HTML." },
  { icon: Palette, title: "Themes and accents", line: "Midnight, graphite, glass and liquid glass, with five accent colours." },
  { icon: Keyboard, title: "Shortcuts everywhere", line: "Open the notch, ask Luma, start the teleprompter or hide it all with a hotkey." },
  { icon: ShieldOff, title: "Invisible on screen share", line: "The notch is excluded from recordings and screen shares, so your audience never sees it." },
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
