import { app, BrowserWindow, clipboard, dialog, shell, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from "electron";
import { copyFile, rm, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import type { ActionDef, DropFile, DropJobRequest, DropUsageSummary } from "../../shared/drop";
import { PROVIDERS, type ProviderId, type TranscribeSession } from "../../shared/types";
import { apiFetch, AuthRequiredError } from "../auth";
import { getKey } from "../secrets";
import { streamWithProvider } from "../providers";
import { store } from "../store";
import { getNotch } from "../windows";
import { directAiClient, serverAiClient } from "./ai-client";
import { actionsFor } from "./catalog";
import { cancelAllJobs, cancelJob, clearTemp, isProduced, runJob } from "./jobs";
import type { AiClient, SpeechClient } from "./job-types";
import { configureRoots, dropTempRoot, sanitizeName } from "./paths";
import { getFile, registerPaths, registerText } from "./registry";
import { ask, cancelAsk, clearSessions, closeSession } from "./session";
import { initUsage, recordUsage, usageSummary } from "./usage";
import { markdownToBlocks, writeDocx } from "./processors/docgen";

/** NotchDrop wiring: IPC, AI/speech clients bound to the signed-in account, folders and cleanup. */

type Handle = <A extends unknown[], R>(channel: string, fn: (e: IpcMainInvokeEvent, ...args: A) => R) => void;
type On = <A extends unknown[]>(channel: string, fn: (e: IpcMainEvent, ...args: A) => void) => void;

const SPEECH_LANGUAGES = ["en-US", "en-GB", "en-IN", "en-AU", "hi-IN", "es-US", "es-ES", "fr-FR", "fr-CA", "de-DE", "it-IT", "pt-BR", "ja-JP", "ko-KR", "zh-CN"];
const LANGUAGE_NAMES: Record<string, string> = {
  "en-US": "English (US)", "en-GB": "English (UK)", "en-IN": "English (India)", "en-AU": "English (Australia)", "hi-IN": "Hindi", "es-US": "Spanish (US)", "es-ES": "Spanish (Spain)",
  "fr-FR": "French", "fr-CA": "French (Canada)", "de-DE": "German", "it-IT": "Italian", "pt-BR": "Portuguese (Brazil)", "ja-JP": "Japanese", "ko-KR": "Korean", "zh-CN": "Chinese (Mandarin)",
};

export function outputDir() {
  const custom = store().getSettings().drop.outputDir;
  return custom ? resolve(custom) : join(app.getPath("downloads"), "NotchAI");
}

export function dropAi(): AiClient {
  const { ai } = store().getSettings();
  if (ai.provider === "notchai") return serverAiClient((path, init) => apiFetch(path, init), recordUsage);
  const provider = ai.provider;
  const info = PROVIDERS.find((p) => p.id === provider)!;
  return directAiClient(
    provider,
    info.name,
    async (o) => {
      const apiKey = await getKey(provider);
      if (!apiKey && !info.keyOptional) throw new Error(`Add your ${info.name} API key in Settings → AI model.`);
      const model = store().getSettings().ai.models[provider];
      if (!model) throw new Error(`Choose a ${info.name} model in Settings → AI model.`);
      await streamWithProvider({ provider: o.provider, apiKey, model, baseUrl: ai.customBaseUrl, system: o.system, turns: o.turns, signal: o.signal, onDelta: o.onDelta });
    },
    recordUsage,
  );
}

const speech: SpeechClient = {
  async session(languageCode: string, speakers: boolean): Promise<TranscribeSession> {
    let res: Response;
    try {
      res = await apiFetch("/v1/transcribe/session", { method: "POST", body: JSON.stringify({ languageCode, purpose: "file", speakers }), signal: AbortSignal.timeout(10_000) });
    } catch (err) {
      if (err instanceof AuthRequiredError) throw err;
      throw new Error("Can't reach NotchAI right now. Check your internet connection.");
    }
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(j.error ?? `Speech service error (HTTP ${res.status}).`);
    }
    return (await res.json()) as TranscribeSession;
  },
};

/** Fills in runtime choices (spoken languages) and the user's defaults. */
function decorate(actions: ActionDef[]): ActionDef[] {
  const s = store().getSettings();
  const spoken = SPEECH_LANGUAGES.includes(s.language) ? s.language : "en-US";
  return actions.map((a) => ({
    ...a,
    options: a.options?.map((o) => {
      if (o.key === "language" && a.id.match(/^(audio|video)\./)) return { ...o, choices: SPEECH_LANGUAGES.map((v) => ({ value: v, label: LANGUAGE_NAMES[v] })), default: spoken };
      if ((o.key === "language" || o.key === "target") && o.choices?.some((c) => c.value === s.drop.translateTo)) return { ...o, default: s.drop.translateTo };
      if (o.key === "ocrLanguages") return { ...o, default: s.drop.ocrLanguages };
      return o;
    }),
  }));
}

function withActions(files: DropFile[]) {
  return { files, actions: decorate(actionsFor(files)) };
}

function senderWindow(e: IpcMainInvokeEvent) {
  return BrowserWindow.fromWebContents(e.sender) ?? getNotch() ?? undefined;
}

export function initDrop() {
  const data = join(app.getPath("userData"), "data");
  configureRoots(join(app.getPath("temp"), "NotchAI-drop"), join(app.getPath("userData"), "cache"));
  initUsage(join(data, "drop-usage.json"));
  // Leftovers from a crash or force-quit never linger.
  void rm(dropTempRoot(), { recursive: true, force: true }).catch(() => {});
  app.on("will-quit", () => {
    cancelAllJobs();
    clearSessions();
  });
}

export function registerDropIpc(handle: Handle, on: On) {
  const str = (v: unknown, max = 4000) => (typeof v === "string" ? v.slice(0, max) : "");
  const send = (wc: WebContents, channel: string, payload: unknown) => {
    if (!wc.isDestroyed()) wc.send(channel, payload);
  };

  handle("drop:register", async (_e, paths: unknown) => withActions(await registerPaths(Array.isArray(paths) ? paths.map((p) => str(p)) : [])));
  handle("drop:register-text", async (_e, text: unknown) => {
    const t = str(text, 2_000_000);
    if (!t.trim()) return { files: [], actions: [] };
    return withActions(await registerText(t));
  });
  handle("drop:actions", (_e, ids: unknown) => {
    const files = (Array.isArray(ids) ? ids : []).map((id) => getFile(str(id, 64))?.info).filter((f): f is DropFile => !!f);
    return decorate(actionsFor(files));
  });
  handle("drop:run", (e, req: DropJobRequest & { consent?: boolean }) => {
    if (!req || typeof req !== "object") return { error: "Invalid request." };
    const wc = e.sender;
    return runJob(
      { action: req.action, fileIds: Array.isArray(req.fileIds) ? req.fileIds.map((x) => str(x, 64)) : [], options: req.options && typeof req.options === "object" ? req.options : {}, consent: req.consent === true },
      {
        settings: () => store().getSettings(),
        outDir: outputDir,
        ai: dropAi,
        speech: () => speech,
        progress: (p) => send(wc, "drop:progress", p),
        done: (r) => send(wc, "drop:result", r),
      },
    );
  });
  on("drop:cancel", (_e, jobId: unknown) => cancelJob(str(jobId, 64)));

  // Output actions accept only files NotchDrop itself produced in this session.
  handle("drop:open", async (_e, p: unknown) => {
    const path = str(p);
    if (!isProduced(path)) return false;
    return (await shell.openPath(path)) === "";
  });
  handle("drop:show", (_e, p: unknown) => {
    const path = str(p);
    if (!isProduced(path)) return false;
    shell.showItemInFolder(path);
    return true;
  });
  handle("drop:save-as", async (e, p: unknown) => {
    const path = str(p);
    if (!isProduced(path)) return null;
    const ext = extname(path).slice(1);
    const { canceled, filePath } = await dialog.showSaveDialog(senderWindow(e)!, { title: "Save as", defaultPath: path, filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : [] });
    if (canceled || !filePath) return null;
    if (resolve(filePath) !== resolve(path)) await copyFile(path, filePath);
    return filePath;
  });
  handle("drop:save-text", async (e, text: unknown, name: unknown, format: unknown) => {
    const body = str(text, 5_000_000);
    const fmt = format === "docx" || format === "md" || format === "srt" ? format : "txt";
    const base = sanitizeName(`${str(name, 120) || "NotchDrop"}.${fmt}`);
    const { canceled, filePath } = await dialog.showSaveDialog(senderWindow(e)!, {
      title: "Save",
      defaultPath: join(outputDir(), base),
      filters: [{ name: fmt.toUpperCase(), extensions: [fmt] }],
    });
    if (canceled || !filePath) return null;
    if (fmt === "docx") await writeDocx(markdownToBlocks(body), filePath, str(name, 120));
    else await writeFile(filePath, fmt === "txt" ? body.replace(/\r?\n/g, "\r\n") : body, "utf8");
    return filePath;
  });
  handle("drop:copy", (_e, text: unknown) => clipboard.writeText(str(text, 5_000_000)));
  handle("drop:choose-folder", async (e, purpose: unknown) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(senderWindow(e)!, {
      title: purpose === "output" ? "Where should NotchDrop save files?" : "Extract to…",
      defaultPath: outputDir(),
      properties: ["openDirectory", "createDirectory"],
    });
    if (canceled || !filePaths[0]) return null;
    if (purpose === "output") store().updateSettings({ drop: { outputDir: filePaths[0] } });
    return filePaths[0];
  });
  handle("drop:open-output-dir", async () => {
    const dir = outputDir();
    await import("node:fs/promises").then((fs) => fs.mkdir(dir, { recursive: true }));
    return (await shell.openPath(dir)) === "";
  });

  on("drop:ask", (e, sessionId: unknown, askId: unknown, question: unknown, history: unknown) => {
    const turns = Array.isArray(history)
      ? history.filter((t) => t && (t.role === "user" || t.role === "assistant") && typeof t.text === "string").map((t) => ({ role: t.role, text: str(t.text, 8000) }))
      : [];
    void ask(str(sessionId, 64), str(askId, 64), str(question, 4000), turns, dropAi(), (ev) => send(e.sender, "drop:ask-event", ev));
  });
  on("drop:ask-cancel", (_e, askId: unknown) => cancelAsk(str(askId, 64)));
  on("drop:close-session", (_e, id: unknown) => closeSession(str(id, 64)));

  handle("drop:usage", (): DropUsageSummary => usageSummary());
  handle("drop:clear-temp", async () => {
    clearSessions();
    return clearTemp();
  });
  handle("drop:output-dir", () => outputDir());
  handle("drop:provider", () => {
    const p: ProviderId = store().getSettings().ai.provider;
    return p === "notchai" ? "NotchAI (Amazon Bedrock)" : (PROVIDERS.find((x) => x.id === p)?.name ?? p);
  });
}
