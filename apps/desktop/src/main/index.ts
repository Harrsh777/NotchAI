import { app, BrowserWindow, clipboard, desktopCapturer, dialog, globalShortcut, ipcMain, Menu, nativeImage, powerMonitor, session, Tray, type IpcMainInvokeEvent, type IpcMainEvent } from "electron";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { store } from "./store";
import {
  allWindows,
  applyCaptureProtection,
  createNotchWindow,
  focusNotch,
  getNotch,
  isNotchVisible,
  listDisplays,
  notchGeometry,
  targetDisplay,
  openStudio,
  positionNotch,
  sendNotchCommand,
  setNotchInteractive,
  setNotchVisible,
  setNotchShape,
} from "./windows";
import { getMediaState, mediaCommand, onMedia, startMedia, stopMedia } from "./media";
import { cancelChat, connectProvider, health, providerModels, startChat, transcribeSession } from "./api";
import { clearAllKeys, clearKey, keyStatus, migrateLegacyKeys, setSecretScope } from "./secrets";
import { activity, authState, cancelSignIn, deleteAccount, isSignedIn, onAuth, restoreSession, signOut, startSignIn } from "./auth";
import { initSync, syncNow } from "./sync";
import { addFeed, getCalendar, onCalendar, removeFeed, startCalendar, stopCalendar, syncCalendars } from "./calendar";
import { checkForUpdates, getUpdateStatus, initUpdater, installNow, stopUpdater } from "./updater";
import { configureWake, getWakeStatus, onWakeStatus, setWakeEnabled, stopWake } from "./wake";
import { media as mediaAction, openApp, playOnSpotify } from "./actions";
import { captureActiveScreen } from "./screenshot";
import { cancelSubscription, getBilling, openExternal, subscribe as subscribeBilling } from "./billing";
import { initDrop, registerDropIpc } from "./drop";
import { registerToolIpc, toolShortcuts } from "./tools";
import { watchPlanFast } from "./tools/signals";
import { recorderShutdown } from "./tools/recorder";
import { dockConfigChanged, dockRecover, dockShutdown, setDockEnabled } from "./tools/dock";
import { registerShareMailIpc } from "./share/ipc";
import type { AssistantMode, ChatTurn, Conversation, DeepPartial, NotchCommand, ProviderId, Settings, StudioSection } from "../shared/types";

const BYOK = new Set<ProviderId>(["anthropic", "openai", "gemini", "custom"]);
function byok(p: unknown) {
  if (!BYOK.has(p as ProviderId)) throw new Error("Unknown provider");
  return p as Exclude<ProviderId, "notchai">;
}

app.setName("NotchAI");
app.setAppUserModelId("app.notchai.desktop");

// One NotchAI per user session. A second launch forwards its CLI command (e.g. from a Stream Deck).
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

// ---------- CLI / deep commands ----------

const CLI_COMMANDS: Record<string, NotchCommand | "studio" | "hide" | "show"> = {
  home: { type: "toggle-home" },
  prompter: { type: "prompter-toggle" },
  "prompter-playpause": { type: "prompter-playpause" },
  ask: { type: "ask" },
  note: { type: "note" },
  collapse: { type: "collapse" },
  studio: "studio",
  hide: "hide",
  show: "show",
};

function runCli(argv: string[]): boolean {
  const arg = argv.find((a) => a.startsWith("--command="));
  if (!arg) return false;
  const cmd = CLI_COMMANDS[arg.slice("--command=".length)];
  if (!cmd) return false;
  if (cmd === "studio") openStudio();
  else if (cmd === "hide") setNotchVisible(false);
  else if (cmd === "show") setNotchVisible(true);
  else sendNotchCommand(cmd);
  return true;
}

app.on("second-instance", (_e, argv) => {
  if (!runCli(argv)) openStudio();
});

// ---------- global shortcuts ----------

const SHORTCUTS: { accelerator: string; label: string; run: () => void }[] = [
  { accelerator: "Control+Alt+N", label: "Open / close the notch", run: () => sendNotchCommand({ type: "toggle-home" }) },
  { accelerator: "Control+Alt+P", label: "Start / stop teleprompter", run: () => sendNotchCommand({ type: "prompter-toggle" }) },
  { accelerator: "Control+Alt+Space", label: "Pause / resume teleprompter", run: () => sendNotchCommand({ type: "prompter-playpause" }) },
  { accelerator: "Control+Alt+Up", label: "Teleprompter faster", run: () => sendNotchCommand({ type: "prompter-speed", delta: 10 }) },
  { accelerator: "Control+Alt+Down", label: "Teleprompter slower", run: () => sendNotchCommand({ type: "prompter-speed", delta: -10 }) },
  { accelerator: "Alt+A", label: "Ask AI (voice)", run: () => sendNotchCommand({ type: "ask" }) },
  { accelerator: "Control+Alt+J", label: "Quick note (dictate)", run: () => sendNotchCommand({ type: "note" }) },
  { accelerator: "Control+Alt+F", label: "Search files, folders and tools", run: () => sendNotchCommand({ type: "open-tool", tool: "search" }) },
  ...toolShortcuts,
  { accelerator: "Control+Alt+H", label: "Hide / show NotchAI", run: () => setNotchVisible(!isNotchVisible()) },
];
const shortcutStatus: { accelerator: string; label: string; registered: boolean }[] = [];

function registerShortcuts() {
  globalShortcut.unregisterAll();
  shortcutStatus.length = 0;
  for (const s of SHORTCUTS) {
    let ok = false;
    try {
      ok = globalShortcut.register(s.accelerator, s.run);
    } catch {
      ok = false;
    }
    shortcutStatus.push({ accelerator: s.accelerator, label: s.label, registered: ok });
  }
}

// ---------- tray ----------

let tray: Tray | null = null;

function trayIcon() {
  const dir = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), "resources");
  const p = join(dir, "tray.png");
  const img = existsSync(p) ? nativeImage.createFromPath(p) : nativeImage.createEmpty();
  const hi = join(dir, "tray@2x.png");
  if (existsSync(hi)) img.addRepresentation({ scaleFactor: 2, buffer: nativeImage.createFromPath(hi).toPNG() });
  return img;
}

function buildTrayMenu() {
  if (!tray) return;
  const s = store().getSettings();
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "NotchAI", enabled: false },
      { type: "separator" },
      { label: "Open notch", accelerator: "Control+Alt+N", click: () => sendNotchCommand({ type: "toggle-home" }) },
      { label: "Start teleprompter", accelerator: "Control+Alt+P", click: () => sendNotchCommand({ type: "prompter-start" }) },
      { label: "Ask AI", accelerator: "Alt+A", click: () => sendNotchCommand({ type: "ask" }) },
      { label: "Quick note", accelerator: "Control+Alt+J", click: () => sendNotchCommand({ type: "note" }) },
      { type: "separator" },
      { label: "Scripts…", click: () => openStudio("scripts") },
      { label: "Notes…", click: () => openStudio("notes") },
      { label: "Settings…", click: () => openStudio("settings") },
      { type: "separator" },
      { label: "Show notch", type: "checkbox", checked: isNotchVisible(), click: (i) => setNotchVisible(i.checked) },
      {
        label: "Hide from screen share & recordings",
        type: "checkbox",
        checked: s.hideFromCapture,
        click: (i) => store().updateSettings({ hideFromCapture: i.checked }),
      },
      {
        label: "Launch at login",
        type: "checkbox",
        checked: s.launchAtLogin,
        click: (i) => store().updateSettings({ launchAtLogin: i.checked }),
      },
      { type: "separator" },
      ...(getUpdateStatus().state === "ready"
        ? [{ label: `Restart to update to ${getUpdateStatus().version}`, click: () => void installNow() }, { type: "separator" as const }]
        : []),
      { label: "Quit NotchAI", click: () => app.quit() },
    ]),
  );
}

function createTray() {
  tray = new Tray(trayIcon());
  tray.setToolTip("NotchAI");
  tray.on("click", () => sendNotchCommand({ type: "toggle-home" }));
  tray.on("double-click", () => openStudio());
  buildTrayMenu();
}

// ---------- settings side effects ----------

let lastSettings: Settings = store().getSettings();

function applySettings(next: Settings) {
  const prev = lastSettings;
  lastSettings = next;
  if (prev.hideFromCapture !== next.hideFromCapture) applyCaptureProtection(next.hideFromCapture);
  if (prev.displayId !== next.displayId || JSON.stringify(prev.calibration) !== JSON.stringify(next.calibration)) positionNotch();
  if (prev.dock !== next.dock) void setDockEnabled(next.dock);
  else if (prev.dockSize !== next.dockSize || prev.dockStyle !== next.dockStyle) dockConfigChanged();
  if (prev.launchAtLogin !== next.launchAtLogin) applyLoginItem(next.launchAtLogin);
  if (prev.wakeWord !== next.wakeWord || (next.wakeWord && prev.language !== next.language)) {
    if (prev.language !== next.language) setWakeEnabled(false, next.language);
    setWakeEnabled(next.wakeWord && isSignedIn(), next.language);
  }
}

function applyLoginItem(enabled: boolean) {
  // In development this would register the bare electron.exe, so only touch it for the installed app.
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: enabled, args: ["--hidden-start"] });
}

// ---------- IPC (every handler validates that the caller is one of our own windows) ----------

function trusted(e: IpcMainInvokeEvent | IpcMainEvent) {
  const url = e.senderFrame?.url ?? "";
  const dev = process.env.ELECTRON_RENDERER_URL;
  return (dev && url.startsWith(dev)) || url.startsWith("file://");
}

function handle<A extends unknown[], R>(channel: string, fn: (e: IpcMainInvokeEvent, ...args: A) => R) {
  ipcMain.handle(channel, (e, ...args) => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    return fn(e, ...(args as A));
  });
}

function on<A extends unknown[]>(channel: string, fn: (e: IpcMainEvent, ...args: A) => void) {
  ipcMain.on(channel, (e, ...args) => {
    if (trusted(e)) fn(e, ...(args as A));
  });
}

const str = (v: unknown, max = 200_000) => (typeof v === "string" ? v.slice(0, max) : "");
const MAX_IMAGE_CHARS = 4_000_000;

function registerIpc() {
  handle("store:snapshot", () => store().snapshot());
  handle("settings:update", (_e, patch: DeepPartial<Settings>) => store().updateSettings(patch ?? {}));
  handle("scripts:upsert", (_e, s: { id?: string; title?: string; body?: string }) =>
    store().upsertScript({ id: s?.id ? str(s.id, 64) : undefined, title: s?.title !== undefined ? str(s.title, 200) : undefined, body: s?.body !== undefined ? str(s.body) : undefined }),
  );
  handle("scripts:delete", (_e, id: string) => store().deleteScript(str(id, 64)));
  handle("notes:add", (_e, text: string, source: "voice" | "typed" | "ai") =>
    store().addNote(str(text, 50_000), source === "voice" || source === "ai" ? source : "typed"),
  );
  handle("notes:delete", (_e, id: string) => store().deleteNote(str(id, 64)));
  handle("conversations:save", (_e, c: Conversation) => {
    if (!c || typeof c.id !== "string" || !Array.isArray(c.turns)) return;
    store().saveConversation({
      id: str(c.id, 64),
      title: str(c.title, 120),
      mode: c.mode,
      model: str(c.model, 120),
      turns: c.turns.slice(-60).map((t) => ({ role: t.role === "assistant" ? "assistant" : "user", text: str(t.text, 20_000) })),
      createdAt: Number(c.createdAt) || Date.now(),
      updatedAt: Date.now(),
    });
  });
  handle("conversations:delete", (_e, id?: string) => store().deleteConversation(id ? str(id, 64) : undefined));
  on("conversations:continue", (_e, id: string) => sendNotchCommand({ type: "ask-continue", conversationId: str(id, 64) }));
  handle("notes:export", async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined;
    const { canceled, filePath } = await dialog.showSaveDialog(win!, {
      title: "Export notes",
      defaultPath: `NotchAI notes ${new Date().toISOString().slice(0, 10)}.md`,
      filters: [{ name: "Markdown", extensions: ["md"] }],
    });
    if (canceled || !filePath) return false;
    const md = store()
      .snapshot()
      .notes.map((n) => `## ${new Date(n.createdAt).toLocaleString()}\n\n${n.text}\n`)
      .join("\n");
    await writeFile(filePath, `# NotchAI notes\n\n${md}`, "utf8");
    return true;
  });
  handle("auth:state", () => authState());
  handle("auth:sign-in", (_e, mode: unknown) => startSignIn(mode === "signup" ? "signup" : "login"));
  on("auth:cancel", () => cancelSignIn());
  handle("auth:sign-out", () => signOut());
  handle("account:activity", () => activity());
  handle("account:delete", (_e, password: string) => deleteAccount(str(password, 256)));
  handle("account:sync-now", () => syncNow());

  handle("data:delete-all", async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined;
    const { response } = await dialog.showMessageBox(win!, {
      type: "warning",
      buttons: ["Delete everything", "Cancel"],
      defaultId: 1,
      cancelId: 1,
      title: "Delete all data",
      message: "Delete all scripts, notes, conversations and settings in your NotchAI account?",
      detail: "This also removes them from your other devices. Saved API keys and calendar links on this PC are removed too. This can't be undone.",
    });
    if (response !== 0) return false;
    store().deleteAll();
    clearAllKeys();
    await syncCalendars();
    return true;
  });

  handle("displays:list", () => listDisplays());
  handle("shortcuts:list", () => shortcutStatus);
  handle("clipboard:read", async () => (await clipboard.readText()).slice(0, 200_000));
  handle("clipboard:write", (_e, text: string) => clipboard.writeText(str(text)));
  handle("screenshot:capture", () => captureActiveScreen());

  on("notch:interactive", (_e, v: boolean) => setNotchInteractive(!!v));
  on("notch:focus", () => focusNotch());
  handle("notch:geometry", () => notchGeometry());
  on("notch:present", (_e, scriptId: string) => sendNotchCommand({ type: "prompter-start", scriptId: str(scriptId, 64) }));
  handle("studio:open", (_e, section: StudioSection, extra?: Record<string, string>) => {
    openStudio(section, extra);
  });

  handle("media:state", () => getMediaState());
  on("media:command", (_e, cmd: "toggle" | "next" | "prev") => {
    if (cmd === "toggle" || cmd === "next" || cmd === "prev") mediaCommand(cmd);
  });

  handle("server:health", () => health());
  handle("transcribe:session", (_e, purpose: "dictation" | "prompter") => transcribeSession(purpose === "prompter" ? "prompter" : "dictation"));
  on("chat:start", (e, id: string, mode: AssistantMode, messages: ChatTurn[]) => {
    const valid = Array.isArray(messages) ? messages.filter((m) => m && (m.role === "user" || m.role === "assistant")) : [];
    // Only the most recent screenshot is sent; earlier ones would just inflate every follow-up.
    let lastImage = -1;
    valid.forEach((m, i) => typeof m.image === "string" && m.image.startsWith("data:image/") && m.image.length <= MAX_IMAGE_CHARS && (lastImage = i));
    const turns: ChatTurn[] = valid.map((m, i) => ({ role: m.role, text: str(m.text, 12_000), ...(i === lastImage ? { image: m.image } : {}) }));
    void startChat(e.sender, str(id, 64), mode, turns);
  });
  on("chat:cancel", (_e, id: string) => cancelChat(str(id, 64)));

  // Provider keys: the UI can connect or clear a key and see a masked hint, but can never read a key back.
  handle("ai:keys:status", () => keyStatus());
  handle("ai:keys:connect", (_e, provider: unknown, key: string) => connectProvider(byok(provider), str(key, 500)));
  handle("ai:keys:clear", (_e, provider: unknown) => clearKey(byok(provider)));
  handle("ai:models", (_e, provider: unknown) => providerModels(byok(provider)));

  // Calendar: links are write-only from the UI's point of view (stored encrypted, shown masked).
  handle("calendar:get", () => getCalendar());
  handle("calendar:add", (_e, url: string) => addFeed(str(url, 2000)));
  handle("calendar:remove", (_e, index: number) => removeFeed(Math.max(0, Math.floor(Number(index) || 0))));
  handle("calendar:refresh", () => syncCalendars());

  // Local actions Luma can take on voice/typed commands.
  handle("actions:open-app", (_e, name: string) => openApp(str(name, 120)));
  handle("actions:spotify", (_e, query: string) => playOnSpotify(str(query, 200)));
  handle("actions:media", (_e, action: string) => {
    const ok = ["toggle", "pause", "resume", "next", "prev"] as const;
    const a = ok.find((x) => x === action);
    return a ? mediaAction(a) : { ok: false, message: "Unknown media action." };
  });

  handle("billing:status", () => getBilling());
  handle("billing:subscribe", async (_e, interval: unknown) => {
    const r = await subscribeBilling(interval === "yearly" ? "yearly" : "monthly");
    if (r.ok) watchPlanFast(); // the notch notices the upgrade a few seconds after payment
    return r;
  });
  handle("billing:cancel", () => cancelSubscription());
  handle("system:open-external", (_e, url: string) => openExternal(str(url, 2000)));

  handle("wake:status", () => getWakeStatus());
  handle("update:status", () => getUpdateStatus());
  handle("update:check", () => checkForUpdates());
  handle("update:install", () => installNow());
  handle("tool:hello:preview", () => {
    if (!isNotchVisible()) setNotchVisible(true);
    sendNotchCommand({ type: "greet" });
  });
  on("notch:shape", (_e, rect: { width: number; height: number }) => setNotchShape(rect));

  // NotchDrop: drag-and-drop file assistant.
  registerDropIpc(handle, on);
  // NotchShare (links) and NotchMail (email).
  registerShareMailIpc(handle, on);
  // Notch tiles (weather, reminders, capture, search...).
  registerToolIpc(handle, on);
}

// ---------- app lifecycle ----------

let lastAuthUser: string | null = null;

app.whenReady().then(async () => {
  // Microphone (voice) and camera (mirror) only for our own pages; everything else is denied.
  const allowed = new Set(["media", "clipboard-sanitized-write", "notifications"]);
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => {
    // Capturing the PC's sound (Meeting) and the Liquid Glass backdrop go through "display-capture": only the notch
    // window may ask, and setDisplayMediaRequestHandler below still decides what is actually shared.
    if (permission === "display-capture") return cb(!!getNotch() && wc === getNotch()!.webContents);
    cb(allowed.has(permission) && allWindows().some((w) => w.webContents === wc));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));

  // Liquid Glass: only the notch window may capture, only its own display, and only while it is excluded from
  // capture itself (otherwise the glass would see itself). Frames stay on the GPU and are never stored or sent.
  session.defaultSession.setDisplayMediaRequestHandler(
    async (request, callback) => {
      const notchWin = getNotch();
      const settings = store().getSettings();
      // Meeting copilot: the sound the PC is playing (a call, even through headphones), only for the notch window and
      // only when it asks for audio. getDisplayMedia insists on a video source; the renderer drops that track at once.
      if (notchWin && request.frame === notchWin.webContents.mainFrame && request.audioRequested) {
        const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
        const source = sources.find((s) => s.display_id === String(targetDisplay().id)) ?? sources[0];
        callback(source ? { video: source, audio: "loopback" } : {});
        return;
      }
      if (!notchWin || request.frame !== notchWin.webContents.mainFrame || settings.theme !== "liquid" || !settings.hideFromCapture) {
        callback({});
        return;
      }
      const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
      const target = String(targetDisplay().id);
      const source = sources.find((s) => s.display_id === target) ?? sources[0];
      callback(source ? { video: source } : {});
    },
    { useSystemPicker: false },
  );

  migrateLegacyKeys();
  initDrop();
  initSync();
  let wasSigningIn = false;
  onAuth((s) => {
    const id = s.status === "signed-in" ? s.user.id : null;
    if (s.status === "signing-in") wasSigningIn = true;
    setSecretScope(id);
    for (const w of allWindows()) w.webContents.send("auth:changed", s);
    if (id !== lastAuthUser) {
      const interactive = wasSigningIn;
      if (id) wasSigningIn = false;
      lastAuthUser = id;
      void syncCalendars();
      setWakeEnabled(!!id && store().getSettings().wakeWord, store().getSettings().language);
      buildTrayMenu();
      // Right after an interactive sign-in (not on every launch), bring the user to Studio so they see they're in.
      if (id && interactive) openStudio("scripts");
    }
  });
  await restoreSession();
  registerIpc();
  createNotchWindow();
  createTray();
  registerShortcuts();
  startMedia();
  applyLoginItem(store().getSettings().launchAtLogin);
  dockRecover(store().getSettings().dock);
  void setDockEnabled(store().getSettings().dock);

  store().onChange((snap) => {
    applySettings(snap.settings);
    buildTrayMenu();
    for (const w of allWindows()) w.webContents.send("store:changed", snap);
  });
  onMedia((m) => getNotch()?.webContents.send("media:changed", m));

  // Morning hello: the first time the PC wakes, unlocks or starts on a given morning.
  const helloFile = join(app.getPath("userData"), "hello-day.txt");
  const maybeGreet = () => {
    const now = new Date();
    const day = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
    if (!store().getSettings().morningHello || !isSignedIn() || !isNotchVisible() || now.getHours() < 4 || now.getHours() >= 12) return;
    try {
      if (existsSync(helloFile) && readFileSync(helloFile, "utf8").trim() === day) return;
      writeFileSync(helloFile, day);
    } catch {
      /* worst case it greets twice */
    }
    sendNotchCommand({ type: "greet" });
  };
  const greetSoon = () => setTimeout(maybeGreet, 2500);
  powerMonitor.on("resume", greetSoon);
  powerMonitor.on("unlock-screen", greetSoon);
  setTimeout(maybeGreet, 6000);

  startCalendar();
  onCalendar((c) => {
    for (const w of allWindows()) w.webContents.send("calendar:changed", c);
  });
  configureWake((rest) => {
    if (!isNotchVisible()) setNotchVisible(true);
    sendNotchCommand({ type: "wake", rest: rest.slice(0, 500) });
  });
  initUpdater((st) => {
    for (const w of allWindows()) w.webContents.send("update:changed", st);
    buildTrayMenu();
  });
  onWakeStatus((st) => {
    for (const w of allWindows()) w.webContents.send("wake:changed", st);
  });
  setWakeEnabled(isSignedIn() && store().getSettings().wakeWord, store().getSettings().language);

  const settings = store().getSettings();
  // Not signed in yet (first launch, or after signing out): open Studio, which shows the walkthrough and sign-in.
  if (!isSignedIn() && !process.argv.includes("--hidden-start")) openStudio("scripts");
  // A first launch can also carry a command, e.g. `NotchAI.exe --command=prompter`.
  getNotch()?.webContents.once("did-finish-load", () => setTimeout(() => runCli(process.argv), 300));
});

// The app lives in the tray: closing Studio must not quit.
app.on("window-all-closed", () => {});
app.on("will-quit", () => {
  stopUpdater();
  globalShortcut.unregisterAll();
  stopMedia();
  stopWake();
  stopCalendar();
  dockShutdown();
  recorderShutdown();
});
