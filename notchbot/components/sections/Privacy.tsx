"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Cloud, Eye, EyeOff, Mic, MicOff, MonitorX, Timer } from "lucide-react";
import { useState } from "react";
import { Toggle } from "./Teleprompter";

const RETENTION = ["Don’t keep", "7 days", "30 days"] as const;

export function Privacy() {
  const [mic, setMic] = useState(true);
  const [ptt, setPtt] = useState(true);
  const [share, setShare] = useState(true);
  const [showAI, setShowAI] = useState(true);
  const [ret, setRet] = useState<(typeof RETENTION)[number]>("7 days");

  const status = !mic ? "Microphone off" : ptt ? "Listening only while you hold the key" : "Listening when you say “Hey Notch”";

  return (
    <section className="relative overflow-hidden px-5 py-28 sm:py-40" aria-labelledby="privacy-title">
      <div className="grid-lines pointer-events-none absolute inset-0 opacity-50 [mask-image:linear-gradient(to_bottom,transparent,black_30%,black_70%,transparent)]" />
      <div className="relative mx-auto grid max-w-[1240px] items-center gap-14 lg:grid-cols-[1fr_480px]">
        <div>
          <p className="eyebrow">08 — Privacy</p>
          <h2 id="privacy-title" className="display mt-4 text-[clamp(42px,6vw,92px)]">Your screen.<br /><span className="text-chrome">Your control.</span></h2>
          <p className="mt-6 max-w-[520px] text-[18px] leading-relaxed text-mute">
            An assistant that sits by your camera has to earn its place. NotchAI asks before it listens, shows you when it’s working, and lets you decide what’s kept.
          </p>
          <ul className="mt-10 grid gap-6 sm:grid-cols-2">
            {[
              { i: Mic, t: "Explicit mic permission", d: "Windows asks first. Nothing is heard until you allow it." },
              { i: Eye, t: "You control listening", d: "Push-to-talk by default, with a visible indicator whenever the mic is live." },
              { i: Cloud, t: "Transparent AI processing", d: "The notch shows when a request is sent for AI processing." },
              { i: Timer, t: "Your retention rules", d: "Choose whether recordings and notes are kept, and for how long." },
              { i: MonitorX, t: "Screen-share privacy", d: "Hide the notch from screen shares and recordings where Windows supports it." },
            ].map((x) => (
              <li key={x.t} className="flex gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-ink shadow-sm ring-1 ring-black/5"><x.i size={18} /></span>
                <span>
                  <span className="block text-[15px] font-semibold">{x.t}</span>
                  <span className="mt-1 block text-[14px] leading-relaxed text-mute">{x.d}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* interactive settings panel */}
        <div className="card relative rounded-[32px] p-6">
          <div className="relative -mx-6 -mt-6 mb-6 h-24 overflow-hidden rounded-t-[32px] bg-gradient-to-b from-[#eef1f8] to-white">
            <div className="absolute inset-x-0 top-0 h-3 bg-ink" />
            <motion.div layout transition={{ type: "spring", stiffness: 380, damping: 30 }} className={`notch-shell absolute left-1/2 top-3 flex h-10 -translate-x-1/2 items-center gap-2 rounded-b-[18px] px-4 text-[12px] ${mic ? "notch-glow" : ""}`}>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span key={status} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="flex items-center gap-2 whitespace-nowrap">
                  {mic ? <span className="size-2 rounded-full bg-mint shadow-[0_0_8px_#7ef0c4]" /> : <MicOff size={13} className="text-white/50" />}
                  {status}
                </motion.span>
              </AnimatePresence>
            </motion.div>
          </div>
          <p className="eyebrow mb-5">Settings preview</p>
          <div className="space-y-5">
            <Toggle label="Microphone access" hint="Granted through Windows privacy settings" icon={mic ? <Mic size={15} /> : <MicOff size={15} />} on={mic} set={setMic} />
            <Toggle label="Push-to-talk" hint={ptt ? "Hold Ctrl + Space to speak" : "Wake phrase listening on"} icon={<Eye size={15} />} on={ptt} set={setPtt} />
            <Toggle label="Show AI activity" hint="Indicator when a request is processed" icon={<Cloud size={15} />} on={showAI} set={setShowAI} />
            <Toggle label="Hide from screen share" hint="Where supported by Windows" icon={share ? <EyeOff size={15} /> : <MonitorX size={15} />} on={share} set={setShare} />
            <div>
              <p className="mb-2 flex items-center gap-2 text-[14px] font-medium"><Timer size={15} className="text-mute" /> Keep recordings &amp; notes</p>
              <div className="grid grid-cols-3 gap-1 rounded-full bg-canvas p-1">
                {RETENTION.map((r) => (
                  <button key={r} onClick={() => setRet(r)} aria-pressed={ret === r} className={`relative rounded-full py-2 text-[13px] font-medium transition-colors ${ret === r ? "text-ink" : "text-mute hover:text-ink"}`}>
                    {ret === r && <motion.span layoutId="ret-pill" className="absolute inset-0 rounded-full bg-white shadow-sm" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                    <span className="relative">{r}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
