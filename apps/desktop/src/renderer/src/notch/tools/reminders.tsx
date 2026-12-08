import { useEffect, useRef, useState } from "react";
import { Bell, Plus, Trash2 } from "lucide-react";
import "../../styles/tiles-productivity.css";
import { ToolActions, awardXP, readLocal, useLocal, writeLocal, type ToolDef } from "../kit";
import { useNotch } from "../context";
import { useNow } from "../../lib/hooks";
import { ALERT_ICONS } from "../AlertPane";
import { DEFAULT_REMINDERS, collectDue, nextOcc, snoozed, soonest, until, type Reminder, type Repeat } from "./reminders-logic";

const RICONS = ["bell", "moon", "drop", "pill", "call", "walk"] as const;
const REPEAT_LABEL: Record<Repeat, string> = { once: "Once", daily: "Every day", weekdays: "Weekdays" };
const iconOf = (k: string) => ALERT_ICONS[k] ?? Bell;
const alertIcon = (k: string) => (k in ALERT_ICONS ? (k as keyof typeof ALERT_ICONS & ("bell" | "moon" | "drop" | "pill" | "call" | "walk")) : "bell");

const useRems = () => useLocal<Reminder[]>("rems", []);
const nowHM = (plusMin = 0) => {
  const d = new Date(Date.now() + plusMin * 60_000);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** Runs for the app's whole life: seeds the first-run reminders and rings whatever is due. */
function RemindersEngine() {
  const { showAlert, flash } = useNotch();
  const latest = useRef({ showAlert, flash });
  latest.current = { showAlert, flash };
  useEffect(() => {
    if (readLocal<Reminder[] | null>("rems", null) === null) writeLocal("rems", DEFAULT_REMINDERS);
    const tick = () => {
      const list = readLocal<Reminder[]>("rems", []);
      const { list: next, fired } = collectDue(list, new Date());
      if (!fired.length) return;
      writeLocal("rems", next);
      fired.forEach((r, i) => {
        // Several at the same minute: show one after the other.
        setTimeout(
          () =>
            latest.current.showAlert({
              title: r.title,
              note: r.note || "Reminder",
              time: r.time,
              icon: alertIcon(r.icon),
              onDone: () => awardXP(5),
              onSnooze: () => {
                writeLocal<Reminder[]>("rems", readLocal<Reminder[]>("rems", []).map((x) => (x.id === r.id ? snoozed(x) : x)));
                latest.current.flash("Snoozed for 5 minutes");
              },
            }),
          i * 13_000,
        );
      });
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  return null;
}

function RemFace() {
  const [rems] = useRems();
  useNow(20_000);
  const n = soonest(rems);
  const Icon = n ? iconOf(n.r.icon) : Bell;
  return (
    <>
      <div className="fh">
        <Bell size={13} />
        <span>Reminders</span>
        <span className="fh-r">{rems.filter((r) => r.on).length} on</span>
      </div>
      {n ? (
        <div className="rf">
          <div className={`rf-ic ic-${n.r.icon}`}>
            <Icon size={16} />
          </div>
          <div className="rf-t">
            <b>{n.r.title}</b>
            <span>
              {n.r.time} · {until(n.d)}
            </span>
          </div>
        </div>
      ) : (
        <div className="f-empty">No reminders set</div>
      )}
    </>
  );
}

function RemView() {
  const { showAlert, flash } = useNotch();
  const [rems, setRems] = useRems();
  const [desk, setDesk] = useLocal<boolean>("rem-notif", true);
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [time, setTime] = useState(() => nowHM(5));
  const [rep, setRep] = useState<Repeat>("daily");
  const [icon, setIcon] = useState<string>("bell");
  useNow(20_000);

  const add = () => {
    const t = title.trim();
    if (!t) return flash("Give it a title", "warn");
    setRems((p) => [...p, { id: crypto.randomUUID(), title: t.slice(0, 80), note: note.trim().slice(0, 160), time: time || "09:00", repeat: rep, icon, on: true }]);
    setTitle("");
    setNote("");
    flash("Reminder added");
  };
  const preview = () => {
    const t = title.trim();
    showAlert({ title: t || "Maghrib", note: note.trim() || (t ? "Reminder" : "It's time to pray"), time: time || "17:48", icon: alertIcon(t ? icon : "moon"), onDone: () => undefined, onSnooze: () => undefined });
  };

  return (
    <div className="rem">
      <ToolActions>
        <button type="button" className={`btn sm${desk ? "" : " ghost"}`} onClick={() => setDesk(!desk)} title="Also show a Windows notification when a reminder rings">
          <Bell size={13} />
          {desk ? "Desktop notifications on" : "Desktop notifications off"}
        </button>
      </ToolActions>
      <div className="list">
        {rems.length === 0 && (
          <div className="empty-s">
            <div>
              <Bell size={22} />
              No reminders yet
            </div>
          </div>
        )}
        {rems.map((r) => {
          const n = nextOcc(r);
          const Icon = iconOf(r.icon);
          return (
            <div className={`li rm-i${r.on ? "" : " off"}`} key={r.id}>
              <div className={`rf-ic ic-${r.icon}`}>
                <Icon size={16} />
              </div>
              <div className="li-main">
                <div className="t">{r.title}</div>
                <span className="li-sub">
                  {r.note ? r.note + " · " : ""}
                  {REPEAT_LABEL[r.repeat]}
                  {n ? " · " + until(n) : ""}
                </span>
              </div>
              <span className="rm-time">{r.time}</span>
              <button type="button" role="switch" aria-checked={r.on} aria-label={`${r.title} on or off`} className={`toggle sm${r.on ? " on" : ""}`} style={{ marginLeft: 8 }} onClick={() => setRems((p) => p.map((x) => (x.id === r.id ? { ...x, on: !x.on, snooze: 0 } : x)))} />
              <button type="button" className="iconbtn sm" title="Delete" aria-label="Delete reminder" onClick={() => setRems((p) => p.filter((x) => x.id !== r.id))}>
                <Trash2 size={12} />
              </button>
            </div>
          );
        })}
      </div>
      <div className="rem-form">
        <div className="pi-lbl">New reminder</div>
        <input className="input" placeholder="Title, like Drink water" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <input className="input" placeholder="Note (optional)" value={note} maxLength={160} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <div className="b-row">
          <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} style={{ width: 122, flex: "none" }} />
          <div className="seg">
            {(["once", "daily", "weekdays"] as Repeat[]).map((v) => (
              <button key={v} type="button" className={rep === v ? "on" : ""} onClick={() => setRep(v)}>
                {v[0].toUpperCase() + v.slice(1)}
              </button>
            ))}
          </div>
        </div>
        <div className="rm-icons">
          {RICONS.map((i) => {
            const Icon = iconOf(i);
            return (
              <button key={i} type="button" className={`${icon === i ? "on " : ""}ic-${i}`} title={i} aria-label={i} onClick={() => setIcon(i)}>
                <Icon size={15} />
              </button>
            );
          })}
        </div>
        <div className="b-row" style={{ marginTop: "auto" }}>
          <button type="button" className="btn primary" style={{ flex: 1 }} onClick={add}>
            <Plus size={13} />
            Add reminder
          </button>
          <button type="button" className="btn" onClick={preview}>
            Preview
          </button>
        </div>
      </div>
    </div>
  );
}

export const tool: ToolDef = {
  key: "reminders",
  name: "Reminders",
  icon: Bell,
  span: "w",
  size: [840, 350],
  Face: RemFace,
  View: RemView,
  Engine: RemindersEngine,
  keywords: "alarm alert remind",
};
