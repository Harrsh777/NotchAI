import { useState } from "react";
import {
  ClipboardPaste,
  Music2,
  NotebookPen,
  Pause,
  Play,
  Plus,
  ScrollText,
  Settings2,
  SkipBack,
  SkipForward,
  Sparkles,
  Video,
} from "lucide-react";
import type { CalendarEvent, MediaState } from "../../../shared/types";
import { formatDuration, wordCount } from "../lib/script";
import { useCalendar, useNow } from "../lib/hooks";
import { useNotch } from "./context";

type Tab = "home" | "scripts";

export function Home({ media }: { media: MediaState }) {
  const [tab, setTab] = useState<Tab>("home");
  return (
    <div className="home">
      <header className="home-bar">
        <nav className="tabs">
          <button className={tab === "home" ? "on" : ""} onClick={() => setTab("home")}>
            <Sparkles size={13} /> Nook
          </button>
          <button className={tab === "scripts" ? "on" : ""} onClick={() => setTab("scripts")}>
            <ScrollText size={13} /> Scripts
          </button>
        </nav>
        <span className="camera-gap" />
        <button className="icon-btn" title="Settings" onClick={() => window.notch.studio.open("settings")}>
          <Settings2 size={15} />
        </button>
      </header>
      {tab === "home" ? <HomeWidgets media={media} /> : <ScriptsShelf />}
    </div>
  );
}

function HomeWidgets({ media }: { media: MediaState }) {
  const { open, snap } = useNotch();
  const active = snap.scripts.find((s) => s.id === snap.settings.activeScriptId) ?? snap.scripts[0];
  return (
    <div className="widgets">
      <NowPlaying media={media} />
      <div className="divider" />
      <CalendarWidget />
      <div className="divider" />
      <div className="actions">
        <button className="pill" onClick={() => open("prompter")} disabled={!active} title={active ? `Present “${active.title}”` : "Create a script first"}>
          <Play size={13} className="accent" />
          <span className="pill-label">Teleprompter</span>
          {active && <span className="pill-sub">{active.title}</span>}
        </button>
        <button className="pill" onClick={() => open("copilot", { autoListen: false })}>
          <Sparkles size={13} className="accent" />
          <span className="pill-label">Ask Luma</span>
          <kbd>Ctrl Alt A</kbd>
        </button>
        <button className="pill" onClick={() => open("note", { autoListen: true })}>
          <NotebookPen size={13} className="accent" />
          <span className="pill-label">Quick note</span>
          <kbd>Ctrl Alt J</kbd>
        </button>
      </div>
      <button className="mirror-btn" onClick={() => open("mirror")} title="Camera check">
        <span className="mirror-ring">
          <Video size={20} />
        </span>
        <span>Mirror</span>
      </button>
    </div>
  );
}

function appName(id?: string) {
  if (!id) return "";
  const s = id.toLowerCase();
  if (s.includes("spotify")) return "Spotify";
  if (s.includes("chrome")) return "Chrome";
  if (s.includes("msedge") || s.includes("edge")) return "Edge";
  if (s.includes("firefox")) return "Firefox";
  if (s.includes("applemusic") || s.includes("itunes")) return "Apple Music";
  if (s.includes("zunemusic") || s.includes("media")) return "Media Player";
  if (s.includes("vlc")) return "VLC";
  return id.split(/[\\/!.]/).filter(Boolean).pop() ?? "";
}

function NowPlaying({ media }: { media: MediaState }) {
  if (!media.active || !media.title) {
    return (
      <div className="now-playing empty">
        <div className="art placeholder">
          <Music2 size={22} />
        </div>
        <div className="np-meta">
          <div className="np-title">Nothing playing</div>
          <div className="np-artist">Play something in Spotify or your browser</div>
        </div>
      </div>
    );
  }
  const isSpotify = (media.app ?? "").toLowerCase().includes("spotify");
  return (
    <div className="now-playing">
      <div className="art">
        {media.art ? <img src={media.art} alt="" /> : <Music2 size={22} />}
        {isSpotify && <span className="app-badge spotify" title="Spotify" />}
      </div>
      <div className="np-meta">
        <div className="np-title" title={media.title}>
          {media.title}
        </div>
        <div className="np-artist" title={media.artist}>
          {media.artist || appName(media.app)}
        </div>
        <div className="np-controls">
          <button className="icon-btn" onClick={() => window.notch.media.command("prev")} title="Previous">
            <SkipBack size={14} fill="currentColor" />
          </button>
          <button className="icon-btn" onClick={() => window.notch.media.command("toggle")} title={media.playing ? "Pause" : "Play"}>
            {media.playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
          </button>
          <button className="icon-btn" onClick={() => window.notch.media.command("next")} title="Next">
            <SkipForward size={14} fill="currentColor" />
          </button>
        </div>
      </div>
    </div>
  );
}

function dayKey(d: Date | number) {
  const x = new Date(d);
  return `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
}

function eventWhen(e: CalendarEvent, now: Date) {
  const start = new Date(e.start);
  if (e.start <= now.getTime() && e.end > now.getTime()) {
    if (e.allDay) return "Today · all day";
    const left = Math.round((e.end - now.getTime()) / 60_000);
    return `Now · ${left < 60 ? `${left} min left` : `until ${new Date(e.end).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`}`;
  }
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const day = dayKey(start) === dayKey(now) ? "" : dayKey(start) === dayKey(tomorrow) ? "Tomorrow " : `${start.toLocaleDateString(undefined, { weekday: "short" })} `;
  if (e.allDay) return `${day || "Today "}· all day`;
  const mins = Math.round((e.start - now.getTime()) / 60_000);
  if (!day && mins <= 60) return `In ${Math.max(1, mins)} min`;
  return `${day}${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

function CalendarWidget() {
  const now = useNow(10_000);
  const cal = useCalendar();
  const days = [-1, 0, 1].map((o) => {
    const d = new Date(now);
    d.setDate(now.getDate() + o);
    return d;
  });
  const events = cal?.events ?? [];
  const busyDays = new Set(events.map((e) => dayKey(e.start)));
  // Prefer timed events over all-day ones for the "next up" line.
  const upcoming = events.filter((e) => e.end > now.getTime());
  const next = upcoming.find((e) => !e.allDay) ?? upcoming[0];
  const hasFeeds = (cal?.feeds.length ?? 0) > 0;
  return (
    <div className="calendar">
      <div className="cal-month">{now.toLocaleDateString(undefined, { month: "short" })}</div>
      <div className="cal-days">
        {days.map((d, i) => (
          <div key={i} className={`cal-day ${i === 1 ? "today" : ""}`}>
            <span>{d.toLocaleDateString(undefined, { weekday: "short" }).slice(0, 3)}</span>
            <b>{d.getDate()}</b>
            {busyDays.has(dayKey(d)) && <i className="dot" />}
          </div>
        ))}
      </div>
      {next ? (
        <div className={`cal-next ${next.start <= now.getTime() ? "now" : ""}`} title={[next.title, next.location, next.calendar].filter(Boolean).join(" · ")}>
          <span className="cal-next-title">{next.title}</span>
          <span className="cal-next-time">{eventWhen(next, now)}</span>
        </div>
      ) : hasFeeds ? (
        <div className="cal-time">{now.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })} · No events</div>
      ) : (
        <>
          <div className="cal-time">{now.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</div>
          <button className="cal-connect" onClick={() => window.notch.studio.open("settings", { focus: "calendar" })}>
            + Connect calendar
          </button>
        </>
      )}
    </div>
  );
}

function ScriptsShelf() {
  const { snap, startScript, flash } = useNotch();
  const pace = snap.settings.prompter.wpm;

  const pasteAndPresent = async () => {
    const text = (await window.notch.system.readClipboard()).trim();
    if (!text) return flash("Clipboard is empty", "warn");
    const firstLine = text.split("\n")[0].replace(/\*\*/g, "").slice(0, 48);
    const script = await window.notch.store.upsertScript({ title: firstLine || "Pasted script", body: text });
    startScript(script);
  };

  return (
    <div className="shelf">
      <button className="shelf-card add" onClick={pasteAndPresent}>
        <ClipboardPaste size={18} />
        <span>Paste &amp; present</span>
      </button>
      <button className="shelf-card add" onClick={() => window.notch.studio.open("scripts", { new: "1" })}>
        <Plus size={18} />
        <span>New script</span>
      </button>
      {snap.scripts.map((s) => {
        const words = wordCount(s.body);
        return (
          <button key={s.id} className={`shelf-card ${s.id === snap.settings.activeScriptId ? "active" : ""}`} onClick={() => startScript(s)}>
            <span className="shelf-title">{s.title}</span>
            <span className="shelf-meta">
              {words} words · {formatDuration((words / pace) * 60)}
            </span>
            <Play size={14} className="shelf-play" fill="currentColor" />
          </button>
        );
      })}
    </div>
  );
}
