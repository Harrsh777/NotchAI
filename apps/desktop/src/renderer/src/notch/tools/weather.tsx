import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Cloud, LocateFixed } from "lucide-react";
import { ago, EmptyState, readLocal, Seg, ToolActions, useLocal, writeLocal, type ToolDef } from "../kit";
import { useNotch } from "../context";
import "../../styles/tiles-insight.css";

/* ---------- data ---------- */

interface Loc {
  name: string;
  lat: number;
  lon: number;
}
interface Forecast {
  current: { time: string; temperature_2m: number; apparent_temperature: number; relative_humidity_2m: number; weather_code: number; wind_speed_10m: number; is_day: number };
  hourly: { time: string[]; temperature_2m: number[]; weather_code: number[]; precipitation_probability: (number | null)[]; is_day: number[] };
  daily: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: (number | null)[]; uv_index_max?: number[] };
}
/** Persisted. The forecast is always stored in Celsius; the unit toggle converts on screen. */
interface Wx {
  loc: Loc | null;
  unit: "C" | "F";
  data?: Forecast;
  at?: number;
}
const FRESH_MS = 20 * 60e3;
const DEF: Wx = { loc: null, unit: "C" };

const WDESC: Record<number, string> = { 0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Cloudy", 45: "Fog", 48: "Fog", 51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle", 56: "Freezing drizzle", 57: "Freezing drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain", 71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains", 80: "Showers", 81: "Showers", 82: "Heavy showers", 85: "Snow showers", 86: "Snow showers", 95: "Thunderstorm", 96: "Thunderstorm", 99: "Thunderstorm" };

let status = { loading: false, err: false };
const subs = new Set<() => void>();
const setStatus = (s: Partial<typeof status>) => {
  status = { ...status, ...s };
  subs.forEach((f) => f());
};
const useStatus = () =>
  useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
    () => status,
  );

let inflight: Promise<void> | null = null;
/** Fetch (through the main process) unless the cached forecast is still fresh. Stale data stays on screen meanwhile. */
function loadWeather(force = false): Promise<void> {
  const wx = readLocal<Wx>("wx", DEF);
  if (!wx.loc) return Promise.resolve();
  if (!force && wx.data && wx.at && Date.now() - wx.at < FRESH_MS) return Promise.resolve();
  if (inflight) return inflight;
  const loc = wx.loc;
  setStatus({ loading: true });
  inflight = (async () => {
    try {
      const data = (await window.notch.tool.invoke("insight:weather", loc.lat, loc.lon)) as Forecast | undefined;
      if (!data?.current) throw new Error("empty");
      const now = readLocal<Wx>("wx", DEF);
      // the user may have picked another city while this was loading
      if (now.loc?.lat === loc.lat && now.loc?.lon === loc.lon) writeLocal<Wx>("wx", { ...now, data, at: Date.now() });
      setStatus({ err: false });
    } catch {
      setStatus({ err: true });
    } finally {
      inflight = null;
      setStatus({ loading: false });
    }
  })();
  return inflight;
}

function setLoc(loc: Loc) {
  writeLocal<Wx>("wx", { ...readLocal<Wx>("wx", DEF), loc, data: undefined, at: undefined });
  setStatus({ err: false });
  void loadWeather(true);
}

const deg = (c: number, unit: "C" | "F") => Math.round(unit === "F" ? (c * 9) / 5 + 32 : c);

/** Load on mount and whenever the city changes. */
function useWeather() {
  const [wx, setWx] = useLocal<Wx>("wx", DEF);
  const st = useStatus();
  const key = wx.loc ? `${wx.loc.lat},${wx.loc.lon}` : "";
  useEffect(() => {
    if (key) void loadWeather();
  }, [key]);
  return { wx, setWx, ...st };
}

/* ---------- icons (ported from the prototype) ---------- */

function iconSvg(code: number, day: number, s: number) {
  const sun = `<circle cx="12" cy="12" r="4.2" fill="#ffcc4d"/><g stroke="#ffcc4d" stroke-width="1.8" stroke-linecap="round"><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></g>`;
  const moon = `<path d="M17.5 14.5A6.5 6.5 0 1 1 10 6a5.2 5.2 0 0 0 7.5 8.5z" fill="#ffd98a"/>`;
  const cloud = (x = 0, y = 0, f = "#d6dae2") => `<path transform="translate(${x} ${y})" d="M7.5 19a4 4 0 0 1-.4-8A5.5 5.5 0 0 1 17.6 10a3.6 3.6 0 0 1 .4 9z" fill="${f}"/>`;
  const rain = `<g stroke="#6cb6ff" stroke-width="1.8" stroke-linecap="round"><path d="M9 19.5l-1 2.5M13 19.5l-1 2.5M17 19.5l-1 2.5"/></g>`;
  const snow = `<g fill="#e8f1ff"><circle cx="8.5" cy="20.5" r="1.1"/><circle cx="12.5" cy="22" r="1.1"/><circle cx="16.5" cy="20.5" r="1.1"/></g>`;
  const bolt = `<path d="M12.8 15l-2.6 4h3l-1.4 4 4-5.5h-3l1.5-2.5z" fill="#ffcc4d"/>`;
  const fog = `<g stroke="#c4c9d2" stroke-width="1.8" stroke-linecap="round"><path d="M4 9h16M6 13h12M4 17h16"/></g>`;
  const c = +code;
  let g: string;
  if (c === 0) g = day ? sun : moon;
  else if (c <= 2) g = `<g transform="translate(-2.5 -3) scale(.85)">${day ? sun : moon}</g>` + cloud(1.5, 1);
  else if (c === 3) g = cloud(0, 0, "#c3c8d1");
  else if (c === 45 || c === 48) g = fog;
  else if (c >= 95) g = cloud(0, -3, "#a9b0bc") + bolt;
  else if ((c >= 71 && c <= 77) || c === 85 || c === 86) g = cloud(0, -3) + snow;
  else if (c >= 51) g = cloud(0, -3, "#bcc3cf") + rain;
  else g = cloud();
  return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true">${g}</svg>`;
}
// Static markup built only from numbers: safe to inject.
const WIcon = ({ code, day = 1, s = 24 }: { code: number; day?: number; s?: number }) => <span className="wicon" dangerouslySetInnerHTML={{ __html: iconSvg(code, day, s) }} />;

/* ---------- face + view ---------- */

function Face() {
  const { wx, err } = useWeather();
  const d = wx.data;
  if (!wx.loc)
    return (
      <>
        <div className="fh">
          <Cloud size={13} />
          <span>Weather</span>
        </div>
        <div className="f-empty wx-choose">Choose your city</div>
      </>
    );
  if (!d)
    return (
      <>
        <div className="fh">
          <Cloud size={13} />
          <span>{wx.loc.name}</span>
        </div>
        <div className="f-empty">{err ? "Weather unavailable" : "Loading…"}</div>
      </>
    );
  const c = d.current;
  return (
    <div className="wf">
      <WIcon code={c.weather_code} day={c.is_day} s={40} />
      <div className="wf-t">
        <b>{deg(c.temperature_2m, wx.unit)}°</b>
        <span>{WDESC[c.weather_code] || ""}</span>
      </div>
      <div className="wf-r">
        <b>{wx.loc.name}</b>
        <span>
          H {deg(d.daily.temperature_2m_max[0], wx.unit)}° · L {deg(d.daily.temperature_2m_min[0], wx.unit)}°
        </span>
      </div>
    </div>
  );
}

interface Place {
  name: string;
  admin1: string;
  country: string;
  lat: number;
  lon: number;
}

function View() {
  const { flash } = useNotch();
  const { wx, setWx, err, loading } = useWeather();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Place[] | null>(null);
  const [locating, setLocating] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    const term = q.trim();
    const my = ++seq.current;
    if (term.length < 2) {
      setResults(null);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const r = (await window.notch.tool.invoke("insight:geocode", term)) as Place[] | undefined;
        if (my === seq.current) setResults(Array.isArray(r) ? r : []);
      } catch {
        if (my === seq.current) {
          setResults(null);
          flash("City search is unavailable", "warn");
        }
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q, flash]);

  const pick = (p: Place) => {
    seq.current++;
    setQ("");
    setResults(null);
    setLoc({ name: p.name, lat: p.lat, lon: p.lon });
  };
  const locate = async () => {
    if (locating) return;
    setLocating(true);
    flash("Finding your location…", "ok", 1200);
    try {
      const r = (await window.notch.tool.invoke("insight:locate")) as Loc | undefined;
      if (!r) throw new Error("none");
      setLoc(r);
    } catch {
      flash("Couldn't find your location", "warn");
    } finally {
      setLocating(false);
    }
  };

  const unit = wx.unit;
  const d = wx.data;
  let body;
  if (!wx.loc) {
    body = (
      <EmptyState icon={<Cloud size={24} />}>
        Choose your city
        <br />
        <span className="note">Search above, or use your location (approximate, from your IP).</span>
      </EmptyState>
    );
  } else if (!d) {
    body = (
      <EmptyState icon={<Cloud size={24} />}>
        {err ? (
          <>
            Weather unavailable
            <br />
            <button className="btn" onClick={() => void loadWeather(true)}>
              Retry
            </button>
          </>
        ) : (
          "Loading the weather…"
        )}
      </EmptyState>
    );
  } else {
    const c = d.current,
      dl = d.daily,
      h = d.hourly;
    let i0 = h.time.findIndex((t) => t.slice(0, 13) === c.time.slice(0, 13));
    if (i0 < 0) i0 = 0;
    const uv = Math.round(dl.uv_index_max?.[0] ?? 0);
    const uvT = uv < 3 ? "Low" : uv < 6 ? "Moderate" : uv < 8 ? "High" : "Very high";
    const hrs = [];
    for (let i = i0; i < i0 + 12 && i < h.time.length; i++)
      hrs.push(
        <div className={`wh${i === i0 ? " now" : ""}`} key={h.time[i]}>
          <span>{i === i0 ? "Now" : h.time[i].slice(11, 13)}</span>
          <WIcon code={h.weather_code[i]} day={h.is_day[i]} s={22} />
          <b>{deg(h.temperature_2m[i], unit)}°</b>
          <small>{h.precipitation_probability[i] ?? 0}%</small>
        </div>,
      );
    body = (
      <div className="wx">
        <div className="wx-now">
          <div className="wx-city">{wx.loc.name}</div>
          <div className="wx-big">
            <WIcon code={c.weather_code} day={c.is_day} s={54} />
            <span>{deg(c.temperature_2m, unit)}°</span>
          </div>
          <div className="wx-desc">{WDESC[c.weather_code] || ""}</div>
          <div className="wx-hl">
            H {deg(dl.temperature_2m_max[0], unit)}° · L {deg(dl.temperature_2m_min[0], unit)}°
          </div>
          <div className="wx-stats">
            <div>
              <span>Feels like</span>
              <b>{deg(c.apparent_temperature, unit)}°</b>
            </div>
            <div>
              <span>Humidity</span>
              <b>{c.relative_humidity_2m}%</b>
            </div>
            <div>
              <span>Wind</span>
              <b>{Math.round(c.wind_speed_10m)} km/h</b>
            </div>
            <div>
              <span>UV</span>
              <b>
                {uv} · {uvT}
              </b>
            </div>
          </div>
        </div>
        <div className="wx-right">
          <div className="wx-lbl">Next 12 hours</div>
          <div className="wx-hours">{hrs}</div>
          <div className="wx-lbl">Next 5 days</div>
          <div className="wx-days">
            {dl.time.slice(0, 5).map((t, i) => (
              <div className="wd" key={t}>
                <span>{i === 0 ? "Today" : new Date(t + "T12:00").toLocaleDateString("en", { weekday: "short" })}</span>
                <WIcon code={dl.weather_code[i]} s={26} />
                <b>
                  {deg(dl.temperature_2m_max[i], unit)}°<em>{deg(dl.temperature_2m_min[i], unit)}°</em>
                </b>
                <small>{dl.precipitation_probability_max[i] ?? 0}%</small>
              </div>
            ))}
          </div>
          <div className="wx-src">
            {err ? "Offline, showing saved weather · " : loading ? "Updating · " : ""}Updated {wx.at ? ago(wx.at) : "just now"} · Open-Meteo
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <ToolActions>
        <div className="wx-search">
          <input className="input" placeholder="Search a city" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && (setQ(""), setResults(null))} aria-label="Search a city" />
          <div className={`wx-drop${results ? " on" : ""}`}>
            {results && results.length === 0 && <p className="note" style={{ padding: 8 }}>No places found</p>}
            {results?.map((p, i) => (
              <div key={i} role="button" tabIndex={0} onClick={() => pick(p)} onKeyDown={(e) => e.key === "Enter" && pick(p)}>
                <b>{p.name}</b>
                <span>{[p.admin1, p.country].filter(Boolean).join(", ")}</span>
              </div>
            ))}
          </div>
        </div>
        <button className="iconbtn" title="Use my location (approximate, from your IP)" aria-label="Use my location" disabled={locating} onClick={locate}>
          <LocateFixed size={15} />
        </button>
        <Seg value={unit} options={[{ v: "C", label: "°C" }, { v: "F", label: "°F" }]} onChange={(u) => setWx({ ...wx, unit: u })} />
      </ToolActions>
      {body}
    </>
  );
}

export const tool: ToolDef = {
  key: "weather",
  name: "Weather",
  icon: Cloud,
  span: "w",
  size: [860, 340],
  keywords: "forecast temperature rain",
  Face,
  View,
};
