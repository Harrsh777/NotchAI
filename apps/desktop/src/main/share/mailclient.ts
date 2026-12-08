import { stat } from "node:fs/promises";
import type { MailAccount, MailAssistAction, MailConnectEvent, MailDraftText, MailErrorCode, MailHistoryItem, MailInfo, MailOutcome, MailProvider, MailSendProgress, MailSendRequest } from "../../shared/share";
import { parseDraft } from "../../shared/share";
import { uploadFile, TransferError } from "./transfer";

/**
 * NotchMail client. Accounts are connected on the provider's own sign-in page (opened in the browser) and live on
 * the NotchAI server, encrypted; this PC never sees a password or a token. Sending happens on the server through
 * the Gmail API / Microsoft Graph; attachments go up to temporary storage first (the API can't take large bodies).
 */

export interface MailDeps {
  api(path: string, init?: RequestInit): Promise<Response>;
  file(id: string): { path: string; name: string; size: number; format?: string } | undefined;
  openExternal(url: string): Promise<void>;
  /** Runs one AI email task with the user's chosen model. */
  complete(task: "email-compose" | "email-edit", text: string, instruction: string, signal: AbortSignal): Promise<string>;
}

const OFFLINE = "Can't reach NotchAI right now. Check your internet connection.";
const AUTH_HOSTS = new Set(["accounts.google.com", "login.microsoftonline.com"]);
const POLL_MS = 1500;
const STAGE_TTL = 20 * 60_000;

class MailFailure extends Error {
  constructor(public code: MailErrorCode, message: string) {
    super(message);
  }
}

export const isTrustedAuthUrl = (raw: string) => {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && AUTH_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
};

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

export class MailClient {
  /** Attachments already uploaded for a draft, so a retry (or a second Send click after an error) doesn't upload again. */
  private staged = new Map<string, { id: string; at: number }>();

  constructor(private d: MailDeps) {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await this.d.api(path, { ...init, signal: init.signal ?? AbortSignal.timeout(30_000) });
    } catch (err) {
      if ((err as Error).name === "AuthRequiredError") throw new MailFailure("sign_in", "Sign in to NotchAI to send email.");
      throw new MailFailure("offline", OFFLINE);
    }
    const body = (await res.json().catch(() => ({}))) as { error?: string; code?: MailErrorCode } & Record<string, unknown>;
    if (!res.ok) throw new MailFailure(res.status === 401 && !body.code ? "sign_in" : (body.code ?? "failed"), body.error ?? `Something went wrong (HTTP ${res.status}).`);
    return body as T;
  }

  info(): Promise<MailInfo> {
    return this.call<MailInfo>("/v1/mail/accounts");
  }

  /** Opens the provider's sign-in page and waits for the result. Never resolves with a token: there is none here. */
  async connect(provider: MailProvider, onEvent: (e: MailConnectEvent) => void, signal: AbortSignal, loginHint?: string): Promise<void> {
    let start: { authUrl: string; state: string; expiresIn: number };
    try {
      start = await this.call("/v1/mail/connect", { method: "POST", body: JSON.stringify({ provider, loginHint }) });
    } catch (err) {
      return onEvent({ state: "", status: "error", error: (err as Error).message });
    }
    if (!isTrustedAuthUrl(start.authUrl)) return onEvent({ state: start.state, status: "error", error: "The sign-in address wasn't recognised, so it wasn't opened." });
    await this.d.openExternal(start.authUrl);
    onEvent({ state: start.state, status: "pending" });
    const deadline = Date.now() + start.expiresIn * 1000;
    while (!signal.aborted && Date.now() < deadline) {
      await sleep(POLL_MS, signal);
      if (signal.aborted) break;
      try {
        const s = await this.call<{ status: "pending" | "done" | "error" | "expired"; account?: MailAccount; error?: string }>(`/v1/mail/connect/${encodeURIComponent(start.state)}`);
        if (s.status === "done") return onEvent({ state: start.state, status: "done", account: s.account });
        if (s.status === "error") return onEvent({ state: start.state, status: "error", error: s.error ?? "Couldn't connect the account." });
        if (s.status === "expired") break;
      } catch (err) {
        if ((err as MailFailure).code === "sign_in") return onEvent({ state: start.state, status: "error", error: (err as Error).message });
        // A blip in the connection: keep waiting.
      }
    }
    onEvent(signal.aborted ? { state: start.state, status: "cancelled", error: "Cancelled." } : { state: start.state, status: "expired", error: "The sign-in took too long. Try again." });
  }

  async disconnect(id: string) {
    await this.call(`/v1/mail/accounts/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  async setDefault(id: string) {
    await this.call(`/v1/mail/accounts/${encodeURIComponent(id)}/default`, { method: "POST" });
  }

  async history(): Promise<MailHistoryItem[]> {
    return (await this.call<{ history: MailHistoryItem[] }>("/v1/mail/history")).history;
  }

  async clearHistory() {
    await this.call("/v1/mail/history", { method: "DELETE" });
  }

  private async stage(fileId: string, signal: AbortSignal): Promise<string> {
    const f = this.d.file(fileId);
    if (!f) throw new MailFailure("failed", "An attachment is no longer available. Remove it and add it again.");
    const key = `${fileId}:${f.size}`;
    const cached = this.staged.get(key);
    if (cached && Date.now() - cached.at < STAGE_TTL) return cached.id;
    const size = (await stat(f.path)).size;
    const r = await this.call<{ id: string; upload: { url: string; headers: Record<string, string> } }>("/v1/mail/attachments", { method: "POST", body: JSON.stringify({ name: f.name, size }), signal });
    let status: number;
    try {
      status = await uploadFile(r.upload, f.path, size, undefined, signal);
    } catch (err) {
      throw new MailFailure(err instanceof TransferError && !signal.aborted ? "offline" : "failed", signal.aborted ? "Cancelled." : (err as Error).message);
    }
    if (status < 200 || status >= 300) throw new MailFailure("failed", `“${f.name}” couldn't be uploaded (HTTP ${status}).`);
    this.staged.set(key, { id: r.id, at: Date.now() });
    return r.id;
  }

  async send(req: MailSendRequest, onProgress: (p: MailSendProgress) => void, signal: AbortSignal): Promise<MailOutcome> {
    try {
      const ids: string[] = [];
      for (let i = 0; i < req.fileIds.length; i++) {
        onProgress({ stage: "attachments", text: `Uploading attachment ${i + 1} of ${req.fileIds.length}…`, percent: Math.round((i / req.fileIds.length) * 100) });
        ids.push(await this.stage(req.fileIds[i], signal));
      }
      onProgress({ stage: "sending", text: "Sending…" });
      const r = await this.call<{ provider: MailProvider; from: string; providerMessageId: string; duplicate?: boolean; note: string }>("/v1/mail/send", {
        method: "POST",
        signal: AbortSignal.any([signal, AbortSignal.timeout(130_000)]),
        body: JSON.stringify({ requestId: req.requestId, accountId: req.accountId, to: req.to, cc: req.cc, bcc: req.bcc, subject: req.subject, text: req.text, format: req.format, attachments: ids }),
      });
      for (const id of req.fileIds) {
        const f = this.d.file(id);
        if (f) this.staged.delete(`${id}:${f.size}`);
      }
      return { ok: true, provider: r.provider, from: r.from, providerMessageId: r.providerMessageId, duplicate: !!r.duplicate, note: r.note };
    } catch (err) {
      if (signal.aborted) return { ok: false, code: "failed", error: "Cancelled." };
      if (err instanceof MailFailure) {
        // A staged copy that the server no longer has must be uploaded again next time.
        if (/expired before sending|didn't finish uploading/i.test(err.message)) this.staged.clear();
        return { ok: false, code: err.code, error: err.message };
      }
      return { ok: false, code: "failed", error: (err as Error).message };
    }
  }

  /** Drafts or rewrites email text with the user's chosen AI model. The result is only ever shown, never sent. */
  async assist(a: { action: MailAssistAction; draft: MailDraftText; files: { name: string; format?: string; size?: number }[]; note?: string; language?: string }, signal: AbortSignal): Promise<MailDraftText> {
    if (a.action === "compose") {
      const list = a.files.length ? a.files.map((f) => `- ${f.name}${f.format ? ` (${f.format})` : ""}`).join("\n") : "(no attachments)";
      const text = `Attachments:\n${list}\n\n${a.note?.trim() ? `What the user wants to say: ${a.note.trim()}` : "The user gave no extra note."}${a.draft.body.trim() ? `\n\nCurrent draft to build on:\n${a.draft.body.trim()}` : ""}`;
      const out = await this.d.complete("email-compose", text, "Write the email.", signal);
      return parseDraft(out, a.draft.subject);
    }
    if (!a.draft.body.trim()) throw new MailFailure("failed", "Write a message first, then ask NotchAI to improve it.");
    const how: Record<Exclude<MailAssistAction, "compose">, string> = {
      professional: "Rewrite it so it sounds professional and polished, keeping the same meaning and length.",
      shorter: "Make it shorter and more direct. Keep every important fact.",
      friendlier: "Make the tone warmer and friendlier without becoming informal or long.",
      grammar: "Fix grammar, spelling and punctuation only. Do not change wording or tone otherwise.",
      translate: `Translate it into ${a.language || "English"}. Translate the subject too.`,
    };
    const out = await this.d.complete("email-edit", `Subject: ${a.draft.subject}\n\n${a.draft.body}`, how[a.action], signal);
    return parseDraft(out, a.draft.subject);
  }
}
