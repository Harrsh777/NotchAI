import { useEffect, useRef, useState } from "react";
import { FileUp, Minus, NotebookPen, Pause, Play, Plus, RotateCcw, ScrollText, Sparkles, Timer as TimerIcon, Video, X } from "lucide-react";
import { useNow } from "../../lib/hooks";
import { formatDuration, wordCount } from "../../lib/script";
import { awardXP, fmtT, Seg, ToolActions, useLocal, type ToolDef } from "../kit";
import { useNotch } from "../context";

const PLAY = <Play size={14} fill="currentColor" />;
const PAUSE = <Pause size={14} fill="currentColor" />;

/* ---------------- Teleprompter ---------------- */

function TeleprompterFace() {
  const { snap, startScript } = useNotch();
  const s = snap.scripts.find((x) => x.id === snap.settings.activeScriptId) ?? snap.scripts[0];
  const n = s ? wordCount(s.body) : 0;
  return (
    <>
      <div className="fh">
        <ScrollText size={13} />
        <span>Teleprompter</span>
        <span className="fh-r">{n ? `${n} words · ${formatDuration((n / snap.settings.prompter.wpm) * 60)}` : ""}</span>
      </div>
      <div className="tpf">
        <div className="tpf-t">{s?.title || "No script yet"}</div>
        <button
          className="golive"
          disabled={!s}
          onClick={(e) => {
            e.stopPropagation();
            if (s) startScript(s);
          }}
        >
          {PLAY}
          <span>Go live</span>
        </button>
      </div>
    </>
  );
}

function TeleprompterView() {
  const { snap, startScript, flash } = useNotch();
  const api = window.notch.store;
  const [curId, setCurId] = useState<string | null>(snap.settings.activeScriptId ?? snap.scripts[0]?.id ?? null);
  const cur = snap.scripts.find((s) => s.id === curId) ?? snap.scripts[0];
  const [title, setTitle] = useState(cur?.title ?? "");
  const [body, setBody] = useState(cur?.body ?? "");
  const loadedFor = useRef(cur?.id);
  const wpm = snap.settings.prompter.wpm;
  const voice = snap.settings.prompter.voiceFollow;

  // Switching scripts loads them into the editor; edits are saved a moment after typing stops.
  useEffect(() => {
    if (cur && loadedFor.current !== cur.id) {
      loadedFor.current = cur.id;
      setTitle(cur.title);
      setBody(cur.body);
    }
  }, [cur]);
  useEffect(() => {
    if (!cur || (title === cur.title && body === cur.body)) return;
    const t = setTimeout(() => void api.upsertScript({ id: cur.id, title: title || "Untitled script", body }), 500);
    return () => clearTimeout(t);
  }, [title, body, cur, api]);

  const create = async () => {
    const s = await api.upsertScript({ title: "Untitled script", body: "" });
    setCurId(s.id);
  };
  const remove = async (id: string) => {
    if (snap.scripts.length < 2) return flash("Keep at least one script", "warn");
    await api.deleteScript(id);
    if (curId === id) setCurId(null);
  };
  const n = wordCount(body);
  return (
    <div className="tps">
      <div className="tps-tray">
        <div className="tray-h">
          <span>Scripts</span>
          <button className="iconbtn sm" title="New script" onClick={create}>
            <Plus size={14} />
          </button>
        </div>
        <div className="tray-list">
          {snap.scripts.map((s) => (
            <div key={s.id} className={`tray-i${s.id === cur?.id ? " on" : ""}`} onClick={() => setCurId(s.id)}>
              <ScrollText size={14} />
              <div>
                <b>{s.title || "Untitled"}</b>
                <span>{wordCount(s.body)} words</span>
              </div>
              <button
                className="iconbtn sm"
                title="Delete"
                onClick={(e) => {
                  e.stopPropagation();
                  void remove(s.id);
                }}
              >
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
      </div>
      <div className="tps-ed">
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Script title" />
        <textarea className="input" value={body} onChange={(e) => setBody(e.target.value)} spellCheck={false} placeholder="Paste or write your script. Wrap words in **double asterisks** to emphasise them." />
        <div className="tps-bar">
          <span className="v-meta">
            {n} words · {fmtT((n / wpm) * 60)}
          </span>
          <span className="sp" />
          <Seg
            value={String(wpm)}
            options={[110, 130, 140, 160, 180].map((w) => ({ v: String(w), label: w }))}
            onChange={(v) => void window.notch.store.updateSettings({ prompter: { wpm: Number(v) } })}
          />
          <span className="v-meta">wpm</span>
          <label className="vf">
            Voice follow
            <button type="button" className={`toggle${voice ? " on" : ""}`} onClick={() => void window.notch.store.updateSettings({ prompter: { voiceFollow: !voice } })} />
          </label>
          <button className="btn primary" disabled={!cur} onClick={() => cur && startScript(cur)}>
            {PLAY}Go live
          </button>
        </div>
      </div>
    </div>
  );
}

export const teleprompter: ToolDef = { key: "teleprompter", name: "Teleprompter", icon: ScrollText, span: "w", Face: TeleprompterFace, View: TeleprompterView, size: [840, 400], keywords: "script read present" };

/* ---------------- Ask Luma / Notes / Drop / Mirror: open the full views ---------------- */

export const luma: ToolDef = { key: "luma", name: "Ask Luma", icon: Sparkles, opens: "copilot", keywords: "ai assistant chat" };
export const mirror: ToolDef = { key: "mirror", name: "Mirror", icon: Video, opens: "mirror", keywords: "camera" };

function NotesFace() {
  const { snap } = useNotch();
  const first = snap.notes[0]?.text.trim().split("\n")[0] ?? "";
  return (
    <>
      <div className="fh">
        <NotebookPen size={13} />
        <span>Notes</span>
        <span className="fh-r">{snap.notes.length || ""}</span>
      </div>
      <div className="f-bot">
        <span className="clamp">{first || "Write or dictate something"}</span>
      </div>
    </>
  );
}
export const notes: ToolDef = { key: "notes", name: "Notes", icon: NotebookPen, Face: NotesFace, opens: "note", keywords: "dictate quick note" };

function DropFace() {
  return (
    <div className="ring-row">
      <FileUp size={22} style={{ color: "var(--accent)" }} />
      <div className="ring-t">
        <b>NotchDrop</b>
        <span>Drop a file to convert, summarise or ask AI</span>
      </div>
    </div>
  );
}
export const drop: ToolDef = { key: "drop", name: "NotchDrop", icon: FileUp, span: "w", Face: DropFace, opens: "drop", keywords: "file convert summarize transcribe" };

/* ---------------- Timer (uses the notch's own timers, so voice commands and the tile agree) ---------------- */

function TimerFace() {
  const { timers, runIntent, flash } = useNotch();
  const [dur, setDur] = useLocal("tdur", 1500);
  const [paused, setPaused] = useLocal<number | null>("tleft", null);
  const t = timers[0];
  const now = useNow(250);
  const running = !!t;
  const left = running ? Math.max(0, Math.ceil((t.endsAt - now.getTime()) / 1000)) : (paused ?? dur);

  const toggle = async () => {
    if (running) {
      setPaused(left);
      await runIntent({ kind: "cancel-timer" });
    } else {
      const r = await runIntent({ kind: "timer", seconds: paused ?? dur, label: "" });
      if (!r.ok) flash(r.message, "warn");
      setPaused(null);
    }
  };
  const reset = async () => {
    setPaused(null);
    if (running) await runIntent({ kind: "cancel-timer" });
  };
  const step = (d: number) => {
    if (running || paused != null) return;
    setDur(Math.min(5940, Math.max(60, dur + d)));
  };
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };
  return (
    <>
      <div className="fh">
        <TimerIcon size={13} />
        <span>Timer</span>
        <button className="mini" title="Reset" onClick={stop(reset)}>
          <RotateCcw size={12} />
        </button>
      </div>
      <div className="t-row">
        <button className="tb" disabled={running || paused != null} onClick={stop(() => step(-60))}>
          <Minus size={13} />
        </button>
        <div className="t-big">{fmtT(left)}</div>
        <button className="tb" disabled={running || paused != null} onClick={stop(() => step(60))}>
          <Plus size={13} />
        </button>
        <button className="tplay" onClick={stop(toggle)}>
          {running ? PAUSE : PLAY}
        </button>
      </div>
    </>
  );
}

/** Finishing a focus timer feeds the pet. Counted once per timer. */
function TimerEngine() {
  const { timers } = useNotch();
  const seen = useRef(new Map<string, number>());
  useEffect(() => {
    const ids = new Set(timers.map((t) => t.id));
    for (const t of timers) seen.current.set(t.id, t.endsAt);
    for (const [id, endsAt] of seen.current) {
      if (!ids.has(id)) {
        seen.current.delete(id);
        if (Date.now() >= endsAt - 1500) awardXP(25); // ran to the end (not cancelled)
      }
    }
  }, [timers]);
  return null;
}
export const timer: ToolDef = { key: "timer", name: "Timer", icon: TimerIcon, span: "w", Face: TimerFace, Engine: TimerEngine, keywords: "pomodoro focus countdown" };

