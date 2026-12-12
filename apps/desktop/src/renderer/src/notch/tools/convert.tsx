import { useCallback, useEffect, useMemo, useState } from "react";
import "../../styles/tiles-productivity.css";
import { ArrowLeftRight, Copy, RefreshCw, Scale } from "lucide-react";
import { ToolActions, useLocal, type ToolDef } from "../kit";
import { CATEGORIES, convertCurrency, convertUnit, fmt, parseAmount } from "../../../../shared/units";

interface Rates {
  date: string;
  rates: Record<string, number>;
}
interface State {
  cat: string; // "currency" or a unit category key
  amount: string;
  from: Record<string, string>;
  to: Record<string, string>;
}

const CURRENCY_NAMES: Record<string, string> = {
  USD: "US Dollar", EUR: "Euro", GBP: "British Pound", INR: "Indian Rupee", JPY: "Japanese Yen", AUD: "Australian Dollar", CAD: "Canadian Dollar", CHF: "Swiss Franc", CNY: "Chinese Yuan",
  HKD: "Hong Kong Dollar", NZD: "New Zealand Dollar", SEK: "Swedish Krona", KRW: "South Korean Won", SGD: "Singapore Dollar", NOK: "Norwegian Krone", MXN: "Mexican Peso", BRL: "Brazilian Real",
  ZAR: "South African Rand", TRY: "Turkish Lira", PLN: "Polish Zloty", THB: "Thai Baht", IDR: "Indonesian Rupiah", MYR: "Malaysian Ringgit", PHP: "Philippine Peso", CZK: "Czech Koruna",
  DKK: "Danish Krone", HUF: "Hungarian Forint", ILS: "Israeli Shekel", RON: "Romanian Leu", BGN: "Bulgarian Lev", ISK: "Icelandic Krona",
};

const DEFAULTS: State = { cat: "currency", amount: "1", from: { currency: "USD" }, to: { currency: "INR" } };
const useConv = () => useLocal<State>("convert", DEFAULTS);
const useRates = () => useLocal<Rates | null>("convert.rates", null);

function ConvertFace() {
  const [s] = useConv();
  const [r] = useRates();
  const amt = parseAmount(s.amount) ?? 1;
  const out = s.cat === "currency" ? (r ? convertCurrency(r.rates, s.from.currency ?? "USD", s.to.currency ?? "INR", amt) : null) : (() => {
    const c = CATEGORIES.find((x) => x.key === s.cat);
    return c ? convertUnit(c, s.from[s.cat] ?? c.units[0].key, s.to[s.cat] ?? c.units[1]?.key ?? c.units[0].key, amt) : null;
  })();
  const fromK = s.from[s.cat] ?? "";
  const toK = s.to[s.cat] ?? "";
  return (
    <div className="ring-row">
      <div className="ring-t">
        <b>Convert</b>
        <span>{out != null && fromK && toK ? `${fmt(amt)} ${fromK} = ${fmt(out)} ${toK}` : "Currency & units"}</span>
      </div>
    </div>
  );
}

function ConvertView() {
  const [s, setS] = useConv();
  const [rates, setRates] = useRates();
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const r = (await window.notch.tool.invoke("convert:rates")) as Rates;
      setRates(r);
    } catch {
      setErr("Couldn't fetch live rates");
    } finally {
      setLoading(false);
    }
  }, [setRates]);

  useEffect(() => {
    if (s.cat === "currency" && !rates) void load();
  }, [s.cat, rates, load]);

  const isCur = s.cat === "currency";
  const cat = CATEGORIES.find((c) => c.key === s.cat) ?? CATEGORIES[0];
  const options = useMemo(
    () => (isCur ? Object.keys(rates?.rates ?? { USD: 1, INR: 1 }).sort().map((k) => ({ key: k, label: `${k} · ${CURRENCY_NAMES[k] ?? k}` })) : cat.units.map((x) => ({ key: x.key, label: `${x.label} (${x.key})` }))),
    [isCur, rates, cat],
  );
  const from = s.from[s.cat] ?? options[0].key;
  const to = s.to[s.cat] ?? (options[1] ?? options[0]).key;
  const amt = parseAmount(s.amount);
  const out = amt == null ? null : isCur ? (rates ? convertCurrency(rates.rates, from, to, amt) : null) : convertUnit(cat, from, to, amt);
  const unit1 = isCur ? (rates ? convertCurrency(rates.rates, from, to, 1) : null) : convertUnit(cat, from, to, 1);

  const set = (patch: Partial<State>) => setS((p) => ({ ...p, ...patch }));
  const setFrom = (v: string) => set({ from: { ...s.from, [s.cat]: v } });
  const setTo = (v: string) => set({ to: { ...s.to, [s.cat]: v } });
  const swap = () => set({ from: { ...s.from, [s.cat]: to }, to: { ...s.to, [s.cat]: from } });
  const copy = () => {
    if (out == null) return;
    void navigator.clipboard.writeText(fmt(out).replace(/,/g, "")).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    });
  };

  return (
    <div className="todo-v">
      <ToolActions>
        {isCur && (
          <>
            <span className="v-meta">{rates ? `Rates ${rates.date}` : err || "Loading rates…"}</span>
            <button type="button" className="iconbtn sm" aria-label="Refresh rates" disabled={loading} onClick={() => void load()}>
              <RefreshCw size={13} />
            </button>
          </>
        )}
      </ToolActions>
      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
        {[{ key: "currency", name: "Currency" }, ...CATEGORIES].map((c) => (
          <button key={c.key} type="button" className={`btn sm ${s.cat === c.key ? "primary" : "ghost"}`} onClick={() => set({ cat: c.key })}>
            {c.name}
          </button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <input className="input" style={{ flex: 1, minWidth: 0 }} inputMode="decimal" placeholder="Amount" aria-label="Amount" value={s.amount} onChange={(e) => set({ amount: e.target.value })} />
        <select className="input" style={{ flex: 2, minWidth: 0 }} aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)}>
          {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
        <button type="button" className="iconbtn sm" aria-label="Swap" onClick={swap}>
          <ArrowLeftRight size={14} />
        </button>
        <select className="input" style={{ flex: 2, minWidth: 0 }} aria-label="To" value={to} onChange={(e) => setTo(e.target.value)}>
          {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </div>
      <div className="li" style={{ justifyContent: "space-between" }}>
        <div className="li-main">
          <div className="t" style={{ fontSize: 22, fontWeight: 600 }}>
            {amt == null ? "Enter a number" : out == null ? (isCur && !rates ? "Waiting for rates…" : "—") : `${fmt(out)} ${to}`}
          </div>
          <div className="v-meta">{unit1 != null ? `1 ${from} = ${fmt(unit1)} ${to}` : ""}</div>
        </div>
        <button type="button" className="iconbtn sm" aria-label="Copy result" style={copied ? { color: "var(--accent)" } : undefined} disabled={out == null} onClick={copy}>
          <Copy size={14} />
        </button>
      </div>
    </div>
  );
}

export const tool: ToolDef = {
  key: "convert",
  name: "Convert",
  icon: Scale,
  span: "w",
  size: [800, 330],
  Face: ConvertFace,
  View: ConvertView,
  keywords: "currency exchange rate money units length weight temperature volume speed dollar rupee euro",
};
