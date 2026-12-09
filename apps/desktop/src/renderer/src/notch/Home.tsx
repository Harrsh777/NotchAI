import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Eye, EyeOff, Mic, Pencil, Pin, PinOff, Plus, Search, Settings, Sparkles, X } from "lucide-react";
import { sanitizeTiles } from "../../../shared/tiles";
import type { MediaState } from "../../../shared/types";
import { useNow } from "../lib/hooks";
import { useNotch } from "./context";
import type { ToolDef } from "./kit";
import { arrangeTiles, paginate, useAllTools } from "./registry";
import { HomePet, usePetSide } from "./tools/pet";

/** Width of the expanded home screen. */
export const HOME_W = 800;
export const HOME_H = 300;

export function homeWidth() {
  return HOME_W;
}

/** The home screen: a paged grid of live tiles, like a tiny launcher hanging from the camera. */
export function Home(_props: { media: MediaState }) {
  const n = useNotch();
  const { pinned, setPinned, openTool, open, flash, settings } = n;
  const [ask, setAsk] = useState("");
  const all = useAllTools();
  const tools = useMemo(() => arrangeTiles(all, settings.tiles), [all, settings.tiles]);
  const pages = useMemo(() => paginate(tools), [tools]);
  const [page, setPage] = useState(0);
  const [label, setLabel] = useState("");
  const wheelLock = useRef(0);
  const now = useNow(60_000);
  const [petSide] = usePetSide();
  const last = pages.length - 1;
  const [edit, setEdit] = useState(false);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number; name: string } | null>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const flipTimer = useRef(0);
  const { hidden } = sanitizeTiles(settings.tiles);
  const at = Math.min(page, last);

  useEffect(() => {
    if (page > last) setPage(last);
  }, [page, last]);

  /** Saves the visible order; removed tiles are kept at the end so they can be switched back on. */
  const saveTiles = (visible: string[], nextHidden: string[]) => {
    const order = [...visible, ...nextHidden.filter((k) => !visible.includes(k))];
    void window.notch.store.updateSettings({ tiles: { order, hidden: nextHidden } });
  };
  const removeTile = (key: string) => saveTiles(tools.map((t) => t.key).filter((k) => k !== key), [...hidden.filter((k) => k !== key), key]);

  const startDrag = (e: React.PointerEvent, t: ToolDef) => {
    if (!edit || e.button !== 0 || (e.target as Element).closest(".tile-x")) return;
    const sx = e.clientX;
    const sy = e.clientY;
    let moved = false;
    let over: string | null = null;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      if (!moved) {
        moved = true;
        setDragKey(t.key);
      }
      setGhost({ x: ev.clientX, y: ev.clientY, name: t.name });
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-tk]");
      over = el?.dataset.tk && el.dataset.tk !== t.key ? el.dataset.tk : null;
      setOverKey(over);
      // Hold near the left or right edge to carry the tile to the next page.
      const r = pagesRef.current?.getBoundingClientRect();
      window.clearTimeout(flipTimer.current);
      if (r && (ev.clientX < r.left + 40 || ev.clientX > r.right - 40)) {
        const dir = ev.clientX < r.left + 40 ? -1 : 1;
        flipTimer.current = window.setTimeout(() => setPage((p) => Math.max(0, Math.min(last, p + dir))), 450);
      }
    };
    const done = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", done);
      window.removeEventListener("pointercancel", done);
      window.clearTimeout(flipTimer.current);
      setDragKey(null);
      setOverKey(null);
      setGhost(null);
      if (moved && over) {
        const keys = tools.map((x) => x.key);
        keys.splice(keys.indexOf(t.key), 1);
        keys.splice(keys.indexOf(over), 0, t.key);
        saveTiles(keys, hidden);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", done);
    window.addEventListener("pointercancel", done);
  };

  useEffect(() => () => window.clearTimeout(flipTimer.current), []);

  const click = (t: ToolDef) => {
    if (edit) return;
    if (t.action) return t.action(n);
    if (t.opens) return open(t.opens);
    if (t.View) return openTool(t.key);
  };

  return (
    <div className="nx nxh">
      <div className="h-head">
        <span className="h-date">{now.toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long" })}</span>
        <div className="h-act">
          <button className={`hbtn${edit ? " on" : ""}`} title={edit ? "Done" : "Rearrange or remove tiles"} aria-label="Edit tiles" onClick={() => setEdit(!edit)}>
            {edit ? <Check size={14} /> : <Pencil size={14} />}
          </button>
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
          <button className="hbtn" title="Settings" aria-label="Settings" onClick={() => void window.notch.studio.open("settings")}>
            <Settings size={14} />
          </button>
        </div>
      </div>
      <div className="h-row">
      {petSide === "left" && <HomePet side="left" onOpen={() => openTool("pet")} />}
      <form
        className="h-ask"
        onSubmit={(e) => {
          e.preventDefault();
          const q = ask.trim();
          setAsk("");
          open("copilot", q ? { initialText: q } : undefined);
        }}
      >
        <Sparkles size={15} />
        <input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Ask Luma or type a command…" aria-label="Ask Luma or type a command" spellCheck={false} maxLength={2000} />
        <button type="button" className="hbtn" title="Ask by voice" aria-label="Ask by voice" onClick={() => open("copilot", { autoListen: true })}>
          <Mic size={14} />
        </button>
      </form>
      {petSide === "right" && <HomePet side="right" onOpen={() => openTool("pet")} />}
      </div>
      <div
        ref={pagesRef}
        className={`pages${edit ? " editing" : ""}`}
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
                  <div key={`g${j}`} className="tile ghost" title="Add your own tile" onClick={() => !edit && openTool("build")}>
                    <Plus size={16} />
                  </div>
                ) : (
                  <div
                    key={t.key}
                    data-tk={t.key}
                    className={`tile${t.span ? ` ${t.span}` : ""}${t.Face ? "" : " icon"}${edit ? " wiggle" : ""}${dragKey === t.key ? " dragging" : ""}${overKey === t.key ? " drop-on" : ""}`}
                    onMouseEnter={() => setLabel(t.name)}
                    onPointerDown={(e) => startDrag(e, t)}
                    onClick={() => click(t)}
                  >
                    {t.Face ? <t.Face /> : <t.icon size={22} strokeWidth={1.7} />}
                    {edit && (
                      <button type="button" className="tile-x" title={`Remove ${t.name}`} aria-label={`Remove ${t.name}`} onClick={(e) => { e.stopPropagation(); removeTile(t.key); }}>
                        <X size={11} strokeWidth={3} />
                      </button>
                    )}
                  </div>
                ),
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="h-foot">
        <span className="h-note" title={settings.hideFromCapture ? "NotchAI is excluded from screen shares and recordings." : "Turn on “Hide from screen capture” in Settings to keep the notch out of screen shares."}>
          {settings.hideFromCapture ? <EyeOff size={11} /> : <Eye size={11} />}
          {settings.hideFromCapture ? "Hidden from screen share" : "Visible in screen share"}
        </span>
        {edit ? (
          <span id="flabel" className="edit-note">
            Drag to reorder · {hidden.length ? <button type="button" className="linkbtn" onClick={() => saveTiles(tools.map((t) => t.key), [])}>Restore {hidden.length} removed</button> : "× removes a tile; bring it back in Settings"}
          </span>
        ) : (
          <span id="flabel">{label}</span>
        )}
        <div className="dots">
          {pages.map((_, i) => (
            <button key={i} className={i === at ? "on" : ""} onClick={() => setPage(i)} aria-label={`Page ${i + 1}`} />
          ))}
        </div>
      </div>
      {ghost && createPortal(<div className="tile-ghost" style={{ left: ghost.x, top: ghost.y }}>{ghost.name}</div>, document.body)}
    </div>
  );
}
