import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { AiUsage, DropUsageSummary } from "../../shared/drop";

/** Monthly NotchDrop AI usage on this PC (requests and tokens per provider). Counts only, never content. */

let file = "";
let data: Record<string, DropUsageSummary> = {};

const month = () => new Date().toISOString().slice(0, 7);

export function initUsage(path: string) {
  file = path;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    data = {};
  }
}

export function recordUsage(u: AiUsage, provider: string) {
  const m = month();
  const cur = (data[m] ??= { month: m, requests: 0, inputTokens: 0, outputTokens: 0, byProvider: {} });
  cur.requests += u.requests;
  cur.inputTokens += u.inputTokens;
  cur.outputTokens += u.outputTokens;
  const p = (cur.byProvider[provider] ??= { requests: 0, inputTokens: 0, outputTokens: 0 });
  p.requests += u.requests;
  p.inputTokens += u.inputTokens;
  p.outputTokens += u.outputTokens;
  // Keep a year of history.
  const keys = Object.keys(data).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 12))) delete data[k];
  if (!file) return;
  try {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(data));
    renameSync(tmp, file);
  } catch {
    /* usage is best-effort */
  }
}

export function usageSummary(): DropUsageSummary {
  const m = month();
  return data[m] ?? { month: m, requests: 0, inputTokens: 0, outputTokens: 0, byProvider: {} };
}
