// Types shared by the main process, preload bridge and renderer windows.
import type { DropSettings } from "./drop";
import type { TileLayout } from "./tiles";
import { DEFAULT_PULSE, type PulseSettings } from "./pulse";
import { DEFAULT_SIGNALS, type SignalsSettings } from "./signals";

export type Theme = "midnight" | "graphite" | "glass" | "liquid";
export type Accent = "amber" | "violet" | "cyan" | "rose" | "lime";
/** Look of the bottom dock: glass shelf, plus animated variants. */
export type DockStyle = "glass" | "midnight" | "snow" | "aurora" | "ember" | "neon" | "stars";
export const DOCK_STYLES: DockStyle[] = ["glass", "midnight", "snow", "aurora", "ember", "neon", "stars"];
export type AssistantMode = "general" | "creator" | "professional" | "developer" | "student" | "interview" | "rehearse";

export interface PrompterSettings {
  fontSize: number; // px
  wpm: number; // auto-scroll pace in words per minute
  align: "left" | "center";
  mirror: boolean;
  voiceFollow: boolean;
  countdown: number; // seconds, 0 = off
  width: "compact" | "wide";
}

/** What the expanded notch shows. Presets fill in `widgets`; touching a widget switches to "custom". */
export type NotchPreset = "full" | "search" | "clock" | "minimal" | "custom";

export interface NotchWidgets {
  /** A big "Ask Luma or type a command" bar. */
  search: boolean;
  nowPlaying: boolean;
  calendar: boolean;
  /** Large date & time. */
  clock: boolean;
  /** Teleprompter / Ask Luma / Quick note buttons. */
  actions: boolean;
  mirror: boolean;
  /** "Drop a file here" tile for NotchDrop. */
  drop: boolean;
}

export interface LayoutSettings {
  preset: NotchPreset;
  widgets: NotchWidgets;
  searchSize: "regular" | "large";
  /** Collapsed notch: show the time / date on either side of the camera. */
  idleClock: boolean;
  idleDate: boolean;
  clock24h: boolean;
  /** Show the Nook / Scripts tab bar. */
  showTabs: boolean;
  /** notch: grows out of the screen edge; island: a pill floating just below it; line: a slim bar until you open it. */
  shape: NotchShape;
  /** Size of the whole notch, 0.8 – 1.25. */
  scale: number;
  /** A soft light around the notch's edge. */
  edge: EdgeLight;
}

export type NotchShape = "notch" | "island" | "line";
export type EdgeLight = "off" | "soft" | "breathe" | "comet";
export const NOTCH_SHAPES: NotchShape[] = ["notch", "island", "line"];
export const EDGE_LIGHTS: EdgeLight[] = ["off", "soft", "breathe", "comet"];
export const SCALE_MIN = 0.8;
export const SCALE_MAX = 1.25;

/** Reads the look settings safely (older saved settings do not have them). */
export function notchLook(l: Partial<LayoutSettings> | undefined): { shape: NotchShape; scale: number; edge: EdgeLight } {
  const scale = typeof l?.scale === "number" && Number.isFinite(l.scale) ? Math.min(SCALE_MAX, Math.max(SCALE_MIN, l.scale)) : 1;
  return {
    shape: NOTCH_SHAPES.includes(l?.shape as NotchShape) ? (l!.shape as NotchShape) : "notch",
    scale,
    edge: EDGE_LIGHTS.includes(l?.edge as EdgeLight) ? (l!.edge as EdgeLight) : "off",
  };
}

export const PRESET_WIDGETS: Record<Exclude<NotchPreset, "custom">, NotchWidgets> = {
  full: { search: false, nowPlaying: true, calendar: true, clock: false, actions: true, mirror: true, drop: false },
  search: { search: true, nowPlaying: false, calendar: false, clock: false, actions: false, mirror: false, drop: false },
  clock: { search: false, nowPlaying: false, calendar: true, clock: true, actions: false, mirror: false, drop: false },
  minimal: { search: true, nowPlaying: true, calendar: false, clock: false, actions: false, mirror: false, drop: false },
};

export interface Settings {
  /** null = automatic (built-in laptop screen, where the webcam is). */
  displayId: number | null;
  /** Horizontal / vertical nudge per display id, to line the notch up with the physical camera. */
  calibration: Record<string, { x: number; y: number }>;
  hideFromCapture: boolean;
  launchAtLogin: boolean;
  /** A "hello" greeting in the notch the first time the PC wakes up each morning. */
  morningHello: boolean;
  /** true: the notch opens when the pointer rests on it; false: it opens only when clicked. */
  hoverToExpand: boolean;
  theme: Theme;
  accent: Accent;
  opacity: number; // 0.6 – 1
  language: string; // Transcribe language code
  assistantMode: AssistantMode;
  prompter: PrompterSettings;
  ai: AiSettings;
  activeScriptId: string | null;
  onboarded: boolean;
  /** Keep Luma conversations on this PC so you can pick them up later. */
  saveHistory: boolean;
  /** Listen locally for "Hey Luma" (Windows offline speech recognition; no audio leaves the PC until it hears it). */
  wakeWord: boolean;
  /** The first-run walkthrough has been completed (or skipped) on this PC. */
  tourDone: boolean;
  /** macOS-style dock at the bottom of the screen; the Windows taskbar auto-hides while it is on. */
  dock: boolean;
  /** Icon size of the dock in px (32-72). The pinned apps are the ones pinned to the Windows taskbar. */
  dockSize: number;
  /** Look and animation of the dock. */
  dockStyle: DockStyle;
  layout: LayoutSettings;
  /** Order of the home-screen tiles and which ones are removed. */
  tiles: TileLayout;
  drop: DropSettings;
  /** News peeks, event-based weather and break reminders: the things that keep the notch alive. */
  pulse: PulseSettings;
  /** Volume / brightness bars, battery, Wi-Fi, app notifications, important emails and plan changes in the notch. */
  signals: SignalsSettings;
  /** Watch for Meet / Teams / Zoom calls and show that one is going on. Off until the user turns it on. */
  meetingDetect: boolean;
  /** While a detected meeting is on, listen to it and keep a live transcript, then write notes when it ends. */
  meetingAutoNotes: boolean;
}

// ---------- accounts ----------

export interface AccountUser {
  id: string;
  email: string;
}

export type AuthState =
  | { status: "signed-out"; error?: string }
  | { status: "signing-in"; mode: "login" | "signup" }
  | { status: "signed-in"; user: AccountUser; sync: SyncStatus };

export interface SyncStatus {
  state: "idle" | "syncing" | "error" | "offline";
  lastSync?: number;
  error?: string;
}

export interface ActivityEvent {
  at: string;
  event: string;
  ok: boolean;
  ip?: string;
  ua?: string;
  detail?: Record<string, string | number | boolean>;
}

// ---------- AI providers (bring your own key) ----------

export type ProviderId = "notchai" | "anthropic" | "openai" | "gemini" | "custom";

export interface AiSettings {
  provider: ProviderId;
  /** Selected model per provider. */
  models: Partial<Record<ProviderId, string>>;
  /** Base URL for OpenAI-compatible servers (Ollama, LM Studio, Groq, OpenRouter, ...). */
  customBaseUrl: string;
}

export interface ProviderInfo {
  id: ProviderId;
  name: string;
  tagline: string;
  needsKey: boolean;
  keyOptional?: boolean;
  keyUrl?: string;
  keyPlaceholder?: string;
}

export const PROVIDERS: ProviderInfo[] = [
  { id: "notchai", name: "NotchAI", tagline: "Included with your plan", needsKey: false },
  { id: "anthropic", name: "Anthropic Claude", tagline: "Your Anthropic API key", needsKey: true, keyUrl: "https://console.anthropic.com/settings/keys", keyPlaceholder: "sk-ant-…" },
  { id: "openai", name: "OpenAI", tagline: "Your OpenAI API key", needsKey: true, keyUrl: "https://platform.openai.com/api-keys", keyPlaceholder: "sk-…" },
  { id: "gemini", name: "Google Gemini", tagline: "Your Google AI Studio key", needsKey: true, keyUrl: "https://aistudio.google.com/apikey", keyPlaceholder: "AIza…" },
  { id: "custom", name: "OpenAI-compatible", tagline: "Ollama, LM Studio, Groq, OpenRouter…", needsKey: true, keyOptional: true, keyPlaceholder: "Optional for local servers" },
];

export interface ProviderKeyStatus {
  set: boolean;
  /** Last 4 characters only, for display. The key itself never leaves the main process. */
  hint?: string;
}
export type KeyStatusMap = Partial<Record<ProviderId, ProviderKeyStatus>>;

export interface ProviderModel {
  id: string;
  label: string;
}

export interface ProviderResult {
  ok: boolean;
  models?: ProviderModel[];
  error?: string;
}

// ---------- Calendar ----------

export interface CalendarEvent {
  id: string;
  title: string;
  start: number; // epoch ms
  end: number;
  allDay: boolean;
  location?: string;
  calendar: string;
}

export interface CalendarFeedInfo {
  index: number;
  label: string;
  /** Masked link (hostname + tail) for display; the full secret link never leaves the main process. */
  host: string;
  ok: boolean;
  error?: string;
  count: number;
}

export interface CalendarSnapshot {
  events: CalendarEvent[];
  feeds: CalendarFeedInfo[];
  lastSync: number;
}

export type WakeState = { state: "off" | "starting" | "listening" | "error"; message?: string };

export interface ActionResult {
  ok: boolean;
  message: string;
}

export interface Script {
  id: string;
  title: string;
  body: string;
  createdAt: number;
  updatedAt: number;
}

export interface Note {
  id: string;
  text: string;
  source: "voice" | "typed" | "ai";
  createdAt: number;
}

export interface Conversation {
  id: string;
  title: string;
  mode: AssistantMode;
  model: string;
  turns: ChatTurn[];
  createdAt: number;
  updatedAt: number;
}

export interface StoreSnapshot {
  settings: Settings;
  scripts: Script[];
  notes: Note[];
  conversations: Conversation[];
}

export interface MediaState {
  active: boolean;
  app?: string;
  title?: string;
  artist?: string;
  album?: string;
  playing?: boolean;
  art?: string | null;
}

export interface DisplayInfo {
  id: number;
  label: string;
  internal: boolean;
  primary: boolean;
  bounds: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
}

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
  /** Base64-encoded image data with media type (e.g., "data:image/png;base64,...") */
  image?: string;
}

export type ChatEvent =
  | { id: string; type: "meta"; modelId: string }
  | { id: string; type: "delta"; text: string }
  | { id: string; type: "done" }
  | { id: string; type: "error"; message: string };

export interface TranscribeSession {
  url: string;
  sampleRate: number;
  languageCode: string;
  expiresAt: number;
}

export interface HealthInfo {
  ok: boolean;
  models?: string[];
  transcribe?: boolean;
  error?: string;
}

/** Commands sent from the main process (tray, global shortcuts, CLI) to the notch UI. */
export type NotchCommand =
  | { type: "toggle-home" }
  | { type: "prompter-toggle" }
  | { type: "prompter-start"; scriptId?: string }
  | { type: "prompter-playpause" }
  | { type: "prompter-speed"; delta: number }
  | { type: "ask" }
  | { type: "ask-continue"; conversationId: string }
  | { type: "wake"; rest?: string }
  | { type: "note" }
  | { type: "open-tool"; tool: string }
  | { type: "greet" }
  | { type: "collapse" };

export type StudioSection = "scripts" | "notes" | "history" | "cloud" | "share" | "mail" | "inbox" | "account" | "billing" | "settings" | "help";

export const DEFAULT_SETTINGS: Settings = {
  displayId: null,
  calibration: {},
  hideFromCapture: true,
  launchAtLogin: false,
  morningHello: true,
  hoverToExpand: true,
  theme: "midnight",
  accent: "amber",
  opacity: 1,
  language: "en-US",
  assistantMode: "general",
  prompter: { fontSize: 26, wpm: 140, align: "center", mirror: false, voiceFollow: true, countdown: 3, width: "compact" },
  ai: { provider: "notchai", models: { anthropic: "claude-opus-5-5" }, customBaseUrl: "http://localhost:11434/v1" },
  activeScriptId: null,
  onboarded: false,
  saveHistory: true,
  wakeWord: false,
  tourDone: false,
  dock: false,
  dockSize: 44,
  dockStyle: "snow",
  layout: {
    preset: "full",
    widgets: PRESET_WIDGETS.full,
    searchSize: "regular",
    idleClock: false,
    idleDate: false,
    clock24h: false,
    showTabs: true,
    shape: "notch",
    scale: 1,
    edge: "off",
  },
  tiles: { order: [], hidden: [] },
  drop: { cloudConsent: "ask", outputDir: "", ocrLanguages: "eng", translateTo: "English" },
  pulse: DEFAULT_PULSE,
  signals: DEFAULT_SIGNALS,
  meetingDetect: false,
  meetingAutoNotes: true,
};

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? (T[K] extends unknown[] ? T[K] : DeepPartial<T[K]>) : T[K] };
