import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from "electron";
import type { BillingInterval, BillingStatus } from "../shared/billing";
import type {
  MailAccount, MailAssistAction, MailConnectEvent, MailDraftText, MailHistoryItem, MailInfo, MailOutcome, MailProvider, MailSendProgress, MailSendRequest,
  ShareCreateRequest, ShareItem, ShareOptions, ShareOutcome, SharePreview, ShareProgress,
} from "../shared/share";
import type { ActionDef, AskEvent, DropFile, DropJobRequest, DropUsageSummary, JobProgress, JobResult } from "../shared/drop";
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
import type { UpdateStatus } from "../shared/update";

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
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
    /** Size of the visible notch shape, so the main process can make it a drop target while files are dragged. */
    shape: (width: number, height: number) => ipcRenderer.send("notch:shape", { width, height }),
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
    captureScreen: (): Promise<string | null> => ipcRenderer.invoke("screenshot:capture"),
    /** Opens an https: (or mailto:) link in the default browser / mail app. Resolves false for anything else. */
    openExternal: (url: string): Promise<boolean> => ipcRenderer.invoke("system:open-external", url),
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
  billing: {
    status: (): Promise<BillingStatus> => ipcRenderer.invoke("billing:status"),
    /** Opens Razorpay checkout in the browser. Call status() again when the window regains focus. */
    subscribe: (interval: BillingInterval): Promise<{ ok: true } | { ok: false; error: string }> => ipcRenderer.invoke("billing:subscribe", interval),
    cancel: (): Promise<BillingStatus> => ipcRenderer.invoke("billing:cancel"),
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
  update: {
    status: (): Promise<UpdateStatus> => ipcRenderer.invoke("update:status"),
    check: (): Promise<UpdateStatus> => ipcRenderer.invoke("update:check"),
    /** Closes the app, installs the downloaded version and reopens. */
    install: (): Promise<boolean> => ipcRenderer.invoke("update:install"),
    onChange: (cb: (s: UpdateStatus) => void) => subscribe("update:changed", cb),
  },
  wake: {
    status: (): Promise<WakeState> => ipcRenderer.invoke("wake:status"),
    onChange: (cb: (s: WakeState) => void) => subscribe("wake:changed", cb),
  },
  drop: {
    /** Paths of dropped File objects (Electron no longer exposes File.path to pages). */
    register: (files: File[]): Promise<{ files: DropFile[]; actions: ActionDef[] }> => {
      const paths = files.map((f) => {
        try {
          return webUtils.getPathForFile(f);
        } catch {
          return "";
        }
      });
      return ipcRenderer.invoke("drop:register", paths.filter(Boolean));
    },
    registerText: (text: string): Promise<{ files: DropFile[]; actions: ActionDef[] }> => ipcRenderer.invoke("drop:register-text", text),
    actions: (fileIds: string[]): Promise<ActionDef[]> => ipcRenderer.invoke("drop:actions", fileIds),
    run: (req: DropJobRequest & { consent?: boolean }): Promise<{ jobId: string } | { error: string }> => ipcRenderer.invoke("drop:run", req),
    cancel: (jobId: string) => ipcRenderer.send("drop:cancel", jobId),
    onProgress: (cb: (p: JobProgress) => void) => subscribe("drop:progress", cb),
    onResult: (cb: (r: JobResult) => void) => subscribe("drop:result", cb),
    open: (path: string): Promise<boolean> => ipcRenderer.invoke("drop:open", path),
    show: (path: string): Promise<boolean> => ipcRenderer.invoke("drop:show", path),
    saveAs: (path: string): Promise<string | null> => ipcRenderer.invoke("drop:save-as", path),
    saveText: (text: string, name: string, format: "txt" | "md" | "docx" | "srt"): Promise<string | null> => ipcRenderer.invoke("drop:save-text", text, name, format),
    copy: (text: string): Promise<void> => ipcRenderer.invoke("drop:copy", text),
    chooseFolder: (purpose: "output" | "extract"): Promise<string | null> => ipcRenderer.invoke("drop:choose-folder", purpose),
    openOutputDir: (): Promise<boolean> => ipcRenderer.invoke("drop:open-output-dir"),
    outputDir: (): Promise<string> => ipcRenderer.invoke("drop:output-dir"),
    provider: (): Promise<string> => ipcRenderer.invoke("drop:provider"),
    ask: (sessionId: string, askId: string, question: string, history: { role: "user" | "assistant"; text: string }[]) =>
      ipcRenderer.send("drop:ask", sessionId, askId, question, history),
    cancelAsk: (askId: string) => ipcRenderer.send("drop:ask-cancel", askId),
    onAsk: (cb: (e: AskEvent) => void) => subscribe("drop:ask-event", cb),
    closeSession: (id: string) => ipcRenderer.send("drop:close-session", id),
    usage: (): Promise<DropUsageSummary> => ipcRenderer.invoke("drop:usage"),
    clearTemp: (): Promise<number> => ipcRenderer.invoke("drop:clear-temp"),
  },
  share: {
    /** Uploads and publishes. Progress and the final outcome arrive through onProgress / onResult. */
    create: (req: ShareCreateRequest): Promise<{ jobId: string }> => ipcRenderer.invoke("share:create", req),
    cancel: (jobId: string) => ipcRenderer.send("share:cancel", jobId),
    onProgress: (cb: (p: ShareProgress & { jobId: string }) => void) => subscribe("share:progress", cb),
    onResult: (cb: (r: { jobId: string; outcome: ShareOutcome }) => void) => subscribe("share:result", cb),
    list: (): Promise<{ ok: true; shares: ShareItem[] } | { ok: false; error: string; signIn: boolean }> => ipcRenderer.invoke("share:list"),
    update: (
      id: string,
      patch: { allowDownload?: boolean; title?: string; password?: string | null; maxDownloads?: number | null; expires?: ShareOptions["expires"]; extendBy?: Exclude<ShareOptions["expires"], "never"> },
    ): Promise<Result<ShareItem>> => ipcRenderer.invoke("share:update", id, patch),
    revoke: (id: string): Promise<Result<ShareItem>> => ipcRenderer.invoke("share:revoke", id),
    remove: (id: string): Promise<Result<void>> => ipcRenderer.invoke("share:delete", id),
    removeAll: (): Promise<Result<void>> => ipcRenderer.invoke("share:delete-all"),
    newLink: (id: string): Promise<Result<ShareItem>> => ipcRenderer.invoke("share:new-link", id),
    preview: (id: string): Promise<Result<SharePreview>> => ipcRenderer.invoke("share:preview", id),
    copy: (text: string): Promise<void> => ipcRenderer.invoke("share:copy", text),
    /** Cloud: choose files to store (registered like dropped files), and save a stored file to this PC. Resolves null when the save dialog is cancelled. */
    pickForCloud: (): Promise<DropFile[]> => ipcRenderer.invoke("cloud:pick"),
    download: (id: string): Promise<Result<string | null>> => ipcRenderer.invoke("cloud:download", id),
    open: (url: string): Promise<boolean> => ipcRenderer.invoke("share:open", url),
  },
  mail: {
    info: (): Promise<Result<MailInfo>> => ipcRenderer.invoke("mail:info"),
    /** Opens Google / Microsoft's own sign-in page in the browser; onConnect reports the result. */
    connect: (provider: MailProvider): Promise<{ connectId: string }> => ipcRenderer.invoke("mail:connect", provider),
    cancel: (id: string) => ipcRenderer.send("mail:cancel", id),
    onConnect: (cb: (e: MailConnectEvent & { connectId: string }) => void) => subscribe("mail:connect-event", cb),
    disconnect: (id: string): Promise<Result<void>> => ipcRenderer.invoke("mail:disconnect", id),
    setDefault: (id: string): Promise<Result<void>> => ipcRenderer.invoke("mail:default", id),
    send: (req: MailSendRequest): Promise<{ jobId: string }> => ipcRenderer.invoke("mail:send", req),
    onProgress: (cb: (p: MailSendProgress & { jobId: string }) => void) => subscribe("mail:progress", cb),
    onResult: (cb: (r: { jobId: string; outcome: MailOutcome }) => void) => subscribe("mail:result", cb),
    assist: (a: { assistId: string; action: MailAssistAction; draft: MailDraftText; fileIds: string[]; note?: string; language?: string }): Promise<{ ok: true; draft: MailDraftText } | { ok: false; error: string }> =>
      ipcRenderer.invoke("mail:assist", a),
    history: (): Promise<Result<MailHistoryItem[]>> => ipcRenderer.invoke("mail:history"),
    clearHistory: (): Promise<Result<void>> => ipcRenderer.invoke("mail:clear-history"),
  },
  /** Generic bridge for the notch tiles: channels are namespaced "tool:<area>:<op>" and handled in main/tools/. */
  tool: {
    invoke: (channel: string, ...args: unknown[]): Promise<any> => ipcRenderer.invoke(`tool:${channel}`, ...args),
    on: (channel: string, cb: (payload: any) => void) => subscribe(`tool:${channel}`, cb),
    /** Disk paths of File objects (dropped or picked); "" for files that only exist in memory. */
    pathsFor: (files: File[]): string[] =>
      files.map((f) => {
        try {
          return webUtils.getPathForFile(f);
        } catch {
          return "";
        }
      }),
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
