import { useCallback, useEffect, useMemo, useState } from "react";
import "../../styles/tiles-productivity.css";
import { ChevronDown, ChevronRight, EyeOff, Hourglass, Minus, Pencil, Plus, RefreshCw, Settings2, Trash2 } from "lucide-react";
import { EmptyState, Toggle, ToolActions, type ToolDef } from "../kit";
import { dayTotal, fmtDuration, fmtLimit, IDLE_CHOICES, LIMIT_MAX, LIMIT_PRESETS, LIMIT_STEP, summarize, type Days, type ScreenConfig } from "../../../../shared/screentime";

interface Snap {
  config: ScreenConfig;
  supported: boolean;
  running: boolean;
  current: { app: string; tab: string | null } | null;
  keys: string[]; // newest first
  days: Days;
}

const call = <T,>(ch: string, ...a: unknown[]) => window.notch.tool.invoke(`screentime:${ch}`, ...a) as Promise<T>;

/** Loads the numbers for the last `days` days and refreshes them while the component is mounted. */
function useSnap(days: number, everyMs: number) {
  const [snap, setSnap] = useState<Snap | null>(null);
  const refresh = useCallback(() => call<Snap>("get", days).then(setSnap, () => undefined), [days]);
  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), everyMs);
    return () => clearInterval(t);
  }, [refresh, everyMs]);
  return [snap, refresh] as const;
}

/** Program icons from Windows, fetched once per name. */
const iconCache = new Map<string, string>();
function useIcons(names: string[]) {
  const [, bump] = useState(0);
  const key = names.join("\n");
  useEffect(() => {
    const missing = names.filter((n) => !iconCache.has(n));
    if (!missing.length) return;
    let live = true;
    void call<Record<string, string>>("icons", missing).then((r) => {
      for (const n of missing) iconCache.set(n, r[n] ?? "");
      if (live) bump((x) => x + 1);
    }, () => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return iconCache;
}

const AVATAR_HUES = [12, 38, 150, 200, 260, 320];
function AppIcon({ name, src }: { name: string; src?: string }) {
  if (src) return <img className="st-ico" src={src} alt="" draggable={false} />;
  const hue = AVATAR_HUES[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % AVATAR_HUES.length];
  return (
    <span className="st-ico st-av" style={{ background: `hsl(${hue} 55% 42%)` }}>
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

const dayLabel = (key: string, long = false) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en", long ? { weekday: "short", day: "numeric", month: "short" } : { weekday: "short" });
};

function ScreenFace() {
  const [snap] = useSnap(1, 30_000);
  const sum = snap ? summarize(snap.days, snap.keys) : null;
  const sub = !snap ? "…" : !snap.config.on ? "Tap to start tracking" : sum && sum.rows[0] ? `Top: ${sum.rows[0].app}` : "Nothing yet today";
  return (
    <div className="ring-row">
      <div className="ring-t">
        <b>{snap?.config.on && sum ? fmtDuration(sum.total) : "Screen time"}</b>
        <span>{sub}</span>
      </div>
    </div>
  );
}

function LimitRing({ total, limit, onClick }: { total: number; limit: number; onClick: () => void }) {
  const R = 17;
  const C = 2 * Math.PI * R;
  const frac = limit ? Math.min(1, total / limit) : 0;
  const over = limit > 0 && total > limit * 60;
  const lim = limit * 60;
  return (
    <button type="button" className="st-limit" onClick={onClick} title="Set a daily limit">
      <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r={R} fill="none" stroke="rgba(255,255,255,.14)" strokeWidth="4" />
        {limit > 0 && <circle cx="22" cy="22" r={R} fill="none" stroke={over ? "#ff6b6b" : "var(--accent)"} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${C * (over ? 1 : frac)} ${C}`} transform="rotate(-90 22 22)" />}
      </svg>
      <span className="st-limit-t">
        {limit === 0 ? (
          <>
            <b>No limit</b>
            <small>Tap to set one <Pencil size={9} /></small>
          </>
        ) : over ? (
          <>
            <b>+{fmtDuration(total - lim)} <small>over</small></b>
            <small>of {fmtLimit(limit)} limit <Pencil size={9} /></small>
          </>
        ) : (
          <>
            <b>{fmtDuration(lim - total)} <small>left</small></b>
            <small>of {fmtLimit(limit)} limit <Pencil size={9} /></small>
          </>
        )}
      </span>
    </button>
  );
}

function ScreenView() {
  const [snap, refresh] = useSnap(7, 10_000);
  const [sel, setSel] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [pop, setPop] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const keys = snap?.keys ?? [];
  const today = keys[0] ?? "";
  const day = sel && keys.includes(sel) ? sel : today;
  const sum = useMemo(() => (snap ? summarize(snap.days, [day]) : { total: 0, rows: [] }), [snap, day]);
  const icons = useIcons(sum.rows.map((r) => r.app));

  const setCfg = (patch: Partial<ScreenConfig>) => void call("config", patch).then(refresh);

  if (!snap) return <div className="todo-v" />;
  if (!snap.supported) return <div className="todo-v"><EmptyState icon={<Hourglass size={22} />}>Screen time works on Windows only.</EmptyState></div>;

  const { config } = snap;
  const anyData = Object.keys(snap.days).length > 0;
  if (!config.on && !anyData) {
    return (
      <div className="todo-v">
        <EmptyState icon={<Hourglass size={22} />}>
          See which apps and browser tabs take your time.
          <br />
          It records the name of the app in front and, for browsers, the tab title. Data stays on this PC.
        </EmptyState>
        <button type="button" className="btn primary" onClick={() => setCfg({ on: true })}>
          Start tracking
        </button>
      </div>
    );
  }

  const week = [...keys].reverse().map((k) => ({ k, s: dayTotal(snap.days, k) }));
  const maxDay = Math.max(1, ...week.map((d) => d.s), config.limitMin * 60);
  const withData = week.filter((d) => d.s > 0);
  const avg = withData.length ? withData.reduce((n, d) => n + d.s, 0) / withData.length : 0;
  const max = sum.rows[0]?.s || 1;
  const isToday = day === today;
  const step = (dir: 1 | -1) => setCfg({ limitMin: Math.min(LIMIT_MAX, Math.max(LIMIT_STEP, (config.limitMin || 60) + dir * LIMIT_STEP)) });

  return (
    <div className="st">
      <ToolActions>
        <span className="v-meta">{!config.on ? "Paused" : snap.running ? (snap.current ? `Now: ${snap.current.app}` : "Idle") : "Paused"}</span>
        <button type="button" className="iconbtn sm" aria-label="Screen time settings" onClick={() => setPop((v) => !v)}>
          <Settings2 size={14} />
        </button>
      </ToolActions>

      <div className="st-col">
        <div className="st-card">
          <div className="st-h">{isToday ? "Today" : dayLabel(day, true)}{!config.on && <span className="st-paused">Paused</span>}</div>
          <div className="st-stats">
            <div>
              <div className="st-big">{fmtDuration(sum.total)}</div>
              <div className="st-sub">Screen time</div>
            </div>
            <LimitRing total={sum.total} limit={config.limitMin} onClick={() => setPop(true)} />
            <div>
              <div className="st-big">{sum.rows.length}</div>
              <div className="st-sub">Apps used</div>
            </div>
          </div>
        </div>

        <div className="st-card st-grow">
          <div className="st-h">
            Last 7 days
            <span style={{ marginLeft: "auto" }}>{avg > 0 ? `avg ${fmtDuration(avg)}` : ""}</span>
          </div>
          <div className="st-bars">
            {config.limitMin > 0 && <div className="st-limitline" style={{ bottom: `calc(18px + ${(config.limitMin * 60 / maxDay) * 100}% * .72)` }} />}
            {week.map((d) => {
              const on = d.k === day;
              return (
                <button key={d.k} type="button" className={`st-bar${on ? " sel" : ""}`} onClick={() => setSel(d.k === today ? null : d.k)} title={`${dayLabel(d.k, true)} · ${fmtDuration(d.s)}`}>
                  <em>{on && d.s > 0 ? fmtDuration(d.s) : ""}</em>
                  <i style={{ height: `${Math.max(3, (d.s / maxDay) * 72)}%` }} />
                  <span>{d.k === today ? "Today" : dayLabel(d.k)}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="st-card st-apps">
        <div className="st-h">
          By app
          <button type="button" className="iconbtn sm" style={{ marginLeft: "auto" }} aria-label="Refresh" onClick={() => void refresh()}>
            <RefreshCw size={12} />
          </button>
        </div>
        <div className="st-list">
          {sum.rows.length === 0 && <EmptyState icon={<Hourglass size={22} />}>Nothing recorded yet.<br />Use your PC and check back in a minute.</EmptyState>}
          {sum.rows.map((r) => {
            const isOpen = open === r.app;
            return (
              <div key={r.app}>
                <div className="st-row" onClick={() => setOpen(isOpen ? null : r.tabs.length ? r.app : null)}>
                  <AppIcon name={r.app} src={icons.get(r.app) || undefined} />
                  <div className="st-main">
                    <div className="st-name">
                      {r.tabs.length > 0 && (isOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />)}
                      <span>{r.app}</span>
                    </div>
                    <div className="st-track"><i style={{ width: `${Math.max(3, (r.s / max) * 100)}%` }} /></div>
                  </div>
                  <div className="st-num">
                    <b>{fmtDuration(r.s)}</b>
                    <small>{sum.total ? `${Math.round((r.s / sum.total) * 100)}%` : ""}</small>
                  </div>
                  <button type="button" className="iconbtn sm st-x" aria-label={`Stop tracking ${r.app} and delete its data`} title="Stop tracking this app and delete its data" onClick={(e) => (e.stopPropagation(), void call("ignore", r.app).then(refresh))}>
                    <EyeOff size={12} />
                  </button>
                </div>
                {isOpen && r.tabs.slice(0, 8).map((t) => (
                  <div className="st-tab" key={t.t}>
                    <span title={t.t}>{t.t}</span>
                    <small>{fmtDuration(t.s)}</small>
                  </div>
                ))}
                {isOpen && r.tabs.length > 8 && <div className="st-tab"><small>+{r.tabs.length - 8} more tabs</small></div>}
              </div>
            );
          })}
        </div>
      </div>

      {pop && (
        <>
          <div className="st-back" onClick={() => { setPop(false); setConfirmClear(false); }} />
          <div className="st-pop" role="dialog" aria-label="Screen time settings">
            <div className="st-h" style={{ marginBottom: 6 }}>Daily limit</div>
            <div className="st-step">
              <button type="button" className="iconbtn" aria-label="Less" disabled={!config.limitMin || config.limitMin <= LIMIT_STEP} onClick={() => step(-1)}><Minus size={14} /></button>
              <b>{config.limitMin ? fmtLimit(config.limitMin) : "Off"}</b>
              <button type="button" className="iconbtn" aria-label="More" disabled={config.limitMin >= LIMIT_MAX} onClick={() => step(1)}><Plus size={14} /></button>
            </div>
            <div className="st-presets">
              {LIMIT_PRESETS.map((m) => (
                <button key={m} type="button" className={config.limitMin === m ? "on" : ""} onClick={() => setCfg({ limitMin: m })}>{fmtLimit(m)}</button>
              ))}
              <button type="button" className={config.limitMin === 0 ? "on" : ""} onClick={() => setCfg({ limitMin: 0 })}>Off</button>
            </div>
            <label className="st-opt"><span>Notch alert at the limit</span><Toggle on={config.alertNotch} onClick={() => setCfg({ alertNotch: !config.alertNotch })} /></label>
            <label className="st-opt"><span>Notification at the limit</span><Toggle on={config.alertNotify} onClick={() => setCfg({ alertNotify: !config.alertNotify })} /></label>
            <label className="st-opt"><span>Pause tracking</span><Toggle on={!config.on} onClick={() => setCfg({ on: !config.on })} /></label>
            <div className="st-sep" />
            <label className="st-opt"><span>Record browser tab titles</span><Toggle on={config.titles} onClick={() => setCfg({ titles: !config.titles })} /></label>
            <label className="st-opt">
              <span>Count as idle after</span>
              <select className="input" style={{ width: 84, height: 26 }} value={config.idleMin} onChange={(e) => setCfg({ idleMin: Number(e.target.value) })}>
                {IDLE_CHOICES.map((m) => <option key={m} value={m}>{m} min</option>)}
              </select>
            </label>
            {config.ignored.length > 0 && (
              <div className="st-ign">
                Not tracked:
                {config.ignored.map((n) => (
                  <button key={n} type="button" title="Track again" onClick={() => void call("unignore", n).then(refresh)}>{n} ✕</button>
                ))}
              </div>
            )}
            <button
              type="button"
              className="btn sm ghost st-erase"
              style={confirmClear ? { color: "#ff6b6b" } : undefined}
              onClick={() => {
                if (!confirmClear) return setConfirmClear(true);
                setConfirmClear(false);
                void call("clear").then(refresh);
              }}
            >
              <Trash2 size={12} /> {confirmClear ? "Click again to erase everything" : "Erase all data"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export const tool: ToolDef = {
  key: "screentime",
  name: "Screen time",
  icon: Hourglass,
  span: "w",
  size: [800, 470],
  Face: ScreenFace,
  View: ScreenView,
  keywords: "usage apps time tracker productivity chrome tabs hours digital wellbeing limit",
};
