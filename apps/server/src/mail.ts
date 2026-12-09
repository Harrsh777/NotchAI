import { createHash, randomBytes } from "node:crypto";
import { audit } from "./audit.js";
import { config } from "./config.js";
import { cryptoConfigured, open, seal } from "./cryptobox.js";
import { cleanFilename, extOf, isBlocked, looksExecutable } from "./filetypes.js";
import { HttpError, json, parseBody, type Request, type Sink } from "./http.js";
import { mailTable, type Item } from "./kv.js";
import { htmlToText, textToHtml, type MimeAttachment } from "./mime.js";
import { identityFromIdToken, isProvider, MailError, PROVIDERS, type MailErrorCode, type ProviderId } from "./mailproviders.js";
import { publicBase } from "./share.js";
import { planFor, planMultiplier } from "./billing.js";
import { checkLimits, hashId } from "./security.js";
import { oauthResultPage, pageCsp } from "./sharepage.js";
import { objectStore } from "./storage.js";

/**
 * NotchMail: send email from the user's own Gmail / Outlook account.
 *
 *  - Sign-in is the provider's own OAuth page (authorization code + PKCE). NotchAI never sees a password.
 *  - Only the "send" permission is requested (Gmail `gmail.send`, Microsoft `Mail.Send`) plus the account's address.
 *  - Refresh tokens are encrypted (KMS in AWS) and bound to their owner; access tokens are short-lived and never stored.
 *  - Attachments reach the server through one-use signed storage URLs (Lambda can't take large request bodies),
 *    are read once to build the message, and are deleted right after sending.
 *  - "Sent" means the provider accepted the message for delivery. Delivery itself can't be confirmed through these APIs.
 */

const pk = (sub: string) => `U#${sub}`;
const id = () => randomBytes(12).toString("base64url");
const sha = (s: string) => createHash("sha256").update(s).digest("base64url");
const nowSec = () => Math.floor(Date.now() / 1000);

export const LIMITS = {
  maxRecipients: 50,
  maxAttachments: 20,
  maxSubject: 300,
  maxBody: 200_000,
  perFileBytes: 25 * 1024 * 1024,
  historyDays: 180,
  stagingHours: 24,
};

interface AccountRec extends Item {
  id: string;
  provider: ProviderId;
  email: string;
  refreshToken: string;
  status: "ok" | "reauth";
  createdAt: number;
  updatedAt: number;
  lastUsedAt?: number;
}

export interface AccountView {
  id: string;
  provider: ProviderId;
  email: string;
  status: "ok" | "reauth";
  isDefault: boolean;
  connectedAt: number;
  lastUsedAt: number | null;
}

const view = (a: AccountRec, defaultId?: string): AccountView => ({ id: a.id, provider: a.provider, email: a.email, status: a.status, isDefault: a.id === defaultId, connectedAt: a.createdAt, lastUsedAt: a.lastUsedAt ?? null });

async function accounts(sub: string) {
  return (await mailTable().query(pk(sub), "ACCT#")) as AccountRec[];
}
async function defaultId(sub: string) {
  return (await mailTable().get(pk(sub), "PREFS"))?.defaultAccount as string | undefined;
}

export async function listAccounts(sub: string): Promise<AccountView[]> {
  const [list, def] = await Promise.all([accounts(sub), defaultId(sub)]);
  const fallback = def && list.some((a) => a.id === def) ? def : list.sort((a, b) => a.createdAt - b.createdAt)[0]?.id;
  return list.sort((a, b) => a.createdAt - b.createdAt).map((a) => view(a, fallback));
}

async function ownedAccount(sub: string, accountId: unknown): Promise<AccountRec> {
  if (typeof accountId !== "string" || !/^[A-Za-z0-9_-]{8,40}$/.test(accountId)) throw new HttpError(404, "That email account isn't connected.");
  const a = (await mailTable().get(pk(sub), `ACCT#${accountId}`)) as AccountRec | null;
  if (!a) throw new HttpError(404, "That email account isn't connected.");
  return a;
}

export function providerStatus() {
  return {
    google: PROVIDERS.google.configured() && cryptoConfigured(),
    microsoft: PROVIDERS.microsoft.configured() && cryptoConfigured(),
  };
}

// ---------- connecting an account (OAuth) ----------

const STATE_TTL_SEC = 600;

export async function startConnect(sub: string, providerId: unknown, base: string, loginHint?: unknown) {
  if (!isProvider(providerId)) throw new HttpError(400, "Choose Google or Microsoft.");
  const provider = PROVIDERS[providerId];
  if (!provider.configured() || !cryptoConfigured()) throw new HttpError(503, `${provider.label} sign-in isn't set up on this NotchAI server yet.`);
  if ((await accounts(sub)).length >= config.mail.maxAccounts) throw new HttpError(409, `You can connect up to ${config.mail.maxAccounts} email accounts. Disconnect one first.`);
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  await mailTable().put({
    pk: `OS#${sha(state)}`,
    sk: "S",
    sub,
    provider: providerId,
    verifier,
    redirectUri: `${base}/oauth/callback/${providerId}`,
    status: "pending",
    createdAt: Date.now(),
    expiresAt: nowSec() + STATE_TTL_SEC + 3600,
  });
  const hint = typeof loginHint === "string" && /^[^\s@]+@[^\s@]+$/.test(loginHint) ? loginHint : undefined;
  return { authUrl: provider.authUrl({ redirectUri: `${base}/oauth/callback/${providerId}`, state, challenge, loginHint: hint }), state, expiresIn: STATE_TTL_SEC };
}

export async function connectStatus(sub: string, state: string) {
  const s = await mailTable().get(`OS#${sha(state)}`, "S");
  if (!s || s.sub !== sub) throw new HttpError(404, "This sign-in attempt expired. Start again.");
  if (s.status === "pending" && Date.now() - s.createdAt > STATE_TTL_SEC * 1000) return { status: "expired" as const };
  if (s.status === "done") {
    const a = (await mailTable().get(pk(sub), `ACCT#${s.accountId}`)) as AccountRec | null;
    return { status: "done" as const, account: a ? view(a, await defaultId(sub)) : undefined };
  }
  if (s.status === "error") return { status: "error" as const, error: String(s.error ?? "Couldn't connect the account.") };
  return { status: "pending" as const };
}

const page = (sink: Sink, status: number, title: string, text: string, ok: boolean) => {
  const nonce = randomBytes(12).toString("base64");
  sink.start(status, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "content-security-policy": pageCsp(nonce),
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
  });
  sink.write(oauthResultPage(ok, title, text, nonce));
  sink.end();
};

/** GET /oauth/callback/:provider: the browser lands here after the provider's consent screen. Public. */
export async function oauthCallback(req: Request, sink: Sink, providerId: string) {
  if (!isProvider(providerId)) return page(sink, 404, "Not found", "That sign-in address isn't valid.", false);
  const limited = await checkLimits("mailconn", hashId(req.ip));
  if (limited) return page(sink, 429, "Slow down", limited, false);
  const state = req.query.state ?? "";
  const key = `OS#${sha(state)}`;
  const s = state ? await mailTable().get(key, "S") : null;
  if (!s || s.provider !== providerId || s.status !== "pending" || Date.now() - s.createdAt > STATE_TTL_SEC * 1000) {
    return page(sink, 400, "This sign-in expired", "Go back to NotchAI and choose Connect again.", false);
  }
  // One use only: claim the state before doing anything with the code.
  const claimed = await mailTable().update(key, "S", { set: { status: "claimed" } }, [{ attr: "status", op: "eq", value: "pending" }]);
  if (!claimed) return page(sink, 400, "This sign-in was already used", "Go back to NotchAI and choose Connect again.", false);
  const fail = async (error: string, shown = error) => {
    await mailTable().update(key, "S", { set: { status: "error", error } });
    page(sink, 400, "Couldn't connect your account", shown, false);
  };
  if (req.query.error) {
    return fail(req.query.error === "access_denied" ? "You cancelled the connection." : "The provider didn't allow the connection.", req.query.error === "access_denied" ? "You cancelled the connection. You can close this tab." : "The provider didn't allow the connection. You can close this tab and try again.");
  }
  const code = req.query.code;
  if (!code) return fail("No authorisation code was returned.");
  try {
    const provider = PROVIDERS[providerId];
    const tokens = await provider.exchange(code, s.verifier, s.redirectUri);
    const who = identityFromIdToken(tokens.idToken);
    if (!who) return fail("The provider didn't share the account's email address.");
    if (!tokens.refreshToken) return fail("The provider didn't grant ongoing access. Remove NotchAI from your account's connected apps and try again.");
    const sub: string = s.sub;
    const existing = (await accounts(sub)).find((a) => a.provider === providerId && a.email === who.email);
    const accountId = existing?.id ?? id();
    const now = Date.now();
    await mailTable().put({
      pk: pk(sub),
      sk: `ACCT#${accountId}`,
      id: accountId,
      provider: providerId,
      email: who.email,
      refreshToken: await seal(tokens.refreshToken, `${sub}#${accountId}`),
      status: "ok",
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    } satisfies AccountRec);
    if (!(await defaultId(sub))) await mailTable().put({ pk: pk(sub), sk: "PREFS", defaultAccount: accountId });
    await mailTable().update(key, "S", { set: { status: "done", accountId } });
    await audit({ event: "mail_connected", ip: hashId(req.ip), ua: req.userAgent, sub, detail: { provider: providerId } });
    page(sink, 200, "Account connected", `${who.email} is connected to NotchAI. You can close this tab and return to the app.`, true);
  } catch (err) {
    console.error(JSON.stringify({ route: "mail-callback", provider: providerId, error: (err as Error).name }));
    await fail("Couldn't finish connecting the account. Try again.");
  }
}

export async function setDefault(sub: string, accountId: string) {
  const a = await ownedAccount(sub, accountId);
  await mailTable().put({ pk: pk(sub), sk: "PREFS", defaultAccount: a.id });
}

export async function disconnect(sub: string, accountId: string) {
  const a = await ownedAccount(sub, accountId);
  try {
    await PROVIDERS[a.provider].revoke(await open(a.refreshToken, `${sub}#${a.id}`));
  } catch {
    // Disconnecting always succeeds locally; revoking at the provider is best effort.
  }
  await mailTable().delete(a.pk, a.sk);
  if ((await defaultId(sub)) === a.id) await mailTable().delete(pk(sub), "PREFS");
}

/** A fresh access token for sending. Marks the account for reconnection if the provider revoked access. */
async function accessTokenFor(sub: string, a: AccountRec): Promise<string> {
  const provider = PROVIDERS[a.provider];
  try {
    const refresh = await open(a.refreshToken, `${sub}#${a.id}`);
    const t = await provider.refresh(refresh);
    // Microsoft rotates refresh tokens: keep the newest.
    if (t.refreshToken && t.refreshToken !== refresh) {
      await mailTable().update(a.pk, a.sk, { set: { refreshToken: await seal(t.refreshToken, `${sub}#${a.id}`), updatedAt: Date.now() } });
    }
    return t.accessToken;
  } catch (err) {
    if (err instanceof MailError && err.code === "auth_expired") await mailTable().update(a.pk, a.sk, { set: { status: "reauth", updatedAt: Date.now() } });
    throw err;
  }
}

// ---------- attachments ----------

export async function stageAttachment(sub: string, body: any) {
  const name = cleanFilename(body.name, "attachment");
  const size = Number(body.size);
  if (!Number.isInteger(size) || size <= 0) throw new HttpError(400, "That file is empty.");
  if (size > LIMITS.perFileBytes) throw new HttpError(413, "That file is too large to attach (25 MB maximum). Send a NotchShare link instead.");
  if (isBlocked(name)) throw new HttpError(400, `.${extOf(name)} files (programs and scripts) can't be sent: email providers block them.`);
  const staged = (await mailTable().query(pk(sub), "ATT#")).length;
  if (staged >= 60) throw new HttpError(429, "Too many pending attachments. Send or wait a few minutes.");
  const attId = id();
  const key = `${config.mail.stagingPrefix}${randomBytes(24).toString("base64url")}`;
  const mime = typeof body.mime === "string" && /^[\w.+-]+\/[\w.+-]+$/.test(body.mime) ? body.mime : "application/octet-stream";
  await mailTable().put({ pk: pk(sub), sk: `ATT#${attId}`, id: attId, name, size, mime, key, createdAt: Date.now(), expiresAt: nowSec() + LIMITS.stagingHours * 3600 });
  const upload = await objectStore().presignPut(key, { mime: "application/octet-stream", size, seconds: 3600 });
  return { id: attId, upload: { ...upload, headers: { ...upload.headers, "content-type": "application/octet-stream" } } };
}

interface Staged extends Item {
  id: string;
  name: string;
  size: number;
  mime: string;
  key: string;
}

// ---------- sending ----------

const EMAIL_RE = /^[^\s@<>(),;:"[\]\\]+@[^\s@<>(),;:"[\]\\]+\.[^\s@<>(),;:"[\]\\.]{2,}$/;

export function parseRecipients(raw: unknown, label: string, required = false): string[] {
  const list = (Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[;,\s]+/) : []).map((x) => String(x).trim()).filter(Boolean);
  if (required && list.length === 0) throw new MailError("invalid_recipient", `Add at least one ${label} address.`, 400);
  for (const a of list) {
    if (a.length > 254 || !EMAIL_RE.test(a)) throw new MailError("invalid_recipient", `“${a.slice(0, 60)}” isn't a valid email address.`, 400);
  }
  return [...new Set(list.map((a) => a.toLowerCase()))];
}

export interface SendInput {
  accountId: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  text: string;
  html?: string;
  attachmentIds: string[];
  requestId: string;
}

export function validateSend(body: any): SendInput {
  const to = parseRecipients(body.to, "recipient", true);
  const cc = parseRecipients(body.cc, "CC");
  const bcc = parseRecipients(body.bcc, "BCC");
  if (to.length + cc.length + bcc.length > LIMITS.maxRecipients) throw new MailError("invalid_recipient", `At most ${LIMITS.maxRecipients} recipients per email.`, 400);
  const subject = typeof body.subject === "string" ? body.subject.replace(/[\r\n\u0000]+/g, " ").trim() : "";
  if (subject.length > LIMITS.maxSubject) throw new MailError("failed", `The subject is too long (${LIMITS.maxSubject} characters maximum).`, 400);
  const text = typeof body.text === "string" ? body.text : "";
  if (text.length > LIMITS.maxBody) throw new MailError("failed", "The message is too long.", 413);
  const attachmentIds: string[] = Array.isArray(body.attachments) ? body.attachments.map(String) : [];
  if (attachmentIds.length > LIMITS.maxAttachments) throw new MailError("failed", `At most ${LIMITS.maxAttachments} attachments per email.`, 400);
  if (!subject && !text.trim() && !attachmentIds.length) throw new MailError("failed", "The email is empty. Add a subject, a message or an attachment.", 400);
  const requestId = typeof body.requestId === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(body.requestId) ? body.requestId : "";
  if (!requestId) throw new MailError("failed", "Missing request id.", 400);
  let html: string | undefined;
  if (typeof body.html === "string" && body.html.trim()) {
    if (body.html.length > 500_000) throw new MailError("failed", "The message is too long.", 413);
    html = body.html;
  } else if (body.format === "html") html = textToHtml(text);
  return { accountId: String(body.accountId ?? ""), to, cc, bcc, subject, text: text || (html ? htmlToText(html) : ""), html, attachmentIds, requestId };
}

export interface SendResult {
  historyId: string;
  status: "submitted";
  provider: ProviderId;
  from: string;
  providerMessageId: string;
  duplicate?: boolean;
  note: string;
}

const DELIVERY_NOTE = (label: string) => `Accepted by ${label} for delivery. Delivery to the recipient can't be confirmed from here.`;

export async function sendMail(sub: string, body: any, ctx: { ip: string; ua?: string }): Promise<SendResult> {
  const input = validateSend(body);
  const account = await ownedAccount(sub, input.accountId);
  if (account.status === "reauth") throw new MailError("auth_expired", "Your email connection expired. Reconnect the account.", 401);
  const provider = PROVIDERS[account.provider];
  if (!provider.configured()) throw new MailError("failed", `${provider.label} sending isn't set up on this server.`, 503);

  // Duplicate protection: one request id → at most one send, even if the app retries or the user double-clicks.
  const idemKey = `SEND#${input.requestId}`;
  const fresh = await mailTable().put({ pk: pk(sub), sk: idemKey, status: "sending", createdAt: Date.now(), expiresAt: nowSec() + 86_400 }, [{ attr: "pk", op: "notExists" }]);
  if (!fresh) {
    const prev = await mailTable().get(pk(sub), idemKey);
    if (prev?.status === "sent") return { ...(prev.result as SendResult), duplicate: true };
    const stale = prev?.status === "sending" && Date.now() - Number(prev.createdAt) > 3 * 60_000;
    if (prev?.status === "sending" && !stale) throw new MailError("failed", "This email is already being sent.", 409);
    // A failed (or abandoned) attempt may be retried with the same id.
    const reclaimed = await mailTable().update(pk(sub), idemKey, { set: { status: "sending", createdAt: Date.now() } }, [{ attr: "status", op: "eq", value: prev?.status }]);
    if (!reclaimed) throw new MailError("failed", "This email is already being sent.", 409);
  }

  const failHistory = async (code: MailErrorCode, message: string) => {
    await mailTable().update(pk(sub), idemKey, { set: { status: "failed", code } });
    await record(sub, input, account, [], "failed", undefined, code);
    await audit({ event: "mail_failed", ...ctx, sub, ok: false, detail: { provider: account.provider, code } });
    void message;
  };

  const store = objectStore();
  const used: Staged[] = [];
  try {
    // Gather and validate attachments.
    const staged: Staged[] = [];
    for (const attId of input.attachmentIds) {
      const s = (await mailTable().get(pk(sub), `ATT#${attId}`)) as Staged | null;
      if (!s) throw new MailError("failed", "An attachment expired before sending. Add it again.", 400);
      staged.push(s);
    }
    const total = staged.reduce((n, s) => n + s.size, 0);
    if (total > provider.maxAttachmentBytes) throw new MailError("attachment_too_large", `Attachments total ${(total / 1048576).toFixed(1)} MB, more than ${provider.label} allows (${Math.round(provider.maxAttachmentBytes / 1048576)} MB).`, 413);
    const attachments: MimeAttachment[] = [];
    for (const s of staged) {
      const head = await store.head(s.key);
      if (!head || head.size !== s.size) throw new MailError("failed", `“${s.name}” didn't finish uploading. Add it again.`, 400);
      const data = await store.get(s.key, s.size + 1);
      if (looksExecutable(data.subarray(0, 16))) throw new MailError("failed", `“${s.name}” is an executable program, which email providers block.`, 400);
      attachments.push({ name: s.name, mime: s.mime, data });
      used.push(s);
    }

    const access = await accessTokenFor(sub, account);
    const out = await provider.send(access, { from: account.email, to: input.to, cc: input.cc, bcc: input.bcc, subject: input.subject, text: input.text, html: input.html, attachments });

    const historyId = await record(sub, input, account, used, "submitted", out.id);
    const result: SendResult = { historyId, status: "submitted", provider: account.provider, from: account.email, providerMessageId: out.id, note: DELIVERY_NOTE(provider.label) };
    await mailTable().update(pk(sub), idemKey, { set: { status: "sent", result } });
    await mailTable().update(account.pk, account.sk, { set: { lastUsedAt: Date.now() } }).catch(() => {});
    await audit({ event: "mail_sent", ...ctx, sub, detail: { provider: account.provider, to: input.to.length + input.cc.length + input.bcc.length, files: used.length } });
    // The staged copies are no longer needed.
    for (const s of used) {
      await store.delete(s.key).catch(() => {});
      await mailTable().delete(pk(sub), `ATT#${s.id}`).catch(() => {});
    }
    return result;
  } catch (err) {
    const e = err instanceof MailError ? err : new MailError("failed", "Something went wrong while sending.", 500);
    await failHistory(e.code, e.message);
    throw e;
  }
}

// ---------- history ----------

async function record(sub: string, input: SendInput, a: AccountRec, files: Staged[], status: "submitted" | "failed", providerMessageId?: string, error?: string) {
  const historyId = id();
  const at = Date.now();
  await mailTable().put({
    pk: pk(sub),
    sk: `H#${String(at).padStart(15, "0")}#${historyId}`,
    id: historyId,
    at,
    to: input.to.slice(0, 10),
    recipientCount: input.to.length + input.cc.length + input.bcc.length,
    from: a.email,
    provider: a.provider,
    subject: input.subject.slice(0, 200),
    attachments: files.map((f) => ({ name: f.name, size: f.size })),
    status,
    providerMessageId,
    error,
    expiresAt: nowSec() + LIMITS.historyDays * 86_400,
  });
  return historyId;
}

export async function history(sub: string, limit = 100) {
  const rows = await mailTable().query(pk(sub), "H#");
  return rows
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
    .map((r) => ({ id: r.id, at: r.at, to: r.to, recipientCount: r.recipientCount, from: r.from, provider: r.provider, subject: r.subject, attachments: r.attachments, status: r.status, providerMessageId: r.providerMessageId ?? null, error: r.error ?? null }));
}

export async function clearHistory(sub: string) {
  for (const r of await mailTable().query(pk(sub), "H#")) await mailTable().delete(r.pk, r.sk);
}

export async function deleteAllForUser(sub: string) {
  for (const r of await mailTable().query(pk(sub))) {
    if (r.sk.startsWith("ACCT#")) await PROVIDERS[(r as AccountRec).provider]?.revoke(await open((r as AccountRec).refreshToken, `${sub}#${r.id}`).catch(() => "")).catch(() => {});
    if (r.sk.startsWith("ATT#")) await objectStore().delete((r as Staged).key).catch(() => {});
    await mailTable().delete(r.pk, r.sk);
  }
}

// ---------- HTTP ----------

const sendStatus = (e: MailError) => e.status;

export async function route(req: Request, sink: Sink, sub: string): Promise<boolean> {
  const { method, path } = req;
  if (!path.startsWith("/v1/mail")) return false;
  const ctx = { ip: req.ip, ua: req.userAgent };
  const limited = await checkLimits("mailapi", sub);
  if (limited) return json(sink, 429, { error: limited }), true;

  if (method === "GET" && path === "/v1/mail/accounts") {
    json(sink, 200, {
      accounts: await listAccounts(sub),
      providers: providerStatus(),
      limits: { google: PROVIDERS.google.maxAttachmentBytes, microsoft: PROVIDERS.microsoft.maxAttachmentBytes, perFile: LIMITS.perFileBytes, maxAttachments: LIMITS.maxAttachments, maxRecipients: LIMITS.maxRecipients, maxAccounts: config.mail.maxAccounts },
    });
    return true;
  }
  if (method === "POST" && path === "/v1/mail/connect") {
    if (await checkLimits("mailconn", sub)) return json(sink, 429, { error: "Too many connection attempts. Wait a few minutes." }), true;
    const b = parseBody(req.body);
    json(sink, 200, await startConnect(sub, b.provider, publicBase(req), b.loginHint));
    return true;
  }
  let m = /^\/v1\/mail\/connect\/([A-Za-z0-9_-]{20,80})$/.exec(path);
  if (method === "GET" && m) return json(sink, 200, await connectStatus(sub, m[1])), true;
  m = /^\/v1\/mail\/accounts\/([A-Za-z0-9_-]+)(\/default)?$/.exec(path);
  if (m && method === "POST" && m[2]) {
    await setDefault(sub, m[1]);
    return json(sink, 200, { ok: true }), true;
  }
  if (m && method === "DELETE" && !m[2]) {
    await disconnect(sub, m[1]);
    await audit({ event: "mail_disconnected", ...ctx, sub });
    return json(sink, 200, { ok: true }), true;
  }
  if (method === "POST" && path === "/v1/mail/attachments") return json(sink, 200, await stageAttachment(sub, parseBody(req.body))), true;
  if (method === "POST" && path === "/v1/mail/send") {
    if (await checkLimits("mailsend", sub, planMultiplier(await planFor(sub)))) return json(sink, 429, { code: "rate_limited", error: "You're sending too quickly. Wait a moment." }), true;
    try {
      json(sink, 200, await sendMail(sub, parseBody(req.body), ctx));
    } catch (err) {
      if (err instanceof MailError) json(sink, sendStatus(err), { code: err.code, error: err.message });
      else throw err;
    }
    return true;
  }
  if (method === "GET" && path === "/v1/mail/history") return json(sink, 200, { history: await history(sub) }), true;
  if (method === "DELETE" && path === "/v1/mail/history") {
    await clearHistory(sub);
    return json(sink, 200, { ok: true }), true;
  }
  return false;
}
