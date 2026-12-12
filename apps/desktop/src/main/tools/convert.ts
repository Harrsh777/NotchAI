import { net } from "electron";
import type { ToolArea } from "./types";

/** Currency rates for the Convert tile: ECB reference rates via Frankfurter (free, no key), cached for an hour. */
interface Rates {
  date: string;
  rates: Record<string, number>;
}

const TTL = 60 * 60 * 1000;
let cache: { at: number; data: Rates } | null = null;

async function fetchRates(): Promise<Rates> {
  if (cache && Date.now() - cache.at < TTL) return cache.data;
  const r = await net.fetch("https://api.frankfurter.dev/v1/latest?base=USD", { signal: AbortSignal.timeout(10_000), headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = (await r.json()) as { date?: unknown; rates?: Record<string, unknown> };
  const rates: Record<string, number> = { USD: 1 };
  for (const [k, v] of Object.entries(j.rates ?? {})) if (/^[A-Z]{3}$/.test(k) && typeof v === "number" && v > 0) rates[k] = v;
  if (Object.keys(rates).length < 5) throw new Error("Bad rates response");
  const data = { date: typeof j.date === "string" ? j.date.slice(0, 10) : "", rates };
  cache = { at: Date.now(), data };
  return data;
}

export const area: ToolArea = {
  register(handle) {
    handle("tool:convert:rates", () => fetchRates());
  },
};
