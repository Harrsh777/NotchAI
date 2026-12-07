/**
 * Local voice/typed commands for Luma. These run instantly, offline, with any AI provider; anything that
 * isn't a recognised command goes to the AI as a normal question.
 */

export type Intent =
  | { kind: "note"; text: string } // empty text = save Luma's last answer
  | { kind: "play"; query: string }
  | { kind: "media"; action: "toggle" | "pause" | "resume" | "next" | "prev" }
  | { kind: "timer"; seconds: number; label: string }
  | { kind: "cancel-timer" }
  | { kind: "open-app"; name: string }
  | { kind: "teleprompter" }
  | { kind: "studio"; section: "notes" | "scripts" | "settings" | "history" };

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90,
};

function parseNumber(s: string): number | null {
  const t = s.trim().toLowerCase();
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  // "twenty five", "twenty-five"
  const parts = t.split(/[\s-]+/);
  let total = 0;
  for (const p of parts) {
    if (!(p in NUMBER_WORDS)) return null;
    total += NUMBER_WORDS[p];
  }
  return total || null;
}

const UNIT = /(seconds?|secs?|minutes?|mins?|hours?|hrs?)/;
function toSeconds(n: number, unit: string) {
  if (unit.startsWith("h")) return n * 3600;
  if (unit.startsWith("m")) return n * 60;
  return n;
}

function clean(raw: string) {
  return raw
    .trim()
    .replace(/^(hey|hi|okay|ok)?[\s,]*luma[\s,.!]*/i, "")
    .replace(/^(please|can you|could you|would you)\s+/i, "")
    .replace(/[\s,]*please$/i, "")
    .replace(/[.!?]+$/, "")
    .trim();
}

const INTERNAL: Record<string, Intent> = {
  teleprompter: { kind: "teleprompter" },
  prompter: { kind: "teleprompter" },
  "the teleprompter": { kind: "teleprompter" },
  notes: { kind: "studio", section: "notes" },
  "my notes": { kind: "studio", section: "notes" },
  scripts: { kind: "studio", section: "scripts" },
  "my scripts": { kind: "studio", section: "scripts" },
  settings: { kind: "studio", section: "settings" },
  "notchai settings": { kind: "studio", section: "settings" },
  history: { kind: "studio", section: "history" },
  "chat history": { kind: "studio", section: "history" },
};

export function parseIntent(raw: string): Intent | null {
  const text = clean(raw);
  const t = text.toLowerCase();
  if (!t) return null;
  // Questions and writing requests are for the AI, even with command words in them ("how do I set a timer in Excel?").
  if (/^(what|why|how|when|who|where|which|whose|is|are|was|were|do|does|did|should|would|will|explain|tell me|write(?! down)|draft|summari[sz]e)\b/.test(t)) return null;

  // Notes: "save this", "note that the launch moved to Friday", "remember to call Sam"
  let m = /^(?:save|note|write down|take a note|make a note)(?:\s+(?:this|that|a note|it))?(?:\s+(?:as a )?note)?(?:\s*(?:that|:|,|-))?\s*(.*)$/i.exec(text);
  if (m) return { kind: "note", text: m[1].trim() };
  // "remember to …" / "remember that …" only; "remember when …" is a question.
  m = /^remember\s+(?:that\s+)?((?:to\s+)?.+)$/i.exec(text);
  if (m && /^remember\s+(?:that|to)\b/i.test(text)) return { kind: "note", text: m[1].trim() };

  // Timers: "set a timer for 5 minutes", "5 minute timer", "remind me in 10 minutes to stretch"
  m = new RegExp(`^(?:set|start)?\\s*(?:a\\s+)?timer\\s+for\\s+(.+?)\\s+${UNIT.source}(?:\\s+(?:for|called|to)\\s+(.+))?$`).exec(t);
  if (m) {
    const n = parseNumber(m[1]);
    if (n) return { kind: "timer", seconds: Math.round(toSeconds(n, m[2])), label: m[3] ?? "" };
  }
  m = new RegExp(`^(?:set\\s+)?(?:a\\s+)?(.+?)[\\s-]+${UNIT.source}\\s+timer(?:\\s+(?:for|called|to)\\s+(.+))?$`).exec(t);
  if (m) {
    const n = parseNumber(m[1]);
    if (n) return { kind: "timer", seconds: Math.round(toSeconds(n, m[2])), label: m[3] ?? "" };
  }
  m = new RegExp(`^remind me in\\s+(.+?)\\s+${UNIT.source}(?:\\s+to\\s+(.+))?$`).exec(t);
  if (m) {
    const n = parseNumber(m[1]);
    if (n) return { kind: "timer", seconds: Math.round(toSeconds(n, m[2])), label: m[3] ?? "" };
  }
  if (/^(?:cancel|stop|clear)\s+(?:the\s+|my\s+)?timers?$/.test(t)) return { kind: "cancel-timer" };

  // Media: "pause", "pause the music", "next song", "skip", "previous track"
  const media = /^(pause|resume|stop|next|skip|previous|go back)(?:\s+(?:the\s+)?(?:music|song|track|playback|this))?$/.exec(t);
  if (media) {
    const w = media[1];
    if (w === "pause" || w === "stop") return { kind: "media", action: "pause" };
    if (w === "resume") return { kind: "media", action: "resume" };
    if (w === "next" || w === "skip") return { kind: "media", action: "next" };
    return { kind: "media", action: "prev" };
  }
  if (/^(?:next|skip)\s+(?:song|track)$/.test(t)) return { kind: "media", action: "next" };
  if (/^(?:previous|last)\s+(?:song|track)$/.test(t)) return { kind: "media", action: "prev" };
  if (/^(?:play|resume)(?:\s+(?:the\s+)?(?:music|song))?$/.test(t)) return { kind: "media", action: "resume" };

  // Spotify: "play lofi beats on spotify", "play some taylor swift"
  // A bare "play X" only counts when it's clearly music: "on Spotify", "play some X", or a short title that isn't a game/role.
  m = /^play\s+(some\s+|me\s+some\s+)?(.+?)(\s+(?:on|in|from|using)\s+spotify)?$/i.exec(text);
  if (m && m[2].trim()) {
    const query = m[2].trim();
    const explicit = !!m[1] || !!m[3];
    const looksLikeMusic =
      query.split(/\s+/).length <= 5 && !/\b(advocate|game|games|role|roles|chess|cards?|along|devil'?s|fair|dumb|dead|catch|tag|safe|hard)\b/i.test(query);
    if (explicit || looksLikeMusic) return { kind: "play", query };
  }

  // Opening things: internal views first, then apps.
  m = /^(open|launch|start|show)\s+(?:up\s+)?(?:the\s+)?(.+?)(?:\s+app)?$/i.exec(text);
  if (m) {
    const target = m[2].trim().toLowerCase();
    const internal = INTERNAL[target] ?? INTERNAL[target.replace(/^my\s+/, "")];
    if (internal) return internal;
    // "start a business plan…" / "show me…" / "open an email to…" are requests for the AI.
    if (/^(open|launch)$/i.test(m[1]) && target.split(/\s+/).length <= 4 && !/^(a|an|me|up)\b/.test(target)) return { kind: "open-app", name: m[2].trim() };
  }
  return null;
}

export function formatTimer(seconds: number) {
  const s = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

export function describeDuration(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const parts = [h && `${h} hour${h > 1 ? "s" : ""}`, m && `${m} minute${m > 1 ? "s" : ""}`, s && `${s} second${s > 1 ? "s" : ""}`].filter(Boolean);
  return parts.join(" ") || "0 seconds";
}
