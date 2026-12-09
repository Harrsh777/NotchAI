import { Music2, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { useMedia } from "../../lib/hooks";
import type { ToolDef } from "../kit";
import "../../styles/tiles-productivity.css";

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

const BARS = 18;
const cmd = (c: "toggle" | "next" | "prev") => window.notch.media.command(c);

function MediaFace() {
  const m = useMedia();
  if (!m.active || !m.title) {
    return (
      <div className="m-empty">
        <div className="m-art">
          <Music2 size={18} />
        </div>
        <span>Nothing playing</span>
      </div>
    );
  }
  const app = appName(m.app);
  return (
    <>
      <div className="m-top">
        <div className="m-art">
          {m.art ? <img src={m.art} alt="" onError={(e) => (e.currentTarget.style.display = "none")} /> : <Music2 size={16} />}
        </div>
        <div className="m-txt">
          <b title={m.title}>{m.title}</b>
          <span>{m.artist || app}</span>
        </div>
        {m.artist && app && <span className="m-app">{app}</span>}
      </div>
      <div className="m-bot">
        <div className={`m-eq${m.playing ? " on" : ""}`} aria-hidden>
          {Array.from({ length: BARS }, (_, i) => (
            <i key={i} />
          ))}
        </div>
        <div className="m-ctl">
          <button type="button" title="Previous" onClick={(e) => (e.stopPropagation(), cmd("prev"))}>
            <SkipBack size={14} fill="currentColor" />
          </button>
          <button type="button" title={m.playing ? "Pause" : "Play"} onClick={(e) => (e.stopPropagation(), cmd("toggle"))}>
            {m.playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
          </button>
          <button type="button" title="Next" onClick={(e) => (e.stopPropagation(), cmd("next"))}>
            <SkipForward size={14} fill="currentColor" />
          </button>
        </div>
      </div>
    </>
  );
}

export const tool: ToolDef = {
  key: "media",
  name: "Now playing",
  icon: Music2,
  span: "w",
  Face: MediaFace,
  keywords: "music spotify song",
};
