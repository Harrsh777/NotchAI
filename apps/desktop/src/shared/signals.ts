/**
 * Signals: what the notch shows about the PC and the world around it. Volume and brightness while they change,
 * battery and Wi-Fi at a glance, notifications from other apps, important emails and the plan you are on.
 * Pure types and helpers (no Electron), so they are unit-tested.
 */

// ---------------- settings ----------------

export interface SignalsSettings {
  /** Show a bar in the notch while the volume changes. */
  volume: boolean;
  /** Show a bar in the notch while the screen brightness changes (laptops and screens that support it). */
  brightness: boolean;
  /** Battery percentage in the notch, plus a heads-up when it is low or the charger is plugged in or out. */
  battery: boolean;
  /** Wi-Fi name in the notch; click it to open Wi-Fi settings. */
  wifi: boolean;
  /** A shortcut to Bluetooth settings next to Wi-Fi. */
  bluetooth: boolean;
  /** Show notifications from other apps (WhatsApp, Netflix, ...) in the notch. Reads Windows notifications. Off until switched on. */
  notifications: boolean;
  /** Apps whose notifications are never shown (lower-case names). */
  mutedApps: string[];
  /** A heads-up when an important email arrives, and a list of the ones that need you. */
  emails: boolean;
  /** Announce when the plan changes (for example right after you buy Pro). */
  plan: boolean;
}

export const DEFAULT_SIGNALS: SignalsSettings = {
  volume: true,
  brightness: true,
  battery: true,
  wifi: true,
  bluetooth: true,
  notifications: false,
  mutedApps: [],
  emails: true,
  plan: true,
};

export function sanitizeSignals(p: Partial<SignalsSettings> | undefined): SignalsSettings {
  const d = DEFAULT_SIGNALS;
  const b = (v: unknown, def: boolean) => (typeof v === "boolean" ? v : def);
  return {
    volume: b(p?.volume, d.volume),
    brightness: b(p?.brightness, d.brightness),
    battery: b(p?.battery, d.battery),
    wifi: b(p?.wifi, d.wifi),
    bluetooth: b(p?.bluetooth, d.bluetooth),
    notifications: b(p?.notifications, d.notifications),
    mutedApps: Array.isArray(p?.mutedApps) ? [...new Set(p.mutedApps.filter((x): x is string => typeof x === "string").map((x) => x.toLowerCase().trim().slice(0, 60)).filter(Boolean))].slice(0, 40) : d.mutedApps,
    emails: b(p?.emails, d.emails),
    plan: b(p?.plan, d.plan),
  };
}

// ---------------- what the main process sends ----------------

export interface BatteryState {
  /** 0-100. */
  percent: number;
  /** On the charger. */
  plugged: boolean;
  charging: boolean;
}

export interface WifiState {
  connected: boolean;
  ssid: string;
  /** 0-100, when known. */
  signal: number;
}

/** Everything the notch can show at a glance. `battery` is null on a PC without one. */
export interface SysSnapshot {
  battery: BatteryState | null;
  wifi: WifiState;
  /** 0-100 */
  volume: number | null;
  muted: boolean;
  /** 0-100, null when the screen can't be controlled this way. */
  brightness: number | null;
}

/** A bar shown in the notch while a level changes. */
export interface HudEvent {
  kind: "volume" | "brightness";
  value: number;
  muted?: boolean;
  at: number;
}

export interface AppNotification {
  id: string;
  app: string;
  title: string;
  body: string;
  at: number;
}

export interface HotMail {
  id: string;
  accountId: string;
  from: string;
  subject: string;
  snippet: string;
  at: number;
  score: number;
  category: string;
  reason: string;
  needsReply: boolean;
}

/** Windows Settings pages the notch may open. Only these exact values are ever launched. */
export const SETTINGS_PAGES = {
  wifi: "ms-settings:network-wifi",
  bluetooth: "ms-settings:bluetooth",
  battery: "ms-settings:batterysaver",
  sound: "ms-settings:sound",
  display: "ms-settings:display",
  notifications: "ms-settings:privacy-notifications",
} as const;
export type SettingsPage = keyof typeof SETTINGS_PAGES;
export const isSettingsPage = (p: unknown): p is SettingsPage => typeof p === "string" && Object.prototype.hasOwnProperty.call(SETTINGS_PAGES, p);

// ---------------- helpers ----------------

/** Which battery heads-up, if any, a change deserves. Each threshold fires once per discharge. */
export function batteryEvent(prev: BatteryState | null, next: BatteryState, warned: { low: boolean; critical: boolean }): { kind: "low" | "critical" | "plugged" | "unplugged" | "full"; text: string } | null {
  if (next.plugged) {
    warned.low = false;
    warned.critical = false;
  }
  if (prev && !prev.plugged && next.plugged) return { kind: "plugged", text: `Charging · ${next.percent}%` };
  if (prev && prev.percent < 100 && next.percent >= 100 && next.plugged) return { kind: "full", text: "Battery full. You can unplug." };
  if (!next.plugged) {
    if (next.percent <= 10 && !warned.critical) {
      warned.critical = true;
      warned.low = true;
      return { kind: "critical", text: `Battery ${next.percent}%. Plug in now.` };
    }
    if (next.percent <= 20 && !warned.low) {
      warned.low = true;
      return { kind: "low", text: `Battery ${next.percent}%. Plug in soon.` };
    }
  }
  // Unplugging with plenty of charge is worth a quiet note; with little left the warning above already said it.
  if (prev && prev.plugged && !next.plugged) return { kind: "unplugged", text: `On battery · ${next.percent}%` };
  return null;
}

/** Parses `netsh wlan show interfaces`. Works with English output; other languages fall back to "connected" only when a signal line exists. */
export function parseWifi(out: string): WifiState {
  const get = (key: string) => {
    const m = new RegExp(`^\\s*${key}\\s*:\\s*(.+)$`, "im").exec(out);
    return m ? m[1].trim() : "";
  };
  const state = get("State");
  const ssid = /^\s*SSID\s*:\s*(.+)$/im.exec(out)?.[1]?.trim() ?? "";
  const sig = Number.parseInt(get("Signal"), 10);
  const connected = /^connected$/i.test(state) || (!state && !!ssid);
  return { connected: connected && !!ssid, ssid: connected ? ssid : "", signal: Number.isFinite(sig) ? Math.max(0, Math.min(100, sig)) : 0 };
}

/** Notification apps whose alerts are not worth a peek (the notch's own, Windows plumbing). */
const NOISE_APPS = /^(notchai|windows security|windows update|microsoft store|settings|system|autoplay|nvidia|realtek|armoury|asus)\b/i;

export function worthShowing(n: Pick<AppNotification, "app" | "title" | "body">, muted: string[]): boolean {
  if (!n.title && !n.body) return false;
  const app = n.app.toLowerCase();
  if (NOISE_APPS.test(n.app)) return false;
  return !muted.some((m) => app.includes(m));
}

/** Short label like "2m" for an age in ms. */
export function shortAgo(ms: number): string {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

/** Which mails are "hot": unread, important by score, and not a newsletter or promotion. */
export function isHotMail(m: { unread: boolean; score: number; category: string }, threshold: number): boolean {
  return m.unread && m.score >= threshold && m.category !== "promo" && m.category !== "updates";
}

/** The parsed shape of one line from the system helper. */
export type SysLine = { k: "vol"; v: number; m: boolean } | { k: "br"; v: number } | { k: "bat"; p: number; ac: boolean; chg: boolean } | { k: "nobat" } | { k: "denied" } | { k: "toast"; id: string; app: string; t: string; b: string; at: number };

export function parseLine(line: string): SysLine | null {
  try {
    const j = JSON.parse(line) as Record<string, unknown>;
    if (j.k === "vol" && Number.isFinite(j.v)) return { k: "vol", v: Math.max(0, Math.min(100, Math.round(Number(j.v)))), m: j.m === true };
    if (j.k === "br" && Number.isFinite(j.v)) return { k: "br", v: Math.max(0, Math.min(100, Math.round(Number(j.v)))) };
    if (j.k === "bat" && Number.isFinite(j.p)) return { k: "bat", p: Math.max(0, Math.min(100, Math.round(Number(j.p)))), ac: j.ac === true, chg: j.chg === true };
    if (j.k === "nobat") return { k: "nobat" };
    if (j.k === "denied") return { k: "denied" };
    if (j.k === "toast" && typeof j.id === "string") return { k: "toast", id: j.id, app: String(j.app ?? "").slice(0, 80), t: String(j.t ?? "").slice(0, 200), b: String(j.b ?? "").slice(0, 400), at: Number(j.at) || Date.now() };
  } catch {
    /* not a line we know */
  }
  return null;
}
