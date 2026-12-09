import { useEffect, useRef, useState } from "react";
import { Bell, Calculator, Cloud, Code2, Folder, Home, ListTodo, Mic, Music, NotebookPen, Phone, Pipette, QrCode, Search, Send, Smartphone, Timer, Upload, Wallpaper, X, ChevronLeft, Clipboard } from "lucide-react";
import { fmtB, type ToolDef } from "../kit";
import { useNotch } from "../context";
import { makeQR } from "./qrsvg";
import "../../styles/tiles-capture.css";

/*
 * Phone link is an interface PREVIEW (as in the V4 prototype): there is no NotchAI phone app yet, so nothing here
 * talks to a phone. Everything shown is sample content and says so. No networking.
 */

interface Alert {
  a: string;
  app: string;
  t: string;
  x: string;
  time: string;
}
const SAMPLE_ALERTS: Alert[] = [
  { a: "M", app: "Messages", t: "Riya", x: "Are we still on for 7?", time: "2m" },
  { a: "C", app: "Calendar", t: "Client call", x: "11:30 – 12:00 · Video meeting", time: "15m" },
  { a: "B", app: "Bank", t: "Payment received", x: "₹12,000 credited to your account", time: "1h" },
  { a: "@", app: "Mail", t: "Invoice #1042", x: "Your invoice is ready to download", time: "3h" },
];
const APPS = [Phone, Mic, Music, Calculator, QrCode, NotebookPen, Wallpaper, Search, Cloud, Bell, Pipette, Timer, Folder, Send, Code2, ListTodo];

interface Transfer {
  id: number;
  name: string;
  size: number;
  p: number;
}

// Kept between openings, like the prototype's module state.
let tab: "files" | "alerts" | "setup" = "files";
let mirror = false;
let alerts = SAMPLE_ALERTS;
const PAIR = "notchai://pair?preview=1";

function PhoneView() {
  const { flash } = useNotch();
  const [, force] = useState(0);
  const rerender = () => force((n) => n + 1);
  const [now, setNow] = useState(() => new Date());
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [text, setText] = useState("");
  const ids = useRef(0);

  useEffect(() => {
    const iv = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(iv);
  }, []);

  // A pretend transfer: it animates so you can see how it will look, then says plainly that nothing was sent.
  const sample = (name: string, size: number) => {
    const id = ++ids.current;
    setTransfers((t) => [{ id, name, size, p: 0 }, ...t].slice(0, 6));
    const iv = setInterval(() => {
      setTransfers((list) => list.map((x) => (x.id === id ? { ...x, p: Math.min(100, x.p + 8 + Math.random() * 20) } : x)));
    }, 160);
    setTimeout(() => clearInterval(iv), 2200);
    flash("Preview only: nothing was sent", "warn");
  };

  const setTab = (t: typeof tab) => {
    tab = t;
    rerender();
  };
  const send = () => {
    const v = text.trim();
    if (!v) return;
    sample(`Text · ${v.slice(0, 30)}`, v.length);
    setText("");
  };

  return (
    <>
      <span className="v-meta preview-pill" title="This is how Phone link will look. It needs the NotchAI phone app, which doesn't exist yet.">
        Preview
      </span>
      <div className="phone">
        <div className="ph-left">
          <div className="ph-dev">
            <div className="ph-scr">
              <div className="ph-isl" />
              {mirror ? (
                <div className="ph-apps">
                  {APPS.map((I, i) => (
                    <i key={i}>
                      <I size={13} />
                    </i>
                  ))}
                </div>
              ) : (
                <>
                  <div className="ph-time">{now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</div>
                  <div className="ph-date">{now.toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long" })}</div>
                </>
              )}
            </div>
          </div>
          <div className="ph-nav">
            <button type="button" className="iconbtn sm" title="Lock screen" onClick={() => ((mirror = false), rerender())}>
              <ChevronLeft size={14} />
            </button>
            <button type="button" className="iconbtn sm" title="Home screen" onClick={() => ((mirror = true), rerender())}>
              <Home size={14} />
            </button>
            <button type="button" className="iconbtn sm" title="Notifications" onClick={() => setTab("alerts")}>
              <Bell size={14} />
            </button>
          </div>
        </div>
        <div className="ph-right">
          <div>
            <div className="seg">
              {(["files", "alerts", "setup"] as const).map((t) => (
                <button key={t} type="button" className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
                  {t[0].toUpperCase() + t.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <div className="ph-body">
            {tab === "files" && (
              <>
                <div className="card">
                  <span style={{ color: "var(--text-2)" }}>
                    <Smartphone size={18} />
                  </span>
                  <div>
                    <b>Sample phone</b>
                    <span>Not connected · preview only</span>
                  </div>
                  <i className="okdot off" />
                </div>
                <div className="dz">
                  <Upload size={18} />
                  <span>Try the layout: drop files or choose some</span>
                  <label className="btn sm">
                    <Folder size={13} />
                    Choose files
                    <input
                      type="file"
                      multiple
                      hidden
                      onChange={(e) => {
                        Array.from(e.target.files ?? []).forEach((f) => sample(f.name, f.size));
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>
                <div className="sendrow">
                  <span>
                    <Clipboard size={14} />
                    Send text
                  </span>
                  <input className="input" placeholder="Type or paste text" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} />
                  <button type="button" className="btn primary sm" onClick={send}>
                    <Send size={12} />
                    Send
                  </button>
                </div>
                <div className="tlabel">Transfers (sample)</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                  {transfers.length ? (
                    transfers.map((t) => (
                      <div className="tr" key={t.id} title={fmtB(t.size)}>
                        <span className="tr-n">{t.name}</span>
                        <div className="track-bar">
                          <i style={{ width: `${t.p}%`, background: "var(--accent)" }} />
                        </div>
                        <span className="tr-s tr-wide">{t.p >= 100 ? "Preview" : `${Math.round(t.p)}%`}</span>
                      </div>
                    ))
                  ) : (
                    <div className="tr-empty">
                      <Send size={13} />
                      Nothing sent yet
                    </div>
                  )}
                </div>
              </>
            )}
            {tab === "alerts" && (
              <>
                <div className="ph-sample">Sample notifications. Your phone's alerts will show up here once pairing is live.</div>
                {alerts.length ? (
                  <>
                    <div style={{ display: "flex", justifyContent: "flex-end" }}>
                      <button type="button" className="btn sm ghost" onClick={() => ((alerts = []), rerender())}>
                        Clear all
                      </button>
                    </div>
                    {alerts.map((n, i) => (
                      <div className="ntf" key={n.t + n.time}>
                        <div className="ap">{n.a}</div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <b>
                            {n.t}
                            <small>
                              {n.app} · {n.time}
                            </small>
                          </b>
                          <p>{n.x}</p>
                        </div>
                        <button type="button" className="iconbtn sm" title="Dismiss" onClick={() => ((alerts = alerts.filter((_, j) => j !== i)), rerender())}>
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </>
                ) : (
                  <div className="empty-s">
                    <div>
                      <Bell size={22} />
                      No notifications from your phone
                      <br />
                      <button type="button" className="btn sm" style={{ marginTop: 10 }} onClick={() => ((alerts = SAMPLE_ALERTS), rerender())}>
                        Show the samples again
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
            {tab === "setup" && (
              <div className="setup">
                <div className="qrbox" title="A sample code. It doesn't pair anything yet." dangerouslySetInnerHTML={{ __html: makeQR(PAIR, { style: "rounded", corner: "rounded", fg: "#111214", bg: "white" }) }} />
                <div>
                  <b style={{ fontSize: 13.5 }}>Pair your phone</b>
                  <ol>
                    <li>Install NotchAI on your phone</li>
                    <li>Open Link and scan this code</li>
                    <li>Keep both on the same Wi-Fi</li>
                  </ol>
                  <p className="note">This panel is a preview. The NotchAI phone app doesn't exist yet, so this sample code doesn't pair anything and nothing is sent or received.</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

export const tool: ToolDef = {
  key: "phone",
  name: "Phone link",
  icon: Smartphone,
  size: [820, 410],
  View: PhoneView,
  keywords: "phone android iphone send files notifications pair",
};
