import { useCallback, useEffect, useRef, useState } from "react";
import { CloudRain, ExternalLink, NotebookPen, Sparkles, Sunset, ThumbsDown, Wind } from "lucide-react";
import type { Peek as PeekData } from "../../../shared/pulse";
import { ago } from "./kit";
import { useNotch } from "./context";

/**
 * A "peek": the notch widens for a few seconds with something that just happened (a headline, rain on the way).
 * Hover holds it open, a click opens the full card, the scroll wheel moves between stories.
 */

type Item = Exclude<PeekData, { kind: "break" }>;
type News = Extract<PeekData, { kind: "news" }>;

const SHOW_MS = 6000;
const CARD_MS = 22_000;

const HUE: Record<string, number> = { ai: 268, tech: 205, startups: 145, india: 28, science: 172, space: 240, cricket: 120, weird: 330 };

const WX_ICON = { rain: CloudRain, aqi: Wind, sunset: Sunset } as const;

export function PeekPane({ first, onClose }: { first: Item; onClose: () => void }) {
  const { open, flash } = useNotch();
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

  const total = card ? CARD_MS : SHOW_MS;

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
        <div className="peek peek-wx" onMouseEnter={() => (hold.current = true)} onMouseLeave={() => (hold.current = false)} onClick={onClose}>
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

  const hue = HUE[item.topic] ?? 210;
  const style = { ["--tag" as string]: `hsl(${item.breaking ? 4 : hue} 85% 62%)` };
  const act = (fn: () => void | Promise<void>) => (e: React.MouseEvent) => {
    e.stopPropagation();
    void fn();
  };

  return (
    <div className="nx">
      <div
        className={`peek ${card ? "peek-card" : ""} ${item.breaking ? "peek-breaking" : ""}`}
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
          {item.headline}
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
