import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AlarmClock, Check, Mic, TriangleAlert } from "lucide-react";
import type { ActionResult, NotchCommand, Script } from "../../../shared/types";
import { applyTheme, uid, useAuth, useMedia, useNow, useStore } from "../lib/hooks";
import { describeDuration, formatTimer, parseIntent, type Intent } from "../lib/intents";
import { Ctx, emit, type Flash, type IntentContext, type NotchCtx, type OpenOptions, type Timer, type View } from "./context";
import { Home } from "./Home";
import { Prompter } from "./Prompter";
import { Copilot } from "./Copilot";
import { QuickNote } from "./QuickNote";
import { Mirror } from "./Mirror";
import { AuthPrompt } from "./AuthPrompt";
import { LiquidGlass } from "./LiquidGlass";

const SPRING = { type: "spring", stiffness: 520, damping: 40, mass: 0.9 } as const;
const IDLE_H = 32;
const EAR = 12;

export function Notch() {
  const snap = useStore();
  if (!snap) return null;
  return <NotchShell snap={snap} />;
}

function NotchShell({ snap }: { snap: NonNullable<ReturnType<typeof useStore>> }) {
  const settings = snap.settings;
  const media = useMedia();
  const auth = useAuth();
  const signedIn = auth?.status === "signed-in";
  const signedInRef = useRef(false);
  signedInRef.current = signedIn;
  const [view, setView] = useState<View>("idle");
  const [opts, setOpts] = useState<OpenOptions>({});
  const [flash, setFlash] = useState<Flash | null>(null);
  const [listening, setListening] = useState(false);
  const [contentH, setContentH] = useState(IDLE_H);
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  const leaveTimer = useRef<number | undefined>(undefined);
  const flashTimer = useRef<number | undefined>(undefined);
  const hovering = useRef(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const bus = useMemo(() => new EventTarget(), []);

  useEffect(() => applyTheme(document.documentElement, settings), [settings]);

  // ---------- view management ----------

  const open = useCallback((v: View, o: OpenOptions = {}) => {
    window.clearTimeout(leaveTimer.current);
    // Every feature needs an account: signed-out users get the sign-in card instead.
    if (!signedInRef.current) {
      v = "auth";
      o = {};
    }
    setOpts(o);
    setView(v);
    // Views with text input need keyboard focus; the others stay non-activating.
    if (v === "copilot" || v === "note") window.notch.notch.focus();
  }, []);

  const close = useCallback(() => {
    setView("idle");
    setOpts({});
    setLevel(0);
    if (!hovering.current) window.notch.notch.setInteractive(false);
  }, []);

  const showFlash = useCallback((text: string, tone: Flash["tone"] = "ok", ms = 2200) => {
    window.clearTimeout(flashTimer.current);
    setFlash({ text, tone });
    flashTimer.current = window.setTimeout(() => setFlash(null), ms);
  }, []);

  // ---------- timers ----------

  const [timers, setTimers] = useState<Timer[]>([]);
  const timerHandles = useRef(new Map<string, number>());

  const finishTimer = useCallback(
    (t: Timer) => {
      timerHandles.current.delete(t.id);
      setTimers((all) => all.filter((x) => x.id !== t.id));
      const title = t.label ? `Timer done: ${t.label}` : `${describeDuration(t.seconds)} timer done`;
      showFlash(title, "warn", 8000);
      chime();
      try {
        new Notification("NotchAI", { body: title, silent: true });
      } catch {
        /* notifications unavailable */
      }
    },
    [showFlash],
  );

  const addTimer = useCallback(
    (seconds: number, label: string) => {
      const t: Timer = { id: uid(), label, seconds, endsAt: Date.now() + seconds * 1000 };
      setTimers((all) => [...all, t].sort((a, b) => a.endsAt - b.endsAt));
      timerHandles.current.set(t.id, window.setTimeout(() => finishTimer(t), seconds * 1000));
    },
    [finishTimer],
  );

  const cancelTimers = useCallback(() => {
    for (const h of timerHandles.current.values()) window.clearTimeout(h);
    timerHandles.current.clear();
    setTimers([]);
  }, []);

  useEffect(() => () => cancelTimers(), [cancelTimers]);

  // ---------- local commands ----------

  const snapRef = useRef(snap);
  snapRef.current = snap;

  const runIntent = useCallback(
    async (intent: Intent, ictx: IntentContext = {}): Promise<ActionResult> => {
      const api = window.notch;
      switch (intent.kind) {
        case "note": {
          if (intent.text) {
            await api.store.addNote(intent.text, "voice");
            return { ok: true, message: "Saved to notes." };
          }
          let answer = ictx.lastAnswer;
          let question = ictx.lastQuestion;
          if (!answer) {
            // "Hey Luma, save this" from outside the chat: the last thing Luma said, if it was recent.
            const recent = snapRef.current.conversations.find((c) => Date.now() - c.updatedAt < 30 * 60_000);
            const turns = recent?.turns ?? [];
            const ai = [...turns].reverse().findIndex((t) => t.role === "assistant");
            if (ai >= 0) {
              const idx = turns.length - 1 - ai;
              answer = turns[idx].text;
              question = turns[idx - 1]?.role === "user" ? turns[idx - 1].text : undefined;
            }
          }
          if (!answer) return { ok: false, message: "Nothing to save yet. Try “note that …”." };
          await api.store.addNote(question ? `**${question}**\n\n${answer}` : answer, "ai");
          return { ok: true, message: "Saved Luma's answer to notes." };
        }
        case "timer":
          if (intent.seconds < 1 || intent.seconds > 24 * 3600) return { ok: false, message: "Timers can run from 1 second to 24 hours." };
          addTimer(intent.seconds, intent.label);
          return { ok: true, message: `Timer set for ${describeDuration(intent.seconds)}${intent.label ? ` (${intent.label})` : ""}.` };
        case "cancel-timer": {
          const n = timerHandles.current.size;
          cancelTimers();
          return { ok: n > 0, message: n ? (n > 1 ? `Cancelled ${n} timers.` : "Timer cancelled.") : "No timers running." };
        }
        case "play":
          return api.actions.spotify(intent.query);
        case "media":
          return api.actions.media(intent.action);
        case "open-app":
          return api.actions.openApp(intent.name);
        case "teleprompter":
          open("prompter");
          return { ok: true, message: "Opening the teleprompter." };
        case "studio":
          await api.studio.open(intent.section);
          return { ok: true, message: `Opened ${intent.section}.` };
      }
    },
    [addTimer, cancelTimers, open],
  );

  const setLevel = useCallback((level: number) => {
    // Written straight to a CSS variable: the glow animates at audio rate without React re-renders.
    const v = Math.min(1, Math.max(0, (level - 0.006) * 9));
    stageRef.current?.style.setProperty("--level", v.toFixed(3));
  }, []);

  const startScript = useCallback(
    (script: Script) => {
      if (settings.activeScriptId !== script.id) void window.notch.store.updateSettings({ activeScriptId: script.id });
      open("prompter", { scriptId: script.id });
    },
    [open, settings.activeScriptId],
  );

  // ---------- commands from tray / global shortcuts ----------

  useEffect(
    () =>
      window.notch.notch.onCommand((cmd: NotchCommand) => {
        const v = viewRef.current;
        switch (cmd.type) {
          case "toggle-home":
            if (v === "home") close();
            else {
              open("home");
              // Opened from the keyboard/tray: tuck away again if the pointer never visits.
              leaveTimer.current = window.setTimeout(() => {
                if (!hovering.current && viewRef.current === "home") close();
              }, 6000);
            }
            break;
          case "prompter-toggle":
            if (v === "prompter") close();
            else open("prompter");
            break;
          case "prompter-start":
            open("prompter", { scriptId: cmd.scriptId });
            break;
          case "prompter-playpause":
            if (v === "prompter") emit(bus, "playpause");
            else open("prompter");
            break;
          case "prompter-speed":
            if (v === "prompter") emit(bus, "speed", cmd.delta);
            break;
          case "ask":
            if (v === "copilot") emit(bus, "toggle-mic");
            else open("copilot", { autoListen: true });
            break;
          case "ask-continue":
            open("copilot", { conversationId: cmd.conversationId });
            break;
          case "wake": {
            // "Hey Luma": ignored while reading a script aloud (the script may contain the phrase).
            if (v === "prompter") break;
            const rest = (cmd.rest ?? "").trim();
            const intent = rest ? parseIntent(rest) : null;
            if (intent) {
              // "Hey Luma, set a timer for 5 minutes": do it right away, no panel needed.
              void runIntent(intent).then((r) => {
                if (viewRef.current === "idle" || viewRef.current === "home") showFlash(r.message, r.ok ? "ok" : "warn", 3200);
              });
            } else if (v === "copilot") emit(bus, "wake", rest);
            else open("copilot", rest.split(/\s+/).length >= 2 ? { initialText: rest } : { autoListen: true });
            break;
          }
          case "note":
            if (v === "note") emit(bus, "toggle-mic");
            else open("note", { autoListen: true });
            break;
          case "collapse":
            close();
            break;
        }
      }),
    [bus, close, open, runIntent, showFlash],
  );

  // Signing in completes while the sign-in card is showing: collapse it.
  useEffect(() => {
    if (signedIn && viewRef.current === "auth") close();
  }, [signedIn, close]);

  // Escape closes whatever is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && viewRef.current !== "idle") {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  // ---------- hover / click-through ----------

  const onEnter = () => {
    hovering.current = true;
    window.notch.notch.setInteractive(true);
    window.clearTimeout(leaveTimer.current);
    if (viewRef.current === "idle" && settings.hoverToExpand) {
      hoverTimer.current = window.setTimeout(() => open("home"), 160);
    }
  };
  const onLeave = () => {
    hovering.current = false;
    window.clearTimeout(hoverTimer.current);
    window.notch.notch.setInteractive(false);
    if (viewRef.current === "home") {
      leaveTimer.current = window.setTimeout(() => {
        if (!hovering.current && viewRef.current === "home") close();
      }, 450);
    }
  };

  // ---------- geometry ----------

  const width = useMemo(() => {
    switch (view) {
      case "home":
        return 708;
      case "prompter":
        return settings.prompter.width === "wide" ? 620 : 460;
      case "copilot":
        return 600;
      case "note":
        return 520;
      case "mirror":
        return 400;
      case "auth":
        return 440;
      default:
        if (flash) return 340;
        return timers.length || (media.active && media.playing) ? 260 : 200;
    }
  }, [view, settings.prompter.width, flash, media.active, media.playing, timers.length]);

  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const measure = () => setContentH(view === "idle" ? IDLE_H : Math.max(IDLE_H, Math.ceil(el.getBoundingClientRect().height)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [view]);

  const [glassFailed, setGlassFailed] = useState(false);
  const liquid = settings.theme === "liquid";
  const liveGlass = liquid && settings.hideFromCapture && !glassFailed;
  const getLevel = useCallback(() => Number(stageRef.current?.style.getPropertyValue("--level") || 0), []);
  const expanded = view !== "idle";
  const radius = expanded ? 30 : 15;

  const ctx: NotchCtx = {
    snap,
    settings,
    view,
    open,
    close,
    flash: showFlash,
    setLevel,
    setListening,
    startScript,
    bus,
    autoListen: !!opts.autoListen,
    scriptId: opts.scriptId ?? null,
    conversationId: opts.conversationId ?? null,
    initialText: opts.initialText ?? null,
    runIntent,
    timers,
  };

  return (
    <Ctx.Provider value={ctx}>
      <div className="stage" ref={stageRef}>
        <motion.span className="ear ear-left" initial={false} animate={{ x: -width / 2 - EAR + 0.5 }} transition={SPRING} />
        <motion.span className="ear ear-right" initial={false} animate={{ x: width / 2 - 0.5 }} transition={SPRING} />
        <motion.div
          className={`notch ${expanded ? "is-open" : "is-idle"} ${listening ? "is-listening" : ""}`}
          data-view={view}
          data-glass={liquid ? (liveGlass ? "live" : "static") : undefined}
          initial={false}
          animate={{ width, height: contentH, borderBottomLeftRadius: radius, borderBottomRightRadius: radius }}
          transition={SPRING}
          onMouseEnter={onEnter}
          onMouseLeave={onLeave}
          onClick={() => view === "idle" && open("home")}
        >
          {liveGlass && <LiquidGlass radius={radius} idle={!expanded} opacity={settings.opacity} getLevel={getLevel} onUnavailable={() => setGlassFailed(true)} />}
          <div className="inner-glow" />
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={view}
              ref={contentRef}
              className="content"
              style={{ width }}
              initial={{ opacity: 0, scale: 0.97, filter: "blur(6px)" }}
              animate={{ opacity: 1, scale: 1, filter: "blur(0px)", transition: { duration: 0.22, delay: 0.05 } }}
              exit={{ opacity: 0, scale: 0.98, filter: "blur(4px)", transition: { duration: 0.1 } }}
            >
              {view === "idle" && <Idle flash={flash} media={media} listening={listening} timer={timers[0]} />}
              {view === "home" && <Home media={media} />}
              {view === "prompter" && <Prompter />}
              {view === "copilot" && <Copilot />}
              {view === "note" && <QuickNote />}
              {view === "mirror" && <Mirror />}
              {view === "auth" && <AuthPrompt auth={auth} />}
            </motion.div>
          </AnimatePresence>
        </motion.div>
        <div className="outer-glow" style={{ width: width * 0.9, top: contentH - 26 }} data-on={listening ? "1" : "0"} />
      </div>
    </Ctx.Provider>
  );
}

/** A soft two-note chime, generated (no audio files to ship). */
function chime() {
  try {
    const ac = new AudioContext();
    const now = ac.currentTime;
    [880, 1318.5, 880, 1318.5].forEach((f, i) => {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = "sine";
      o.frequency.value = f;
      const t = now + i * 0.28;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      o.connect(g).connect(ac.destination);
      o.start(t);
      o.stop(t + 0.55);
    });
    setTimeout(() => void ac.close(), 2000);
  } catch {
    /* no audio device */
  }
}

function TimerPill({ timer }: { timer: Timer }) {
  const now = useNow(250);
  return (
    <span className="idle-timer" title={timer.label || "Timer"}>
      <AlarmClock size={12} />
      {formatTimer((timer.endsAt - now.getTime()) / 1000)}
    </span>
  );
}

function Idle({ flash, media, listening, timer }: { flash: Flash | null; media: ReturnType<typeof useMedia>; listening: boolean; timer?: Timer }) {
  if (flash) {
    const Icon = flash.tone === "error" || flash.tone === "warn" ? TriangleAlert : Check;
    return (
      <div className={`idle idle-flash tone-${flash.tone}`}>
        <Icon size={14} strokeWidth={2.5} />
        <span>{flash.text}</span>
      </div>
    );
  }
  if (timer) {
    return (
      <div className="idle">
        <TimerPill timer={timer} />
        <span className="camera-gap" />
        {media.active && media.playing ? (
          <span className="eq" aria-label="Playing">
            <i />
            <i />
            <i />
            <i />
          </span>
        ) : (
          <span className="idle-timer-spacer" />
        )}
        {listening && <Mic className="idle-mic" size={12} />}
      </div>
    );
  }
  return (
    <div className="idle">
      {media.active && media.playing ? (
        <>
          {media.art ? <img className="idle-art" src={media.art} alt="" /> : <span className="idle-art placeholder" />}
          <span className="camera-gap" />
          <span className="eq" aria-label="Playing">
            <i />
            <i />
            <i />
            <i />
          </span>
        </>
      ) : (
        <span className="camera-gap" />
      )}
      {listening && <Mic className="idle-mic" size={12} />}
    </div>
  );
}
