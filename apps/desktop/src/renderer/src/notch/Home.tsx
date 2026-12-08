import { useEffect, useMemo, useRef, useState } from "react";
import { Pin, PinOff, Plus, Search, Sparkles } from "lucide-react";
import type { MediaState } from "../../../shared/types";
import { useNow } from "../lib/hooks";
import { useNotch } from "./context";
import type { ToolDef } from "./kit";
import { paginate, useAllTools } from "./registry";

/** Width of the expanded home screen. */
export const HOME_W = 800;
export const HOME_H = 300;

export function homeWidth() {
  return HOME_W;
}

/** The home screen: a paged grid of live tiles, like a tiny launcher hanging from the camera. */
export function Home(_props: { media: MediaState }) {
  const n = useNotch();
  const { pinned, setPinned, openTool, open, flash } = n;
  const tools = useAllTools();
  const pages = useMemo(() => paginate(tools), [tools]);
  const [page, setPage] = useState(0);
  const [label, setLabel] = useState("");
  const wheelLock = useRef(0);
  const now = useNow(60_000);
  const last = pages.length - 1;
  const at = Math.min(page, last);

  useEffect(() => {
    if (page > last) setPage(last);
  }, [page, last]);

  const click = (t: ToolDef) => {
    if (t.action) return t.action(n);
    if (t.opens) return open(t.opens);
    if (t.View) return openTool(t.key);
  };

  return (
    <div className="nx nxh">
      <div className="h-head">
        <span className="h-date">{now.toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long" })}</span>
        <div className="h-act">
          <button className="hbtn" title="Ask Luma" onClick={() => open("copilot")}>
            <Sparkles size={14} />
          </button>
          <button className="hbtn" title="Search (Ctrl K)" onClick={() => openTool("search")}>
            <Search size={14} />
            <kbd>Ctrl K</kbd>
          </button>
          <button
            className={`hbtn${pinned ? " on" : ""}`}
            title="Keep open"
            onClick={() => {
              setPinned(!pinned);
              flash(pinned ? "Notch folds away on leave" : "Notch stays open", "ok", 1400);
            }}
          >
            {pinned ? <PinOff size={14} /> : <Pin size={14} />}
          </button>
        </div>
      </div>
      <div
        className="pages"
        onWheel={(e) => {
          const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
          if (Math.abs(d) < 12 || Date.now() < wheelLock.current) return;
          wheelLock.current = Date.now() + 550;
          setPage((p) => Math.max(0, Math.min(last, p + (d > 0 ? 1 : -1))));
        }}
      >
        <div className="track" style={{ transform: `translateX(${-at * 100}%)` }} onMouseLeave={() => setLabel("")}>
          {pages.map((p, i) => (
            <div className="page" key={i}>
              {p.map((t, j) =>
                t === "ghost" ? (
                  <div key={`g${j}`} className="tile ghost" title="Add your own tile" onClick={() => openTool("build")}>
                    <Plus size={16} />
                  </div>
                ) : (
                  <div
                    key={t.key}
                    className={`tile${t.span ? ` ${t.span}` : ""}${t.Face ? "" : " icon"}`}
                    onMouseEnter={() => setLabel(t.name)}
                    onClick={() => click(t)}
                  >
                    {t.Face ? <t.Face /> : <t.icon size={22} strokeWidth={1.7} />}
                  </div>
                ),
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="h-foot">
        <span id="flabel">{label}</span>
        <div className="dots">
          {pages.map((_, i) => (
            <button key={i} className={i === at ? "on" : ""} onClick={() => setPage(i)} aria-label={`Page ${i + 1}`} />
          ))}
        </div>
      </div>
    </div>
  );
}
