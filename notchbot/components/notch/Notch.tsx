"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check, CornerDownLeft, Eye, FileText, Mic, Sparkles, Video } from "lucide-react";
import { useEffect, useState } from "react";
import { Waveform } from "../ui/Waveform";

export type NotchState = "idle" | "teleprompter" | "assistant" | "listening" | "meeting" | "creator" | "copilot" | "notes";

/** Notch footprint (in design pixels) for every state. */
export const NOTCH_DIMS: Record<NotchState, { w: number; h: number }> = {
  idle: { w: 168, h: 34 },
  listening: { w: 300, h: 62 },
  teleprompter: { w: 440, h: 128 },
  assistant: { w: 460, h: 150 },
  meeting: { w: 430, h: 140 },
  creator: { w: 420, h: 112 },
  copilot: { w: 450, h: 128 },
  notes: { w: 380, h: 128 },
};

const SPRING = { type: "spring" as const, stiffness: 340, damping: 30, mass: 0.9 };

/* ---------------------------------------------------------------------------------- */
/* Frame: the physical black notch hanging from the top edge of the screen.             */
/* ---------------------------------------------------------------------------------- */
export function NotchFrame({
  w,
  h,
  children,
  glow = false,
  onClick,
  ariaLabel,
  expanded,
  radius = 26,
}: {
  w: number;
  h: number;
  children?: React.ReactNode;
  glow?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
  expanded?: boolean;
  radius?: number;
}) {
  const Tag = onClick ? motion.button : motion.div;
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      aria-label={ariaLabel}
      aria-expanded={onClick ? expanded : undefined}
      initial={false}
      animate={{ width: w, height: h }}
      transition={SPRING}
      className={`notch-shell relative block overflow-visible text-left ${glow ? "notch-glow" : ""} ${onClick ? "cursor-pointer" : ""}`}
      style={{ borderRadius: `0 0 ${radius}px ${radius}px` }}
    >
      {/* inverted "ears" that blend the notch into the bezel */}
      <svg className="absolute -left-[12px] top-0 size-3" viewBox="0 0 12 12" aria-hidden>
        <path d="M12 0H0c6.6 0 12 5.4 12 12V0Z" fill="#050506" />
      </svg>
      <svg className="absolute -right-[12px] top-0 size-3" viewBox="0 0 12 12" aria-hidden>
        <path d="M0 0h12C5.4 0 0 5.4 0 12V0Z" fill="#050506" />
      </svg>
      {/* webcam */}
      <span className="absolute left-1/2 top-[9px] flex -translate-x-1/2 items-center gap-2">
        <span className="cam-lens block size-[11px] rounded-full" />
      </span>
      <div className="absolute inset-0 overflow-hidden" style={{ borderRadius: `0 0 ${radius}px ${radius}px` }}>
        {children}
      </div>
    </Tag>
  );
}

/* ---------------------------------------------------------------------------------- */
/* Notch with built-in demo content for each state.                                     */
/* ---------------------------------------------------------------------------------- */
export function Notch({
  state,
  glow,
  onClick,
  ariaLabel,
  assistant,
}: {
  state: NotchState;
  glow?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
  assistant?: { q: string; a: string };
}) {
  const d = NOTCH_DIMS[state];
  return (
    <NotchFrame w={d.w} h={d.h} glow={glow} onClick={onClick} ariaLabel={ariaLabel} expanded={state !== "idle"}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={state}
          className="absolute inset-0"
          initial={{ opacity: 0, filter: "blur(6px)", scale: 0.96 }}
          animate={{ opacity: 1, filter: "blur(0px)", scale: 1, transition: { delay: 0.14, duration: 0.35 } }}
          exit={{ opacity: 0, filter: "blur(4px)", scale: 0.98, transition: { duration: 0.12 } }}
        >
          {state === "idle" && <IdleContent />}
          {state === "listening" && <ListeningContent />}
          {state === "teleprompter" && <TeleprompterContent />}
          {state === "assistant" && <AssistantContent q={assistant?.q} a={assistant?.a} />}
          {state === "meeting" && <MeetingContent />}
          {state === "creator" && <CreatorContent />}
          {state === "copilot" && <CopilotContent />}
          {state === "notes" && <NotesContent />}
        </motion.div>
      </AnimatePresence>
    </NotchFrame>
  );
}

/* ---------- shared bits ---------- */
function Header({ icon, label, right, tone = "text-white/55" }: { icon: React.ReactNode; label: string; right?: React.ReactNode; tone?: string }) {
  return (
    <div className={`flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.12em] ${tone}`}>
      <span className="flex items-center gap-1.5">{icon}{label}</span>
      <span className="pr-1">{right}</span>
    </div>
  );
}
function Dot({ className = "bg-volt" }: { className?: string }) {
  return <span className={`relative inline-block size-1.5 rounded-full ${className}`} />;
}
function useTicker(ms: number, max = Infinity) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setN((v) => (v + 1 >= max ? 0 : v + 1)), ms);
    return () => clearInterval(id);
  }, [ms, max]);
  return n;
}
function useClock(startSec: number) {
  const n = useTicker(1000);
  const t = startSec + n;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/* ---------- states ---------- */
function IdleContent() {
  return (
    <div className="flex h-full items-center justify-between px-4 pt-0.5">
      <Dot className="bg-mint shadow-[0_0_8px_#7ef0c4]" />
      <div className="h-2.5 w-7 text-white/60"><Waveform bars={5} level={0.35} gap={2} /></div>
    </div>
  );
}

function ListeningContent() {
  return (
    <div className="flex h-full items-end justify-between gap-4 px-5 pb-3">
      <span className="flex items-center gap-2 text-[12px] text-white/80">
        <span className="relative grid size-5 place-items-center rounded-full bg-volt text-white"><Mic size={11} /></span>
        Listening…
      </span>
      <div className="h-6 w-28 text-sky"><Waveform bars={16} level={0.9} gap={2.5} /></div>
    </div>
  );
}

const SCRIPT = [
  "Hey everyone — welcome back to the channel.",
  "Today I'm showing you the one tool that",
  "completely changed how I record videos.",
  "No more looking away to read my notes.",
  "The script lives right under the camera,",
  "so I can keep eye contact the whole time.",
];
function TeleprompterContent() {
  const line = useTicker(1900, SCRIPT.length);
  const words = SCRIPT[line].split(" ");
  const [w, setW] = useState(0);
  useEffect(() => {
    setW(0);
    const id = setInterval(() => setW((v) => Math.min(v + 1, words.length)), 1700 / words.length);
    return () => clearInterval(id);
  }, [line, words.length]);
  return (
    <div className="flex h-full flex-col px-5 pb-3 pt-[26px]">
      <Header icon={<Dot />} label="Teleprompter" right={<>Voice-follow · 142 wpm</>} />
      <div className="relative mt-2 h-[62px] overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_30%,black_70%,transparent)]">
        <motion.div animate={{ y: -line * 22 + 20 }} transition={{ type: "spring", stiffness: 120, damping: 20 }}>
          {SCRIPT.map((l, i) => (
            <p key={i} className={`h-[22px] whitespace-nowrap text-center text-[15px] font-medium leading-[22px] transition-opacity duration-300 ${i === line ? "opacity-100" : "opacity-25"}`}>
              {i === line
                ? words.map((wd, k) => (
                    <span key={k} className={k < w ? "text-white" : "text-white/40"}>
                      {wd}{" "}
                    </span>
                  ))
                : l}
            </p>
          ))}
        </motion.div>
      </div>
    </div>
  );
}

const DEFAULT_QA = {
  q: "What's a good way to open my pitch?",
  a: "Lead with the problem in one sentence, show the cost of it, then reveal your fix. Keep the first 10 seconds about them, not you.",
};
function AssistantContent({ q = DEFAULT_QA.q, a = DEFAULT_QA.a }: { q?: string; a?: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    setN(0);
    let i = 0;
    const id = setInterval(() => {
      i += 2;
      setN(i);
      if (i >= a.length) clearInterval(id);
    }, 28);
    return () => clearInterval(id);
  }, [a]);
  return (
    <div className="flex h-full flex-col px-5 pb-3 pt-[26px]">
      <Header icon={<Sparkles size={10} className="text-sky" />} label="Assistant" right={<span className="normal-case tracking-normal text-white/40">“{q.length > 30 ? q.slice(0, 30) + "…" : q}”</span>} />
      <p className={`mt-2 text-[13.5px] leading-[1.45] text-white/90 ${n < a.length ? "caret" : ""}`}>{a.slice(0, n)}</p>
    </div>
  );
}

const ACTIONS = ["Send revised pricing to Priya by Fri", "Book design review for v2 onboarding", "Share recording with the sales team"];
function MeetingContent() {
  const clock = useClock(24 * 60 + 13);
  const shown = useTicker(1400, ACTIONS.length + 2) + 1;
  return (
    <div className="flex h-full flex-col px-5 pb-3 pt-[26px]">
      <Header icon={<Dot className="bg-[#ff5a5f] blink" />} label="Meeting notes" right={clock} />
      <ul className="mt-2 space-y-1.5">
        {ACTIONS.map((t, i) => (
          <li key={t} className={`flex items-center gap-2 text-[12.5px] transition-all duration-500 ${i < shown ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"}`}>
            <span className="grid size-3.5 place-items-center rounded-[4px] bg-volt"><Check size={9} strokeWidth={3.5} /></span>
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}

function CreatorContent() {
  const clock = useClock(42);
  return (
    <div className="flex h-full flex-col justify-between px-5 pb-3.5 pt-[26px]">
      <Header icon={<Video size={10} className="text-[#ff5a5f]" />} label="Creator mode" right={<span className="flex items-center gap-1.5"><Dot className="bg-[#ff5a5f] blink" />REC {clock}</span>} />
      <div className="grid grid-cols-3 gap-3 text-[11px] text-white/55">
        <Meter label="Pace" value="138 wpm" pct={0.62} />
        <Meter label="Pauses" value="Natural" pct={0.78} />
        <Meter label="Eye contact" value="94%" pct={0.94} icon={<Eye size={10} />} />
      </div>
    </div>
  );
}
function Meter({ label, value, pct, icon }: { label: string; value: string; pct: number; icon?: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center justify-between"><span className="flex items-center gap-1">{icon}{label}</span><span className="text-white/90">{value}</span></div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10">
        <motion.div className="h-full rounded-full bg-gradient-to-r from-volt to-sky" initial={{ width: 0 }} animate={{ width: `${pct * 100}%` }} transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1], delay: 0.2 }} />
      </div>
    </div>
  );
}

function CopilotContent() {
  return (
    <div className="flex h-full flex-col px-5 pb-3 pt-[26px]">
      <Header icon={<Sparkles size={10} className="text-mint" />} label="Copilot · in Docs" right="Suggestion" />
      <p className="mt-2 text-[13px] leading-[1.45] text-white/90">
        Tighten the intro: <span className="text-white/45 line-through decoration-white/30">“We are a company that helps teams”</span> → <span className="text-mint">“We help teams ship faster.”</span>
      </p>
      <div className="mt-auto flex items-center gap-2 text-[10.5px] text-white/45">
        <kbd className="rounded border border-white/15 px-1.5 py-px font-mono">Tab</kbd> insert
        <kbd className="ml-2 rounded border border-white/15 px-1.5 py-px font-mono">Esc</kbd> dismiss
      </div>
    </div>
  );
}

function NotesContent() {
  return (
    <div className="flex h-full flex-col px-5 pb-3 pt-[26px]">
      <Header icon={<FileText size={10} className="text-[#ffc65c]" />} label="Quick note" right={<span className="flex items-center gap-1 normal-case tracking-normal"><CornerDownLeft size={10} /> saved</span>} />
      <p className="mt-2 text-[13px] leading-[1.5] text-white/90 caret">Idea: let users pin the notch per-app — teleprompter in OBS, copilot in VS Code</p>
    </div>
  );
}
