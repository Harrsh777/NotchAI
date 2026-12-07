import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type {
  ActionResult,
  ActivityEvent,
  AuthState,
  AssistantMode,
  CalendarSnapshot,
  ChatEvent,
  ChatTurn,
  Conversation,
  DeepPartial,
  DisplayInfo,
  HealthInfo,
  KeyStatusMap,
  ProviderId,
  ProviderResult,
  MediaState,
  Note,
  NotchCommand,
  Script,
  Settings,
  StoreSnapshot,
  StudioSection,
  TranscribeSession,
  WakeState,
} from "../shared/types";

type Rect = { x: number; y: number; width: number; height: number };
export type NotchGeometry = { display: Rect; window: Rect };

/** The only surface renderer code can use. No Node, no raw ipcRenderer. */

function subscribe<T>(channel: string, cb: (payload: T) => void) {
  const listener = (_e: IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api = {
  store: {
    snapshot: (): Promise<StoreSnapshot> => ipcRenderer.invoke("store:snapshot"),
    onChange: (cb: (s: StoreSnapshot) => void) => subscribe("store:changed", cb),
    updateSettings: (patch: DeepPartial<Settings>): Promise<Settings> => ipcRenderer.invoke("settings:update", patch),
    upsertScript: (s: Partial<Script>): Promise<Script> => ipcRenderer.invoke("scripts:upsert", s),
    deleteScript: (id: string): Promise<void> => ipcRenderer.invoke("scripts:delete", id),
    addNote: (text: string, source: Note["source"]): Promise<Note> => ipcRenderer.invoke("notes:add", text, source),
    deleteNote: (id: string): Promise<void> => ipcRenderer.invoke("notes:delete", id),
    saveConversation: (c: Conversation): Promise<void> => ipcRenderer.invoke("conversations:save", c),
    deleteConversation: (id?: string): Promise<void> => ipcRenderer.invoke("conversations:delete", id),
    continueConversation: (id: string) => ipcRenderer.send("conversations:continue", id),
    exportNotes: (): Promise<boolean> => ipcRenderer.invoke("notes:export"),
    deleteAll: (): Promise<boolean> => ipcRenderer.invoke("data:delete-all"),
  },
  notch: {
    setInteractive: (v: boolean) => ipcRenderer.send("notch:interactive", v),
    focus: () => ipcRenderer.send("notch:focus"),
    present: (scriptId: string) => ipcRenderer.send("notch:present", scriptId),
    geometry: (): Promise<NotchGeometry> => ipcRenderer.invoke("notch:geometry"),
    onGeometry: (cb: (g: NotchGeometry) => void) => subscribe("notch:geometry", cb),
    onCommand: (cb: (c: NotchCommand) => void) => subscribe("notch:command", cb),
  },
  studio: {
    open: (section: StudioSection, extra?: Record<string, string>): Promise<void> => ipcRenderer.invoke("studio:open", section, extra),
    onNavigate: (cb: (p: { section: StudioSection } & Record<string, string>) => void) => subscribe("studio:navigate", cb),
  },
  system: {
    displays: (): Promise<DisplayInfo[]> => ipcRenderer.invoke("displays:list"),
    shortcuts: (): Promise<{ accelerator: string; label: string; registered: boolean }[]> => ipcRenderer.invoke("shortcuts:list"),
    readClipboard: (): Promise<string> => ipcRenderer.invoke("clipboard:read"),
    writeClipboard: (text: string): Promise<void> => ipcRenderer.invoke("clipboard:write", text),
  },
  media: {
    state: (): Promise<MediaState> => ipcRenderer.invoke("media:state"),
    onChange: (cb: (m: MediaState) => void) => subscribe("media:changed", cb),
    command: (cmd: "toggle" | "next" | "prev") => ipcRenderer.send("media:command", cmd),
  },
  auth: {
    state: (): Promise<AuthState> => ipcRenderer.invoke("auth:state"),
    onChange: (cb: (s: AuthState) => void) => subscribe("auth:changed", cb),
    signIn: (mode: "login" | "signup"): Promise<void> => ipcRenderer.invoke("auth:sign-in", mode),
    cancel: () => ipcRenderer.send("auth:cancel"),
    signOut: (): Promise<void> => ipcRenderer.invoke("auth:sign-out"),
  },
  account: {
    activity: (): Promise<ActivityEvent[]> => ipcRenderer.invoke("account:activity"),
    deleteAccount: (password: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke("account:delete", password),
    syncNow: (): Promise<void> => ipcRenderer.invoke("account:sync-now"),
  },
  calendar: {
    get: (): Promise<CalendarSnapshot> => ipcRenderer.invoke("calendar:get"),
    add: (url: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke("calendar:add", url),
    remove: (index: number): Promise<void> => ipcRenderer.invoke("calendar:remove", index),
    refresh: (): Promise<CalendarSnapshot> => ipcRenderer.invoke("calendar:refresh"),
    onChange: (cb: (c: CalendarSnapshot) => void) => subscribe("calendar:changed", cb),
  },
  actions: {
    openApp: (name: string): Promise<ActionResult> => ipcRenderer.invoke("actions:open-app", name),
    spotify: (query: string): Promise<ActionResult> => ipcRenderer.invoke("actions:spotify", query),
    media: (action: "toggle" | "pause" | "resume" | "next" | "prev"): Promise<ActionResult> => ipcRenderer.invoke("actions:media", action),
  },
  wake: {
    status: (): Promise<WakeState> => ipcRenderer.invoke("wake:status"),
    onChange: (cb: (s: WakeState) => void) => subscribe("wake:changed", cb),
  },
  ai: {
    health: (): Promise<HealthInfo> => ipcRenderer.invoke("server:health"),
    transcribeSession: (purpose: "dictation" | "prompter"): Promise<TranscribeSession> => ipcRenderer.invoke("transcribe:session", purpose),
    chat: (id: string, mode: AssistantMode, messages: ChatTurn[]) => ipcRenderer.send("chat:start", id, mode, messages),
    cancel: (id: string) => ipcRenderer.send("chat:cancel", id),
    onChat: (cb: (e: ChatEvent) => void) => subscribe("chat:event", cb),
    keyStatus: (): Promise<KeyStatusMap> => ipcRenderer.invoke("ai:keys:status"),
    connect: (provider: ProviderId, key: string): Promise<ProviderResult> => ipcRenderer.invoke("ai:keys:connect", provider, key),
    clearKey: (provider: ProviderId): Promise<void> => ipcRenderer.invoke("ai:keys:clear", provider),
    models: (provider: ProviderId): Promise<ProviderResult> => ipcRenderer.invoke("ai:models", provider),
  },
};

export type NotchApi = typeof api;
contextBridge.exposeInMainWorld("notch", api);
