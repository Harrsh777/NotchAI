"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Mic, RotateCcw, Sparkles } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useFitScale, useInView } from "@/lib/hooks";
import { NotchFrame } from "../notch/Notch";
import { Waveform } from "../ui/Waveform";

const QUESTIONS = [
  {
    q: "Explain the difference between REST and GraphQL.",
    a: [
      "REST gives you many endpoints — /users, /orders — and the server decides the shape of each response.",
      "GraphQL gives you one endpoint, and the client asks for exactly the fields it needs.",
      "Pick REST for simple, cacheable APIs. Pick GraphQL when screens need nested data in one round-trip.",
    ],
  },
  {
    q: "What’s the time complexity of binary search?",
    a: ["O(log n). Each step halves the remaining range, so 1 million sorted items take at most ~20 comparisons.", "It only works on sorted data — sorting first costs O(n log n)."],
  },
  {
    q: "Write a friendly nudge for an unpaid invoice.",
    a: ["“Hi Sam — hope the launch went well! Just a quick nudge on invoice #214 from 3 March. Happy to resend it or adjust the payment method if that’s easier. Thanks!”"],
  },
  {
    q: "Give me three video title ideas about focus.",
    a: ["1. I Stopped Alt-Tabbing for a Week. Here’s What Happened.", "2. The 90-Minute Focus Block That Fixed My Mornings.", "3. Why Your Second Monitor Is Making You Slower."],
  },
];

type Phase = "idle" | "listening" | "thinking" | "answer";
const DIMS: Record<Phase, { w: number; h: number }> = {
  idle: { w: 220, h: 46 },
  listening: { w: 600, h: 96 },
  thinking: { w: 600, h: 96 },
  answer: { w: 720, h: 270 },
};

export function Assistant() {
  const [active, setActive] = useState(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const [typedQ, setTypedQ] = useState("");
  const [chars, setChars] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const { ref: viewRef, inView } = useInView<HTMLDivElement>("-20%");
  const { ref: fitRef, scale } = useFitScale<HTMLDivElement>(1000);
  const started = useRef(false);

  const clear = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };

  const ask = useCallback((i: number) => {
    clear();
    setActive(i);
    setPhase("listening");
    setTypedQ("");
    setChars(0);
    const q = QUESTIONS[i].q;
    const answer = QUESTIONS[i].a.join("\n");
    // the question is "heard" word by word
    const qw = q.split(" ");
    qw.forEach((_, k) => timers.current.push(setTimeout(() => setTypedQ(qw.slice(0, k + 1).join(" ")), 220 + k * 150)));
    const tThink = 400 + qw.length * 150;
    timers.current.push(setTimeout(() => setPhase("thinking"), tThink));
    timers.current.push(
      setTimeout(() => {
        setPhase("answer");
        let c = 0;
        const tick = () => {
          c = Math.min(answer.length, c + 3);
          setChars(c);
          if (c < answer.length) timers.current.push(setTimeout(tick, 18));
        };
        tick();
      }, tThink + 900)
    );
  }, []);

  useEffect(() => {
    if (inView && !started.current) {
      started.current = true;
      ask(0);
    }
  }, [inView, ask]);
  useEffect(() => clear, []);

  const answer = QUESTIONS[active].a.join("\n");
  const shown = answer.slice(0, chars);
  const lines = QUESTIONS[active].a.reduce((n, l) => n + Math.ceil(l.length / 70), 0);
  const d = phase === "answer" ? { w: DIMS.answer.w, h: Math.min(300, 96 + lines * 27 + (QUESTIONS[active].a.length - 1) * 10) } : DIMS[phase];

  return (
    <section className="relative px-5 py-28 sm:py-40" aria-labelledby="ai-title">
      <div className="mx-auto max-w-[1240px] text-center">
        <p className="eyebrow">04 — AI assistant</p>
        <h2 id="ai-title" className="display mt-4 text-[clamp(42px,6.4vw,100px)]">
          Your AI. <span className="text-chrome">Always one glance away.</span>
        </h2>
        <p className="mx-auto mt-5 max-w-[540px] text-[18px] leading-relaxed text-mute">
          Ask out loud. NotchAI listens, thinks, and answers in a few clear lines — right where your eyes already are.
        </p>
      </div>

      <div ref={viewRef} className="mx-auto mt-14 max-w-[1100px]">
        <div className="card relative overflow-hidden rounded-[36px]">
          <div className="dots pointer-events-none absolute inset-0 opacity-60" />
          {/* top bezel strip */}
          <div className="relative h-5 bg-ink" />
          <div ref={fitRef} className="relative" style={{ height: 380 * scale }}>
            <div className="absolute left-1/2 top-0 origin-top" style={{ width: 1000, height: 380, transform: `translateX(-50%) scale(${scale})` }}>
              <div className="absolute left-1/2 top-0 -translate-x-1/2">
                <NotchFrame w={d.w} h={d.h} glow={phase !== "idle"} radius={34} onClick={() => ask(active)} ariaLabel="Ask the selected question again" expanded={phase !== "idle"}>
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={phase === "thinking" ? "listening" : phase}
                      className="absolute inset-0"
                      initial={{ opacity: 0, filter: "blur(8px)" }}
                      animate={{ opacity: 1, filter: "blur(0px)", transition: { delay: 0.12, duration: 0.3 } }}
                      exit={{ opacity: 0, transition: { duration: 0.12 } }}
                    >
                      {phase === "idle" && (
                        <div className="flex h-full items-center justify-between px-5 pt-1 text-[12px] text-white/60">
                          <span className="size-2 rounded-full bg-mint" />
                          <span>tap</span>
                        </div>
                      )}
                      {(phase === "listening" || phase === "thinking") && (
                        <div className="flex h-full items-end gap-4 px-7 pb-5">
                          <span className={`grid size-9 shrink-0 place-items-center rounded-full ${phase === "thinking" ? "bg-white/10" : "bg-volt"} text-white`}>
                            {phase === "thinking" ? <Sparkles size={16} className="animate-pulse text-sky" /> : <Mic size={16} />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/45">{phase === "thinking" ? "Thinking…" : "Listening"}</p>
                            <p className="mt-1 truncate text-[17px] text-white">{typedQ || " "}</p>
                          </div>
                          <div className={`h-9 w-32 shrink-0 transition-opacity ${phase === "thinking" ? "opacity-30" : ""} text-sky`}>
                            <Waveform bars={20} level={phase === "listening" ? 0.95 : 0.15} gap={3} seed={7} />
                          </div>
                        </div>
                      )}
                      {phase === "answer" && (
                        <div className="flex h-full flex-col px-8 pb-6 pt-8">
                          <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.14em] text-white/45">
                            <span className="flex items-center gap-1.5"><Sparkles size={11} className="text-sky" /> NotchAI</span>
                            <span className="max-w-[60%] truncate normal-case tracking-normal">“{QUESTIONS[active].q}”</span>
                          </div>
                          <div className="mt-4 space-y-2.5 text-[17px] leading-[1.5] text-white/90">
                            {shown.split("\n").map((line, k, arr) => (
                              <p key={k} className={k === arr.length - 1 && chars < answer.length ? "caret" : ""}>{line}</p>
                            ))}
                          </div>
                        </div>
                      )}
                    </motion.div>
                  </AnimatePresence>
                </NotchFrame>
              </div>

              {/* soft screen content beneath */}
              <div className="absolute inset-x-[120px] bottom-6 grid grid-cols-3 gap-4 opacity-60">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-16 rounded-2xl border border-black/5 bg-white/70 p-3">
                    <div className="h-1.5 w-2/3 rounded-full bg-black/10" />
                    <div className="mt-2 h-1.5 w-1/2 rounded-full bg-black/[0.06]" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2" role="group" aria-label="Example questions">
          {QUESTIONS.map((x, i) => (
            <motion.button
              key={x.q}
              onClick={() => ask(i)}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.97 }}
              aria-pressed={active === i}
              className={`rounded-full border px-4 py-2.5 text-[14px] transition-colors ${active === i ? "border-ink bg-ink text-white" : "border-black/10 bg-white/70 text-ink-2 hover:bg-white"}`}
            >
              {x.q}
            </motion.button>
          ))}
          <button onClick={() => ask(active)} className="grid size-11 place-items-center rounded-full border border-black/10 bg-white/70 text-mute hover:text-ink" aria-label="Replay">
            <RotateCcw size={16} />
          </button>
        </div>
        <p className="mt-4 text-center text-[12px] text-mute">Sample answers shown for the demo.</p>
      </div>
    </section>
  );
}
