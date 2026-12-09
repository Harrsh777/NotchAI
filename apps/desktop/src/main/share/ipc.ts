import { app, BrowserWindow, clipboard, dialog, shell, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from "electron";
import { createWriteStream, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { unlink } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { MailAssistAction, MailDraftText, MailProvider, MailSendRequest, ShareCreateRequest, ShareOptions } from "../../shared/share";
import { apiFetch, AuthRequiredError } from "../auth";
import { dropAi } from "../drop";
import { dropTempRoot } from "../drop/paths";
import { getFile, registerPaths } from "../drop/registry";
import { MailClient } from "./mailclient";
import { ShareClient, type UrlStore } from "./client";

/** Electron glue for NotchShare and NotchMail: IPC, the local link store, and the browser / clipboard hand-offs. */

type Handle = <A extends unknown[], R>(channel: string, fn: (e: IpcMainInvokeEvent, ...args: A) => R) => void;
type On = <A extends unknown[]>(channel: string, fn: (e: IpcMainEvent, ...args: A) => void) => void;

/** apiFetch, with the "signed out" error given a name the clients recognise. */
async function api(path: string, init?: RequestInit) {
  try {
    return await apiFetch(path, init);
  } catch (err) {
    if (err instanceof AuthRequiredError) {
      const e = new Error("Sign in required");
      e.name = "AuthRequiredError";
      throw e;
    }
    throw err;
  }
}

/** Link URLs live in a small file next to the app's other data. They are only secret in the sense that anyone with the URL can open the share. */
function urlStore(): UrlStore {
  const file = join(app.getPath("userData"), "data", "share-links.json");
  let map: Record<string, string> = {};
  try {
    map = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    map = {};
  }
  let timer: NodeJS.Timeout | null = null;
  const flush = () => {
    timer = null;
    try {
      mkdirSync(join(app.getPath("userData"), "data"), { recursive: true });
      writeFileSync(`${file}.tmp`, JSON.stringify(map));
      renameSync(`${file}.tmp`, file);
    } catch {
      /* the link can still be re-issued from the server */
    }
  };
  const later = () => (timer ??= setTimeout(flush, 300));
  app.on("will-quit", () => timer && flush());
  return {
    get: (id) => map[id],
    set: (id, url) => ((map[id] = url), later()),
    delete: (id) => (delete map[id], later()),
    clear: () => {
      for (const k of Object.keys(map)) delete map[k];
      later();
    },
  };
}

const registered = (id: string) => {
  const f = getFile(id);
  return f ? { path: f.path, name: f.info.name, size: f.info.size, format: f.info.format } : undefined;
};

/** Only web links are ever handed to the OS. */
async function openExternal(url: string) {
  const u = new URL(url);
  const local = /^(127\.0\.0\.1|localhost)$/.test(u.hostname);
  if (u.protocol !== "https:" && !(local && u.protocol === "http:")) throw new Error("Blocked a non-web link.");
  await shell.openExternal(url);
}

export function registerShareMailIpc(handle: Handle, on: On) {
  const str = (v: unknown, max = 4000) => (typeof v === "string" ? v.slice(0, max) : "");
  const send = (wc: WebContents, channel: string, payload: unknown) => {
    if (!wc.isDestroyed()) wc.send(channel, payload);
  };

  const share = new ShareClient({ api, urls: urlStore(), file: registered, tempDir: dropTempRoot, openExternal });
  const mail = new MailClient({
    api,
    file: registered,
    openExternal,
    complete: async (task, text, instruction, signal) => (await dropAi().complete({ task, text, instruction }, { signal })).text,
  });

  const jobs = new Map<string, AbortController>();
  const job = () => {
    const id = randomUUID();
    const ac = new AbortController();
    jobs.set(id, ac);
    return { id, ac, done: () => jobs.delete(id) };
  };
  app.on("will-quit", () => jobs.forEach((j) => j.abort()));
  on("share:cancel", (_e, id: unknown) => jobs.get(str(id, 64))?.abort());

  // ----- NotchShare -----
  const options = (o: any): ShareOptions => ({
    allowDownload: o?.allowDownload !== false,
    expires: ["1h", "24h", "7d", "30d", "never"].includes(o?.expires) ? o.expires : "7d",
    password: typeof o?.password === "string" && o.password ? o.password.slice(0, 128) : undefined,
    maxDownloads: Number.isInteger(o?.maxDownloads) && o.maxDownloads > 0 ? o.maxDownloads : undefined,
    title: typeof o?.title === "string" ? o.title.slice(0, 80) : undefined,
  });

  handle("share:create", (e, raw: unknown) => {
    const r = (raw ?? {}) as Partial<ShareCreateRequest>;
    const req: ShareCreateRequest = {
      fileIds: Array.isArray(r.fileIds) ? r.fileIds.map((x) => str(x, 64)).slice(0, 50) : undefined,
      text: typeof r.text === "string" ? r.text.slice(0, 1_000_000) : undefined,
      name: str(r.name, 150) || undefined,
      options: options(r.options),
    };
    const j = job();
    void share
      .create(req, (p) => send(e.sender, "share:progress", { jobId: j.id, ...p }), j.ac.signal)
      .then((outcome) => send(e.sender, "share:result", { jobId: j.id, outcome }))
      .finally(j.done);
    return { jobId: j.id };
  });
  handle("share:list", async () => {
    try {
      return { ok: true as const, shares: await share.list() };
    } catch (err) {
      return { ok: false as const, error: (err as Error).message, signIn: (err as { signIn?: boolean }).signIn === true };
    }
  });
  const guard = async <T,>(fn: () => Promise<T>) => {
    try {
      return { ok: true as const, value: await fn() };
    } catch (err) {
      return { ok: false as const, error: (err as Error).message };
    }
  };
  handle("share:update", (_e, id: unknown, patch: any) =>
    guard(() =>
      share.update(str(id, 64), {
        ...(typeof patch?.allowDownload === "boolean" ? { allowDownload: patch.allowDownload } : {}),
        ...(typeof patch?.title === "string" ? { title: patch.title.slice(0, 80) } : {}),
        ...(patch?.password === null ? { password: null } : typeof patch?.password === "string" ? { password: patch.password.slice(0, 128) } : {}),
        ...(patch?.maxDownloads === null || Number.isInteger(patch?.maxDownloads) ? { maxDownloads: patch.maxDownloads } : {}),
        ...(["1h", "24h", "7d", "30d", "never"].includes(patch?.expires) ? { expires: patch.expires } : {}),
        ...(["1h", "24h", "7d", "30d"].includes(patch?.extendBy) ? { extendBy: patch.extendBy } : {}),
      }),
    ),
  );
  handle("share:revoke", (_e, id: unknown) => guard(() => share.revoke(str(id, 64))));
  handle("share:delete", (_e, id: unknown) => guard(() => share.remove(str(id, 64))));
  handle("share:delete-all", () => guard(() => share.removeAll()));
  handle("share:new-link", (_e, id: unknown) => guard(() => share.newLink(str(id, 64))));
  handle("share:preview", (_e, id: unknown) => guard(() => share.preview(str(id, 64))));
  // ----- Cloud: pick files to store, and save a stored file back to this PC -----
  handle("cloud:pick", async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const opts: Electron.OpenDialogOptions = { title: "Upload to your cloud", properties: ["openFile", "multiSelections"] };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    return r.canceled ? [] : registerPaths(r.filePaths.slice(0, 50));
  });
  handle("cloud:download", async (e, id: unknown) => {
    try {
      const info = await share.downloadInfo(str(id, 64));
      const win = BrowserWindow.fromWebContents(e.sender);
      const opts: Electron.SaveDialogOptions = { title: "Save to this PC", defaultPath: join(app.getPath("downloads"), info.name) };
      const pick = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
      if (pick.canceled || !pick.filePath) return { ok: true as const, value: null };
      const res = await fetch(info.url, { signal: AbortSignal.timeout(30 * 60_000) });
      if (!res.ok || !res.body) throw new Error(`The download failed (HTTP ${res.status}).`);
      try {
        await pipeline(Readable.fromWeb(res.body as never), createWriteStream(pick.filePath));
      } catch (err) {
        await unlink(pick.filePath).catch(() => {});
        throw err;
      }
      shell.showItemInFolder(pick.filePath);
      return { ok: true as const, value: pick.filePath };
    } catch (err) {
      return { ok: false as const, error: (err as Error).message || "The download failed." };
    }
  });
  handle("share:copy", (_e, text: unknown) => clipboard.writeText(str(text, 2000)));
  handle("share:open", async (_e, url: unknown) => {
    try {
      await openExternal(str(url, 2000));
      return true;
    } catch {
      return false;
    }
  });

  // ----- NotchMail -----
  handle("mail:info", () => guard(() => mail.info()));
  handle("mail:connect", (e, provider: unknown) => {
    const p: MailProvider = provider === "microsoft" ? "microsoft" : "google";
    const j = job();
    void mail.connect(p, (ev) => send(e.sender, "mail:connect-event", { connectId: j.id, ...ev }), j.ac.signal).finally(j.done);
    return { connectId: j.id };
  });
  handle("mail:disconnect", (_e, id: unknown) => guard(() => mail.disconnect(str(id, 64))));
  handle("mail:default", (_e, id: unknown) => guard(() => mail.setDefault(str(id, 64))));
  handle("mail:history", () => guard(() => mail.history()));
  handle("mail:clear-history", () => guard(() => mail.clearHistory()));
  handle("mail:send", (e, raw: unknown) => {
    const r = (raw ?? {}) as Partial<MailSendRequest>;
    const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => str(x, 254)).filter(Boolean).slice(0, 100) : []);
    const req: MailSendRequest = {
      accountId: str(r.accountId, 64),
      to: list(r.to),
      cc: list(r.cc),
      bcc: list(r.bcc),
      subject: str(r.subject, 300),
      text: str(r.text, 200_000),
      format: r.format === "html" ? "html" : "text",
      fileIds: list(r.fileIds).map((x) => x.slice(0, 64)).slice(0, 20),
      requestId: str(r.requestId, 64),
    };
    const j = job();
    void mail
      .send(req, (p) => send(e.sender, "mail:progress", { jobId: j.id, ...p }), j.ac.signal)
      .then((outcome) => send(e.sender, "mail:result", { jobId: j.id, outcome }))
      .finally(j.done);
    return { jobId: j.id };
  });
  handle("mail:assist", async (_e, a: any) => {
    const action = (["compose", "professional", "shorter", "friendlier", "grammar", "translate"] as const).includes(a?.action) ? (a.action as MailAssistAction) : "compose";
    const draft: MailDraftText = { subject: str(a?.draft?.subject, 300), body: str(a?.draft?.body, 20_000) };
    const files = (Array.isArray(a?.fileIds) ? a.fileIds : []).slice(0, 20).map((id: unknown) => registered(str(id, 64))).filter(Boolean).map((f: any) => ({ name: f.name, format: f.format, size: f.size }));
    const j = job();
    const key = str(a?.assistId, 64);
    if (key) jobs.set(key, j.ac);
    try {
      return { ok: true as const, draft: await mail.assist({ action, draft, files, note: str(a?.note, 2000), language: str(a?.language, 40) }, j.ac.signal) };
    } catch (err) {
      return { ok: false as const, error: j.ac.signal.aborted ? "Cancelled." : (err as Error).message };
    } finally {
      j.done();
      if (key) jobs.delete(key);
    }
  });
  on("mail:cancel", (_e, id: unknown) => jobs.get(str(id, 64))?.abort());
}
