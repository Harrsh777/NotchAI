import { useCallback, useEffect, useRef, useState } from "react";
import { AudioLines, Headphones, Mic, Square, BatteryCharging, BatteryFull, BatteryLow, BatteryWarning, BellRing, Bot, CloudRain, Crown, Hourglass, Mail, Wifi, WifiOff, Cpu, ExternalLink, FlaskConical, Landmark, NotebookPen, Orbit, Newspaper, Rocket, Sparkles, Sunset, ThumbsDown, Trophy, Wind, Zap, type LucideIcon } from "lucide-react";
import type { Peek as PeekData } from "../../../shared/pulse";
import { ago } from "./kit";
import { useNotch } from "./context";
import { openSettingsPage } from "../lib/signals";
import { activate, setAnswerMine, setMic, stop, useMeeting } from "../lib/meeting";

/**
 * A "peek": the notch widens for a few seconds with something that just happened (a headline, rain on the way).
 * Hover holds it open, a click opens the full card, the scroll wheel moves between stories.
 */

type Item = Exclude<PeekData, { kind: "break" }>;
type News = Extract<PeekData, { kind: "news" }>;

const SHOW_MS = 6000;
const CARD_MS = 22_000;

const HUE: Record<string, number> = { ai: 268, tech: 205, startups: 145, india: 28, science: 172, space: 240, cricket: 120, weird: 330 };

/** A colourful badge per topic, so a headline is recognisable at a glance. */
const TOPIC_ICON: Record<string, LucideIcon> = { ai: Bot, tech: Cpu, startups: Rocket, india: Landmark, science: FlaskConical, space: Orbit, cricket: Trophy, weird: Sparkles };

const WX_ICON = { rain: CloudRain, aqi: Wind, sunset: Sunset } as const;

export function PeekPane({ first, onClose }: { first: Item; onClose: () => void }) {
  const { open, flash, openTool } = useNotch();
  const meet = useMeeting();
  const [items, setItems] = useState<Item[]>([first]);
  const [at, setAt] = useState(0);
  const [card, setCard] = useState(false);
  const item = items[at];
  const hold = useRef(false);
  const elapsed = useRef(0);
  const bar = useRef<HTMLSpanElement>(null);
  const busy = useRef(false);
  const lastWheel = useRef(0);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const total = card ? CARD_MS : item.kind === "toast" && item.src === "meeting" ? 20_000 : SHOW_MS;

  // Countdown. Hovering pauses it; moving to another story or opening the card restarts it.
  useEffect(() => {
    elapsed.current = 0;
    let last = performance.now();
    const t = window.setInterval(() => {
      const now = performance.now();
      if (!hold.current) elapsed.current += now - last;
      last = now;
      bar.current?.style.setProperty("--p", String(Math.min(1, elapsed.current / total)));
      if (elapsed.current >= total) closeRef.current();
    }, 80);
    return () => window.clearInterval(t);
  }, [at, card, total]);

  const go = useCallback(
    async (dir: 1 | -1) => {
      if (item.kind !== "news" || busy.current) return;
      if (dir === -1) return void (at > 0 && setAt(at - 1));
      if (at < items.length - 1) return void setAt(at + 1);
      busy.current = true;
      try {
        const n = (await window.notch.tool.invoke("pulse:next")) as News | null;
        if (n) {
          setItems((l) => [...l, n]);
          setAt(items.length);
        } else flash("That's all for now", "ok", 1600);
      } finally {
        busy.current = false;
      }
    },
    [at, flash, item.kind, items.length],
  );

  if (item.kind === "weather") {
    const Icon = WX_ICON[item.icon];
    return (
      <div className="nx">
        <div className="npeek peek-wx" onMouseEnter={() => (hold.current = true)} onMouseLeave={() => (hold.current = false)} onClick={onClose}>
          <div className={`pk-ic wx-${item.icon}`}>
            <Icon size={24} />
          </div>
          <div className="pk-tx">
            <b>{item.title}</b>
            <span>{item.sub}</span>
          </div>
          <span className="pk-bar" ref={bar} />
        </div>
      </div>
    );
  }

  if (item.kind === "toast" && item.src === "meeting") {
    const on = meet.status !== "idle";
    return (
      <div className="nx">
        <div className="npeek peek-toast ts-meeting" onMouseEnter={() => (hold.current = true)} onMouseLeave={() => (hold.current = false)}>
          <div className="pk-ic tc-meeting">
            <AudioLines size={22} />
          </div>
          <div className="pk-tx">
            <em className="pk-from">{item.app || "Meeting"}</em>
            <b>{on ? (meet.auto ? "Listening to the meeting" : "Taking notes") : item.title}</b>
            <span>{on ? (meet.mic ? "Hearing the call and you." : "Hearing the call. Turn on your mic to be heard too.") : item.sub}</span>
            <div className="pk-act pk-act-tight">
              {on && meet.auto ? (
                <button className="btn sm stop" onClick={(e) => (e.stopPropagation(), stop(), onClose())}>
                  <Square size={11} fill="currentColor" /> Stop
                </button>
              ) : (
                <button
                  className="btn sm primary"
                  onClick={(e) => {
                    e.stopPropagation();
                    activate(); // inside the click, so capturing the PC's sound is allowed
                    openTool("meeting");
                  }}
                >
                  <Headphones size={13} /> {on ? "Answer questions" : "Start listening"}
                </button>
              )}
              <button className={`btn sm${meet.mic ? " primary" : ""}`} title="Also listen to your microphone, so what you say shows in the transcript" onClick={(e) => (e.stopPropagation(), setMic(!meet.mic))}>
                <Mic size={13} /> {meet.mic ? "My mic on" : "My mic"}
              </button>
              {meet.mic && (
                <button className={`btn sm${meet.answerMine ? " primary" : ""}`} title="Also answer questions you say out loud (to try it alone)" onClick={(e) => (e.stopPropagation(), setAnswerMine(!meet.answerMine))}>
                  Answer me too
                </button>
              )}
              <button className="btn sm ghost" onClick={(e) => (e.stopPropagation(), onClose())}>
                Not now
              </button>
            </div>
          </div>
          <span className="pk-bar" ref={bar} />
        </div>
      </div>
    );
  }

  if (item.kind === "toast") {
    const Ico =
      item.src === "mail" ? Mail
      : item.src === "plan" ? Crown
      : item.src === "screentime" ? Hourglass
      : item.src === "wifi" ? (item.level === "down" ? WifiOff : Wifi)
      : item.src === "battery" ? (item.level === "critical" ? BatteryWarning : item.level === "low" ? BatteryLow : item.level === "plugged" ? BatteryCharging : item.level === "full" ? BatteryFull : BatteryLow)
      : BellRing;
    const go = () => {
      if (item.src === "wifi") openSettingsPage("wifi");
      else if (item.src === "battery") openSettingsPage("battery");
      else if (item.src === "plan") void window.notch.studio.open("billing");
      else if (item.src === "mail") void window.notch.studio.open("inbox");
      onClose();
    };
    const label = item.src === "mail" ? (item.level === "reply" ? "Needs a reply" : "Important email") : item.src === "notif" ? item.app || "Notification" : "";
    return (
      <div className="nx">
        <div className={`npeek peek-toast ts-${item.src} tl-${item.level}`} onMouseEnter={() => (hold.current = true)} onMouseLeave={() => (hold.current = false)} onClick={go}>
          <div className={`pk-ic tc-${item.src} tl-${item.level}`}>
            <Ico size={22} />
          </div>
          <div className="pk-tx">
            {label && <em className="pk-from">{label}{item.src === "mail" && item.app ? ` · ${item.app}` : ""}</em>}
            <b>{item.title}</b>
            {item.sub && <span>{item.sub}</span>}
          </div>
          <span className="pk-bar" ref={bar} />
        </div>
      </div>
    );
  }

  const hue = item.breaking ? 4 : HUE[item.topic] ?? 210;
  const Icon = item.breaking ? Zap : TOPIC_ICON[item.topic] ?? Newspaper;
  const style = {
    ["--tag" as string]: `hsl(${hue} 85% 64%)`,
    ["--tag-a" as string]: `hsl(${hue} 88% 62%)`,
    ["--tag-b" as string]: `hsl(${(hue + 38) % 360} 82% 48%)`,
  };
  const act = (fn: () => void | Promise<void>) => (e: React.MouseEvent) => {
    e.stopPropagation();
    void fn();
  };

  return (
    <div className="nx">
      <div
        className={`npeek ${card ? "peek-card" : ""} ${item.breaking ? "peek-breaking" : ""}`}
        style={style}
        onMouseEnter={() => (hold.current = true)}
        onMouseLeave={() => (hold.current = false)}
        onClick={() => !card && setCard(true)}
        onWheel={(e) => {
          const t = Date.now();
          if (t - lastWheel.current < 450 || Math.abs(e.deltaY) < 8) return;
          lastWheel.current = t;
          void go(e.deltaY > 0 ? 1 : -1);
        }}
      >
        <div className="pk-main">
          <div className="pk-badge">
            <Icon size={card ? 26 : 24} strokeWidth={2} />
          </div>
          <div className="pk-body">
            <div className="pk-head">
              <span className="pk-tag">
                {item.breaking && <i className="pk-live" />}
                {item.tag}
              </span>
              <span className="pk-meta">
                {item.date ? `${ago(item.date)} · ` : ""}
                {item.source}
              </span>
            </div>
            <div className="pk-title" title={item.title}>
              {card ? item.title : item.headline}
            </div>
          </div>
        </div>
        {card && (
          <>
            {item.summary && <p className="pk-sum">{item.summary.length > 230 ? `${item.summary.slice(0, 227).trimEnd()}…` : item.summary}</p>}
            <div className="pk-act">
              <button className="btn sm primary" onClick={act(() => (void window.notch.system.openExternal(item.url), onClose()))}>
                <ExternalLink size={13} /> Open
              </button>
              <button
                className="btn sm"
                onClick={act(async () => {
                  await window.notch.store.addNote(`**${item.title}**\n\n${item.summary ? `${item.summary}\n\n` : ""}${item.url}`, "ai");
                  flash("Saved to notes");
                })}
              >
                <NotebookPen size={13} /> Save
              </button>
              <button
                className="btn sm"
                onClick={act(() => open("copilot", { initialText: `Explain this news simply, in three short points: "${item.title}". ${item.summary} (Source: ${item.source})` }))}
              >
                <Sparkles size={13} /> Ask Luma
              </button>
              <button
                className="btn sm ghost"
                title="Show fewer stories like this"
                onClick={act(async () => {
                  await window.notch.tool.invoke("pulse:less", item.id, item.topic, item.source);
                  flash("Got it. Fewer like this");
                  onClose();
                })}
              >
                <ThumbsDown size={13} /> Less like this
              </button>
            </div>
            <div className="pk-hint">Scroll for the next story{items.length > 1 ? ` · ${at + 1} of ${items.length}` : ""}</div>
          </>
        )}
        {!card && item.held > 0 && <div className="pk-held">+{item.held} held while you were busy</div>}
        <span className="pk-bar" ref={bar} />
      </div>
    </div>
  );
}
