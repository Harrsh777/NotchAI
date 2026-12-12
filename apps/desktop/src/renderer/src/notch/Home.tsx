import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { activate, stop, useMeeting } from "../lib/meeting";
import { openSettingsPage, useSignals } from "../lib/signals";
import { sanitizeSignals } from "../../../shared/signals";
import { Battery, BatteryCharging, BatteryLow, Bluetooth, Check, Crown, Eye, EyeOff, Headphones, Mic, Wifi, WifiOff, Pencil, Pin, PinOff, Home as HomeIcon, Plus, Settings, Sparkles, X } from "lucide-react";
import { sanitizeTiles } from "../../../shared/tiles";
import { moveOnto, moveToPage } from "../../../shared/tileorder";
import type { MediaState } from "../../../shared/types";
import { useNow } from "../lib/hooks";
import { useNotch } from "./context";
import { cellsOf, useLocal, type ToolDef } from "./kit";
import { arrangeTiles, paginate, useAllTools } from "./registry";
import { HomePet, usePetSide } from "./tools/pet";

/** Width of the expanded home screen. */
export const HOME_W = 800;
export const HOME_H = 300;

export function homeWidth() {
  return HOME_W;
}

/** Tools shown in the dock until the user picks their own. */
const DEFAULT_DOCK = ["screentime", "clipboard", "todo", "reminders", "notes", "calc", "convert", "links", "weather", "timer"];
const launchable = (t: ToolDef) => !!(t.View || t.opens || t.action);

/** A thin row of icons along the bottom: one click to any tool. The + button chooses which tools live here. */
function Dock({ tools, hiddenKeys, disabled, onHome, onOpen }: { tools: ToolDef[]; hiddenKeys: string[]; disabled: boolean; onHome: () => void; onOpen: (t: ToolDef) => void }) {
  const [saved, setSaved] = useLocal<string[] | null>("dock", null);
  const [manage, setManage] = useState(false);
  const usable = tools.filter((t) => launchable(t) && !hiddenKeys.includes(t.key));
  const keys = Array.isArray(saved) ? saved : DEFAULT_DOCK;
  const items = keys.map((k) => usable.find((t) => t.key === k)).filter((t): t is ToolDef => !!t);
  const toggle = (k: string) => setSaved(keys.includes(k) ? keys.filter((x) => x !== k) : [...keys, k]);
  return (
    <div className="dock-wrap">
      {manage && (
        <div className="dock-pop" role="dialog" aria-label="Choose dock tools">
          <span className="dock-pop-t">Show in dock</span>
          <div className="dock-grid">
            {usable.map((t) => (
              <button key={t.key} type="button" className={`dock-i${keys.includes(t.key) ? " on" : ""}`} title={`${keys.includes(t.key) ? "Remove" : "Add"} ${t.name}`} aria-pressed={keys.includes(t.key)} onClick={() => toggle(t.key)}>
                <t.icon size={16} strokeWidth={1.7} />
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="dock" role="toolbar" aria-label="Quick launch">
        <button type="button" className="dock-i on" title="Home" aria-label="Home" onClick={onHome}>
          <HomeIcon size={16} strokeWidth={1.7} />
        </button>
        {items.map((t) => (
          <button key={t.key} type="button" className="dock-i" title={t.name} aria-label={t.name} disabled={disabled} onClick={() => onOpen(t)}>
            <t.icon size={16} strokeWidth={1.7} />
          </button>
        ))}
        <span className="dock-sep" />
        <button type="button" className={`dock-i${manage ? " on" : ""}`} title={manage ? "Done" : "Add or remove dock tools"} aria-label="Customize dock" onClick={() => setManage((m) => !m)}>
          {manage ? <Check size={16} strokeWidth={1.7} /> : <Plus size={16} strokeWidth={1.7} />}
        </button>
      </div>
    </div>
  );
}

/** The home screen: a paged grid of live tiles, like a tiny launcher hanging from the camera. */
export function Home(_props: { media: MediaState }) {
  const n = useNotch();
  const { pinned, setPinned, openTool, open, flash, settings } = n;
  const [ask, setAsk] = useState("");
  const meet = useMeeting();
  const sig = useSignals();
  const sg = sanitizeSignals(settings.signals);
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
  const [overDot, setOverDot] = useState<number | null>(null);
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
    let dot: number | null = null;
    const cells = (k: string) => cellsOf(tools.find((x) => x.key === k) ?? {});
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      if (!moved) {
        moved = true;
        setDragKey(t.key);
      }
      setGhost({ x: ev.clientX, y: ev.clientY, name: t.name });
      const hit = document.elementFromPoint(ev.clientX, ev.clientY);
      const dotEl = hit?.closest<HTMLElement>("[data-dot]");
      dot = dotEl ? Number(dotEl.dataset.dot) : null;
      const el = hit?.closest<HTMLElement>("[data-tk]");
      over = !dotEl && el?.dataset.tk && el.dataset.tk !== t.key ? el.dataset.tk : null;
      setOverKey(over);
      setOverDot(dot);
      // Hover a page dot, or hold near the left or right edge, to carry the tile to that page.
      const r = pagesRef.current?.getBoundingClientRect();
      window.clearTimeout(flipTimer.current);
      if (dot !== null) {
        const target = dot;
        flipTimer.current = window.setTimeout(() => setPage(target), 250);
      } else if (r && (ev.clientX < r.left + 64 || ev.clientX > r.right - 64)) {
        const dir = ev.clientX < r.left + 64 ? -1 : 1;
        flipTimer.current = window.setTimeout(() => setPage((p) => Math.max(0, Math.min(last, p + dir))), 300);
      }
    };
    const done = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", done);
      window.removeEventListener("pointercancel", done);
      window.clearTimeout(flipTimer.current);
      setDragKey(null);
      setOverKey(null);
      setOverDot(null);
      setGhost(null);
      if (!moved) return;
      const keys = tools.map((x) => x.key);
      if (dot !== null) saveTiles(moveToPage(keys, t.key, dot, cells), hidden);
      else if (over) saveTiles(moveOnto(keys, t.key, over), hidden);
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
        <div className="h-sys">
          {sg.battery && sig.snap?.battery && (
            <button className={`schip${sig.snap.battery.percent <= 20 && !sig.snap.battery.plugged ? " warn" : ""}`} title={`Battery ${sig.snap.battery.percent}%${sig.snap.battery.plugged ? " · plugged in" : ""}. Click for battery settings`} onClick={() => openSettingsPage("battery")}>
              {sig.snap.battery.plugged ? <BatteryCharging size={14} /> : sig.snap.battery.percent <= 20 ? <BatteryLow size={14} /> : <Battery size={14} />}
              <span>{sig.snap.battery.percent}%</span>
            </button>
          )}
          {sg.wifi && sig.snap && (
            <button className={`schip${sig.snap.wifi.connected ? "" : " off"}`} title={sig.snap.wifi.connected ? `Wi-Fi: ${sig.snap.wifi.ssid}. Click to open Wi-Fi settings` : "Wi-Fi is not connected. Click to open Wi-Fi settings"} onClick={() => openSettingsPage("wifi")}>
              {sig.snap.wifi.connected ? <Wifi size={14} /> : <WifiOff size={14} />}
              <span>{sig.snap.wifi.connected ? sig.snap.wifi.ssid : "Offline"}</span>
            </button>
          )}
          {sg.bluetooth && (
            <button className="schip" title="Bluetooth settings" aria-label="Bluetooth settings" onClick={() => openSettingsPage("bluetooth")}>
              <Bluetooth size={14} />
            </button>
          )}
          {sg.plan && sig.plan && (
            <button className={`schip plan ${sig.plan}`} title={sig.plan === "free" ? "You are on the Free plan. Click to see Pro" : "You are a Pro member. Click to manage your plan"} onClick={() => void window.notch.studio.open("billing")}>
              <Crown size={13} />
              <span>{sig.plan === "free" ? "Free · Upgrade" : sig.plan === "pro" ? "Pro" : "Enterprise"}</span>
            </button>
          )}
        </div>
        <div className="h-act">
          <button className={`hbtn${edit ? " on" : ""}`} title={edit ? "Done" : "Rearrange or remove tiles"} aria-label="Edit tiles" onClick={() => setEdit(!edit)}>
            {edit ? <Check size={14} /> : <Pencil size={14} />}
          </button>
          <button className="hbtn" title="Ask Luma" onClick={() => open("copilot")}>
            <Sparkles size={14} />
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
        <button
          type="button"
          className={`hbtn hmeet${meet.status !== "idle" ? " on" : ""}${meet.detected ? " call" : ""}`}
          title={meet.status !== "idle" ? (meet.auto ? "Stop hearing the meeting" : "Taking notes. Click to also answer questions") : meet.detected ? `${meet.detected.app} meeting going on. Click to hear it and answer questions` : "Active meeting hearing: listen to the PC's sound and answer questions fast"}
          aria-label="Active meeting hearing"
          onClick={() => {
            // A notes-only session (started by the detector) switches to answering; a session that is already answering stops.
            if (meet.status !== "idle" && meet.auto) return stop();
            activate(); // first, while the click still counts as a user gesture (capturing the PC's sound needs one)
            openTool("meeting");
          }}
        >
          <Headphones size={14} />
          {meet.status !== "idle" ? <span>Hearing</span> : meet.detected ? <span>In a call</span> : null}
        </button>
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
            Drag a tile to reorder, or drop it on a page dot to move it there · {hidden.length ? <button type="button" className="linkbtn" onClick={() => saveTiles(tools.map((t) => t.key), [])}>Restore {hidden.length} removed</button> : "× removes a tile; bring it back in Settings"}
          </span>
        ) : (
          <span id="flabel">{label}</span>
        )}
        <div className={`dots${edit ? " editing" : ""}`}>
          {pages.map((_, i) => (
            <button key={i} data-dot={i} className={`${i === at ? "on" : ""}${overDot === i ? " drop-on" : ""}`} onClick={() => setPage(i)} aria-label={`Page ${i + 1}`} title={dragKey ? `Move here (page ${i + 1})` : `Page ${i + 1}`}>
              {edit ? i + 1 : null}
            </button>
          ))}
        </div>
      </div>
      <Dock tools={all} hiddenKeys={hidden} disabled={edit} onHome={() => setPage(0)} onOpen={click} />
      {ghost && createPortal(<div className="tile-ghost" style={{ left: ghost.x, top: ghost.y }}>{ghost.name}</div>, document.body)}
    </div>
  );
}
