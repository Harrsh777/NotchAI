import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AlarmClock, Check, Mic, Sun, TriangleAlert, Volume1, Volume2, VolumeX } from "lucide-react";
import type { ActionResult, NotchCommand, Script } from "../../../shared/types";
import { IdlePet, usePetSide, type PetSide } from "./tools/pet";
import { applyTheme, uid, useAuth, useMedia, useNow, useStore } from "../lib/hooks";
import { notchLook, type LayoutSettings } from "../../../shared/types";
import { describeDuration, formatTimer, parseIntent, type Intent } from "../lib/intents";
import { Ctx, emit, type AlertInfo, type Flash, type IntentContext, type NotchCtx, type OpenOptions, type PendingDrop, type Timer, type View } from "./context";
import { Hello } from "./Hello";
import { Home, homeWidth } from "./Home";
import { ToolShell, TOOL_DEFAULT_SIZE } from "./ToolShell";
import { AlertPane } from "./AlertPane";
import { getTool, TOOLS, useAllTools } from "./registry";
import { readLocal, useLiveBadges, type LiveBadge } from "./kit";
import { Drop } from "./Drop";
import { Prompter } from "./Prompter";
import { Copilot } from "./Copilot";
import { QuickNote } from "./QuickNote";
import { Mirror } from "./Mirror";
import { AuthPrompt } from "./AuthPrompt";
import { PeekPane } from "./Peek";
import type { Peek } from "../../../shared/pulse";
import type { HudEvent } from "../../../shared/signals";
import { onHud, onSignalToast, startSignals, type SignalToast } from "../lib/signals";
import { onMeetingDetected } from "../lib/meeting";
import { LiquidGlass } from "./LiquidGlass";

// A touch under-damped so the notch overshoots a hair and settles, like a drop of liquid.
const SPRING = { type: "spring", stiffness: 380, damping: 30, mass: 0.85 } as const;
const IDLE_H = 32;
const LINE_H = 6;
const ISLAND_GAP = 8;
/** Room the pet takes on one side of the collapsed notch (mirrored on the other side to keep the camera centred). */
const PET_PAD = 26;
/** Size of the concave corner pieces beside the notch (px), collapsed and open. */
const EAR_IDLE = 9;
const EAR_OPEN = 14;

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
  const [petSide] = usePetSide();
  const [view, setView] = useState<View>("idle");
  const [opts, setOpts] = useState<OpenOptions>({});
  const [flash, setFlash] = useState<Flash | null>(null);
  const [listening, setListening] = useState(false);
  const [pinned, setPinnedState] = useState(false);
  const pinnedRef = useRef(false);
  const [alert, setAlert] = useState<AlertInfo | null>(null);
  const pendingAlert = useRef<AlertInfo | null>(null);
  const [peek, setPeek] = useState<Exclude<Peek, { kind: "break" }> | null>(null);
  const pendingPeek = useRef<Peek | null>(null);
  const [hud, setHud] = useState<HudEvent | null>(null);
  const hudTimer = useRef<number | undefined>(undefined);
  const badges = useLiveBadges();
  useAllTools(); // re-render when the user adds a tile
  const [contentH, setContentH] = useState(IDLE_H);
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  const leaveTimer = useRef<number | undefined>(undefined);
  const flashTimer = useRef<number | undefined>(undefined);
  const hovering = useRef(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const toolRef = useRef<string | null>(null);
  toolRef.current = view === "tool" ? (opts.tool ?? null) : null;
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
    // Opening anything but the home screen pins the notch (it should not fold away while you work in it).
    pinnedRef.current = v !== "home" && v !== "idle";
    setPinnedState(pinnedRef.current);
    // Views with text input need keyboard focus; the others stay non-activating.
    if (!o.passive && (v === "copilot" || v === "note" || v === "tool")) window.notch.notch.focus();
  }, []);

  const openTool = useCallback((key: string) => open("tool", { tool: key }), [open]);

  const setPinned = useCallback((on: boolean) => {
    pinnedRef.current = on;
    setPinnedState(on);
  }, []);

  const close = useCallback(() => {
    setView("idle");
    setOpts({});
    pinnedRef.current = false;
    setPinnedState(false);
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

  // ---------- alerts (reminders) ----------

  const showAlert = useCallback((a: AlertInfo) => {
    // Never interrupt a live teleprompter: the alert waits until it ends.
    if (viewRef.current === "prompter") {
      pendingAlert.current = a;
      return;
    }
    window.clearTimeout(leaveTimer.current);
    setAlert(a);
    setOpts({});
    setView("alert");
    chime();
    try {
      if (readLocal<boolean>("rem-notif", true)) new Notification(a.title, { body: a.note ?? "", silent: true });
    } catch {
      /* notifications unavailable */
    }
  }, []);

  useEffect(() => {
    if (view === "prompter" || !pendingAlert.current) return;
    const a = pendingAlert.current;
    pendingAlert.current = null;
    const t = window.setTimeout(() => showAlert(a), 900);
    return () => window.clearTimeout(t);
  }, [view, showAlert]);


  // ---------- peeks (news, weather events, break reminders) ----------

  const presentPeek = useCallback(
    (p: Peek) => {
      if (p.kind === "break") {
        const t = p.minutes >= 55 ? "an hour" : `${Math.max(1, p.minutes)} minutes`;
        showAlert({
          title: "Time for a break",
          note: `You've been at it for ${t}. Stand up, stretch, look at something far away.`,
          icon: "walk",
          onDone: () => void window.notch.tool.invoke("pulse:break", "done"),
          onSnooze: () => void window.notch.tool.invoke("pulse:break", "snooze"),
        });
        return;
      }
      setPeek(p);
      open("peek");
    },
    [open, showAlert],
  );

  const onPeek = useCallback(
    (p: Peek) => {
      // Battery and Wi-Fi heads-ups need no account; everything else waits for sign-in.
      const system = p.kind === "toast" && (p.src === "battery" || p.src === "wifi" || p.src === "screentime");
      if (!signedInRef.current && !system) return;
      // Never cover something the user is working in (Luma, the teleprompter, a tile). It waits for the notch to be free.
      if (viewRef.current !== "idle") {
        if (!pendingPeek.current || p.kind === "break") pendingPeek.current = p;
        return;
      }
      presentPeek(p);
    },
    [presentPeek],
  );

  useEffect(() => window.notch.tool.on("pulse:peek", onPeek), [onPeek]);

  // A call was detected: offer to start listening right here (it never starts hearing anything by itself).
  useEffect(
    () =>
      onMeetingDetected((m) => {
        if (!m) return;
        onPeek({ kind: "toast", src: "meeting", level: "info", app: m.app, title: `${m.app} meeting detected`, sub: "Start listening to hear the call and answer questions as they are asked.", at: Date.now() });
      }),
    [onPeek],
  );

  // Signals: heads-ups (other apps, important mail, battery, Wi-Fi, plan) and the volume / brightness bar.
  useEffect(() => {
    startSignals();
    const offToast = onSignalToast((t: SignalToast) => onPeek(t));
    const offHud = onHud((e) => {
      setHud(e);
      window.clearTimeout(hudTimer.current);
      hudTimer.current = window.setTimeout(() => setHud(null), 1700);
    });
    return () => {
      offToast();
      offHud();
      window.clearTimeout(hudTimer.current);
    };
  }, [onPeek]);

  useEffect(() => {
    if (view !== "idle" || !pendingPeek.current) return;
    const t = window.setTimeout(() => {
      const p = pendingPeek.current;
      pendingPeek.current = null;
      if (p && viewRef.current === "idle") presentPeek(p);
    }, 1500);
    return () => window.clearTimeout(t);
  }, [view, presentPeek]);

  // Weather alerts follow the city chosen in the Weather tile.
  useEffect(() => {
    const loc = readLocal<{ loc?: { name: string; lat: number; lon: number } | null }>("wx", {}).loc;
    if (loc) void window.notch.tool.invoke("pulse:city", loc);
  }, []);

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
          case "open-tool":
            if (v === "tool" && opts.tool === cmd.tool) close();
            else open(getTool(cmd.tool)?.opens ?? "tool", getTool(cmd.tool)?.opens ? {} : { tool: cmd.tool });
            break;
          case "greet":
            if (v === "idle" && signedInRef.current) {
              open("hello");
              window.setTimeout(() => viewRef.current === "hello" && close(), 5600);
            }
            break;
          case "collapse":
            close();
            break;
        }
      }),
    [bus, close, open, opts.tool, runIntent, showFlash],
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
      } else if ((e.altKey && e.code === "KeyF") || ((e.ctrlKey || e.metaKey) && e.code === "KeyK")) {
        e.preventDefault();
        if (viewRef.current === "tool" && toolRef.current === "search") close();
        else open("tool", { tool: "search" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, open]);

  // ---------- NotchDrop: files or text dragged onto the notch ----------

  const [dragging, setDragging] = useState(false);
  const [pendingDrop, setPendingDrop] = useState<PendingDrop | null>(null);
  const pendingRef = useRef<PendingDrop | null>(null);
  const dragDepth = useRef(0);
  const dragLeaveTimer = useRef<number | undefined>(undefined);
  const consumeDrop = useCallback(() => {
    const p = pendingRef.current;
    pendingRef.current = null;
    setPendingDrop(null);
    return p;
  }, []);

  useEffect(() => {
    const carries = (e: DragEvent) => {
      const types = Array.from(e.dataTransfer?.types ?? []);
      return types.includes("Files") || types.includes("text/plain");
    };
    const onEnter = (e: DragEvent) => {
      e.preventDefault();
      if (!carries(e)) return;
      dragDepth.current++;
      window.clearTimeout(dragLeaveTimer.current);
      setDragging(true);
      // A live teleprompter is never interrupted by a stray drag.
      // A tile that takes drops itself (Notch Space, Grab text) marks its drop area with data-drop-zone.
      if (viewRef.current !== "drop" && viewRef.current !== "prompter" && !document.querySelector("[data-drop-zone]")) open("drop");
    };
    const onOver = (e: DragEvent) => {
      // Always cancel the default, or Chromium would open the dropped file in the notch window.
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = viewRef.current === "drop" || (e.target as Element | null)?.closest?.("[data-drop-zone]") ? "copy" : "none";
    };
    const onLeave = (e: DragEvent) => {
      e.preventDefault();
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current > 0 && e.relatedTarget) return;
      dragDepth.current = 0;
      // Dragged away without dropping: tuck NotchDrop away again unless it already holds files.
      dragLeaveTimer.current = window.setTimeout(() => {
        setDragging(false);
        if (viewRef.current === "drop") emit(bus, "drag-cancelled");
      }, 250);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragDepth.current = 0;
      window.clearTimeout(dragLeaveTimer.current);
      setDragging(false);
      if (viewRef.current !== "drop") return;
      const files = Array.from(e.dataTransfer?.files ?? []);
      const text = files.length ? "" : (e.dataTransfer?.getData("text/plain") ?? "");
      if (!files.length && !text.trim()) return;
      const p = { files, text };
      pendingRef.current = p;
      setPendingDrop(p);
      emit(bus, "dropped");
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [bus, open]);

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
    if (viewRef.current === "home" && !pinnedRef.current) {
      leaveTimer.current = window.setTimeout(() => {
        if (!hovering.current && viewRef.current === "home" && !pinnedRef.current) close();
      }, 450);
    }
  };

  // ---------- geometry ----------

  const width = useMemo(() => {
    switch (view) {
      case "home":
        return homeWidth();
      case "tool":
        return (getTool(opts.tool)?.size ?? TOOL_DEFAULT_SIZE)[0];
      case "alert":
        return 700;
      case "peek":
        return 520;
      case "hello":
        return 520;
      case "drop":
        return 640;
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
        if (hud) return 340;
        if (badges.length) return 300;
        if (timers.length || (media.active && media.playing)) return 260;
        return (settings.layout.idleClock || settings.layout.idleDate ? 280 : 200) + (petSide !== "off" ? PET_PAD * 2 : 0);
    }
  }, [petSide, view, opts.tool, settings.prompter.width, settings.layout, flash, hud, badges.length, media.active, media.playing, timers.length]);

  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const measure = () => setContentH(view === "idle" ? IDLE_H : Math.max(IDLE_H, Math.ceil(el.offsetHeight)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [view]);

  // The main process makes the visible shape a drop target while something is dragged (see windows.ts).
  const look = notchLook(settings.layout);
  const island = look.shape === "island";
  const topGap = island ? ISLAND_GAP : 0;
  const plainIdle = view === "idle" && !flash && !hud && !badges.length && !timers.length && !(media.active && media.playing) && !listening && !settings.layout.idleClock && !settings.layout.idleDate && petSide === "off";
  const thin = look.shape === "line" && plainIdle;
  const bodyH = thin ? LINE_H : contentH;
  useEffect(() => window.notch.notch.shape(width * look.scale, (bodyH + topGap) * look.scale), [width, bodyH, topGap, look.scale]);

  const [glassFailed, setGlassFailed] = useState(false);
  const liquid = settings.theme === "liquid";
  const liveGlass = liquid && settings.hideFromCapture && !glassFailed && look.scale === 1 && look.shape === "notch";
  const getLevel = useCallback(() => Number(stageRef.current?.style.getPropertyValue("--level") || 0), []);
  const expanded = view !== "idle";
  const radius = expanded ? 30 : island ? 16 : 15;
  const earPx = expanded ? EAR_OPEN : EAR_IDLE;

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
    dragging,
    pendingDrop,
    consumeDrop,
    tool: opts.tool ?? null,
    openTool,
    pinned,
    setPinned,
    showAlert,
  };

  return (
    <Ctx.Provider value={ctx}>
      <div className="stage" ref={stageRef} data-shape={thin ? "thin" : look.shape} style={{ ["--ear" as string]: `${earPx}px`, transform: look.scale === 1 ? undefined : `scale(${look.scale})`, transformOrigin: "top center" }}>
        {TOOLS.map((t) => t.Engine && <t.Engine key={t.key} />)}
        <CustomEngines />
        <motion.span className="ear ear-left" initial={false} animate={{ x: -width / 2 - earPx + 0.5 }} transition={SPRING} />
        <motion.span className="ear ear-right" initial={false} animate={{ x: width / 2 - 0.5 }} transition={SPRING} />
        <motion.div
          className={`notch ${expanded ? "is-open" : "is-idle"} ${listening ? "is-listening" : ""}`}
          data-view={view}
          data-glass={liquid ? (liveGlass ? "live" : "static") : undefined}
          initial={false}
          data-edge={look.edge === "off" ? undefined : look.edge}
          style={{ marginTop: topGap }}
          animate={{ width, height: bodyH, borderTopLeftRadius: island ? radius : 0, borderTopRightRadius: island ? radius : 0, borderBottomLeftRadius: thin ? 3 : radius, borderBottomRightRadius: thin ? 3 : radius }}
          transition={SPRING}
          onMouseEnter={onEnter}
          onMouseLeave={onLeave}
          onClick={() => view === "idle" && open("home")}
        >
          {liveGlass && <LiquidGlass radius={radius} idle={!expanded} opacity={settings.opacity} getLevel={getLevel} onUnavailable={() => setGlassFailed(true)} />}
          {look.edge === "comet" && <div className="edge-ring" />}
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
              {view === "idle" && <Idle hud={hud} flash={flash} media={media} listening={listening} timer={timers[0]} layout={settings.layout} badge={badges[0]} petSide={petSide} />}
              {view === "home" && <Home media={media} />}
              {view === "prompter" && <Prompter />}
              {view === "copilot" && <Copilot />}
              {view === "note" && <QuickNote />}
              {view === "mirror" && <Mirror />}
              {view === "auth" && <AuthPrompt auth={auth} />}
              {view === "drop" && <Drop />}
              {view === "hello" && <Hello email={auth?.status === "signed-in" ? auth.user.email : ""} onDone={close} />}
              {view === "tool" && <ToolShell />}
              {view === "peek" && peek && <PeekPane key={peek.kind === "news" ? peek.id : peek.title} first={peek} onClose={close} />}
              {view === "alert" && alert && (
                <AlertPane
                  alert={alert}
                  onDone={() => {
                    alert.onDone?.();
                    close();
                  }}
                  onSnooze={() => {
                    alert.onSnooze?.();
                    showFlash("Snoozed for 5 minutes", "ok", 1800);
                    close();
                  }}
                  onExpire={close}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </motion.div>
        <div className="outer-glow" style={{ width: width * 0.9, top: bodyH + topGap - 26 }} data-on={listening ? "1" : "0"} />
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

function IdleClock({ layout }: { layout: LayoutSettings }) {
  const now = useNow(5000);
  return (
    <>
      <span className="idle-clock">{layout.idleClock ? now.toLocaleTimeString(undefined, { hour: layout.clock24h ? "2-digit" : "numeric", minute: "2-digit", hourCycle: layout.clock24h ? "h23" : "h12" }) : ""}</span>
      <span className="camera-gap" />
      <span className="idle-clock date">{layout.idleDate ? now.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) : ""}</span>
    </>
  );
}

function CustomEngines() {
  const tools = useAllTools();
  return <>{tools.filter((t) => t.Engine && !TOOLS.includes(t)).map((t) => t.Engine && <t.Engine key={t.key} />)}</>;
}

/** The pet goes on its side of the collapsed notch; the opposite side gets an equal spacer so the camera stays centred. */
function PetSlot({ side, at }: { side: PetSide; at: "left" | "right" }) {
  if (side === "off") return null;
  return side === at ? <IdlePet /> : <span className="idle-pet-sp" />;
}

function Idle({ hud, flash, media, listening, timer, layout, badge, petSide }: { hud: HudEvent | null; petSide: PetSide; flash: Flash | null; media: ReturnType<typeof useMedia>; listening: boolean; timer?: Timer; layout: LayoutSettings; badge?: LiveBadge }) {
  if (flash) {
    const Icon = flash.tone === "error" || flash.tone === "warn" ? TriangleAlert : Check;
    return (
      <div className={`idle idle-flash tone-${flash.tone}`}>
        <Icon size={14} strokeWidth={2.5} />
        <span>{flash.text}</span>
      </div>
    );
  }
  if (hud) {
    const Icon = hud.kind === "brightness" ? Sun : hud.muted || hud.value === 0 ? VolumeX : hud.value < 40 ? Volume1 : Volume2;
    const shown = hud.kind === "volume" && hud.muted ? 0 : hud.value;
    return (
      <div className="nx">
        <div className="idle idle-hud" role="status" aria-label={`${hud.kind} ${shown}%`}>
          <span className="hud-l">
            <Icon size={15} strokeWidth={2.2} />
            <span className="hud-bar">
              <i style={{ width: `${shown}%` }} />
            </span>
          </span>
          <span className="camera-gap" />
          <span className="hud-v">{hud.kind === "volume" && hud.muted ? "Muted" : `${shown}%`}</span>
        </div>
      </div>
    );
  }
  if (badge) {
    return (
      <div className="nx">
        <div className="idle idle-live">
          <span className="lv">
            {badge.kind === "rec" && <span className="recdot" />}
            {badge.kind === "rec" ? "Recording" : ""}
          </span>
          <span className="camera-gap" />
          {badge.kind === "rec" && (
            <span className="bars">
              <i />
              <i />
              <i />
              <i />
            </span>
          )}
          <span className="idle-live-t">{badge.text}</span>
        </div>
      </div>
    );
  }
  if (timer) {
    return (
      <div className="idle">
        <PetSlot side={petSide} at="left" />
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
        <PetSlot side={petSide} at="right" />
        {listening && <Mic className="idle-mic" size={12} />}
      </div>
    );
  }
  return (
    <div className="idle">
      <PetSlot side={petSide} at="left" />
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
      ) : layout.idleClock || layout.idleDate ? (
        <IdleClock layout={layout} />
      ) : (
        <span className="camera-gap" />
      )}
      <PetSlot side={petSide} at="right" />
      {listening && <Mic className="idle-mic" size={12} />}
    </div>
  );
}
