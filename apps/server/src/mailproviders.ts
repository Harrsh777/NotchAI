import { config } from "./config.js";
import { buildMime, headerSafe, htmlToText, type MimeAttachment } from "./mime.js";

/**
 * Gmail and Microsoft Graph, speaking OAuth 2.0 (authorization code + PKCE, server-side client secret) and the
 * providers' real sending APIs. Nothing here simulates anything: if a provider isn't configured it says so.
 */

export type ProviderId = "google" | "microsoft";
export type MailErrorCode = "auth_expired" | "invalid_recipient" | "attachment_too_large" | "permission_denied" | "rate_limited" | "provider_unavailable" | "failed";

export class MailError extends Error {
  constructor(public code: MailErrorCode, message: string, public status = 502) {
    super(message);
  }
}

let fetcher: typeof fetch = (...a) => fetch(...a);
/** Tests replace the network with a fake. */
export function setMailFetch(f: typeof fetch) {
  fetcher = f;
}
const net = (url: string, init: RequestInit = {}) => fetcher(url, { ...init, signal: init.signal ?? AbortSignal.timeout(60_000) });

export interface OutgoingMail {
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  text: string;
  html?: string;
  attachments: MimeAttachment[];
}

export interface Tokens {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  scope?: string;
}

export interface Provider {
  id: ProviderId;
  label: string;
  /** Combined size of attachments the provider accepts, in bytes. */
  maxAttachmentBytes: number;
  configured(): boolean;
  authUrl(o: { redirectUri: string; state: string; challenge: string; loginHint?: string }): string;
  exchange(code: string, verifier: string, redirectUri: string): Promise<Tokens>;
  refresh(refreshToken: string): Promise<Tokens>;
  revoke(refreshToken: string): Promise<void>;
  send(accessToken: string, mail: OutgoingMail): Promise<{ id: string }>;
}

/** The email address (and provider-side subject) inside an OpenID Connect id_token. */
export function identityFromIdToken(idToken: string | undefined): { email: string } | null {
  try {
    const payload = JSON.parse(Buffer.from(idToken!.split(".")[1], "base64url").toString("utf8"));
    const email = String(payload.email ?? payload.preferred_username ?? "").toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? { email } : null;
  } catch {
    return null;
  }
}

async function tokenCall(url: string, form: Record<string, string>): Promise<Tokens> {
  let res: Response;
  try {
    res = await net(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) });
  } catch {
    throw new MailError("provider_unavailable", "Couldn't reach the email provider. Try again in a moment.", 502);
  }
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; id_token?: string; scope?: string; error?: string; error_description?: string };
  if (!res.ok || !j.access_token) {
    if (j.error === "invalid_grant" || j.error === "invalid_token" || res.status === 401) throw new MailError("auth_expired", "Your email connection expired. Reconnect the account.", 401);
    console.error(JSON.stringify({ route: "mail-token", status: res.status, error: j.error }));
    throw new MailError("failed", "The email provider refused the sign-in.", 502);
  }
  return { accessToken: j.access_token, refreshToken: j.refresh_token, idToken: j.id_token, scope: j.scope };
}

/** Maps a provider's failed HTTP response to a stable error code the app understands. */
async function sendFailure(res: Response, kind: "gmail" | "graph"): Promise<never> {
  const body = (await res.json().catch(() => ({}))) as any;
  const reason: string = String(body?.error?.errors?.[0]?.reason ?? body?.error?.code ?? "");
  const message: string = String(body?.error?.message ?? "");
  console.error(JSON.stringify({ route: "mail-send", provider: kind, status: res.status, reason }));
  if (res.status === 401) throw new MailError("auth_expired", "Your email connection expired. Reconnect the account.", 401);
  if (res.status === 413 || /size|too large|exceed/i.test(reason + message) && res.status === 400) throw new MailError("attachment_too_large", "The provider says this message is too large.", 413);
  if (res.status === 429 || /rateLimit|quota|throttl|TooManyRequests|ErrorQuotaExceeded/i.test(reason)) throw new MailError("rate_limited", "The email provider's sending limit was reached. Try again later.", 429);
  if (res.status === 403) throw new MailError("permission_denied", kind === "gmail" ? "Google didn't allow sending. Reconnect the account and allow “Send email on your behalf”." : "Microsoft didn't allow sending. Reconnect the account and allow “Send mail as you”.", 403);
  if (res.status === 400 && /recipient|invalid.*(to|cc|bcc)|address|ErrorInvalidRecipients/i.test(reason + message)) throw new MailError("invalid_recipient", "The email provider rejected a recipient address.", 400);
  if (res.status >= 500) throw new MailError("provider_unavailable", "The email provider is having problems. Try again shortly.", 503);
  throw new MailError("failed", "The email provider couldn't send this message.", 502);
}

// ---------- Google (Gmail API) ----------

const GOOGLE_SCOPES = "openid email https://www.googleapis.com/auth/gmail.send";

export const google: Provider = {
  id: "google",
  label: "Google",
  maxAttachmentBytes: 25 * 1024 * 1024,
  configured: () => !!(config.mail.google.clientId && config.mail.google.clientSecret),
  authUrl: ({ redirectUri, state, challenge, loginHint }) =>
    `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: config.mail.google.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: GOOGLE_SCOPES,
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
      access_type: "offline",
      prompt: "consent select_account",
      include_granted_scopes: "false",
      ...(loginHint ? { login_hint: loginHint } : {}),
    })}`,
  exchange: (code, verifier, redirectUri) =>
    tokenCall("https://oauth2.googleapis.com/token", { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri, client_id: config.mail.google.clientId, client_secret: config.mail.google.clientSecret }),
  refresh: (refreshToken) => tokenCall("https://oauth2.googleapis.com/token", { grant_type: "refresh_token", refresh_token: refreshToken, client_id: config.mail.google.clientId, client_secret: config.mail.google.clientSecret }),
  async revoke(refreshToken) {
    await net("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: refreshToken }), signal: AbortSignal.timeout(10_000) }).catch(() => {});
  },
  async send(accessToken, mail) {
    const raw = buildMime({ ...mail, html: mail.html });
    let res: Response;
    try {
      // The upload endpoint accepts messages up to 35 MB (the JSON endpoint only 5 MB).
      res = await net("https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media", {
        method: "POST",
        headers: { authorization: `Bearer ${accessToken}`, "content-type": "message/rfc822" },
        body: new Uint8Array(raw),
        signal: AbortSignal.timeout(110_000),
      });
    } catch {
      throw new MailError("provider_unavailable", "Couldn't reach Gmail. The email may not have been sent; check your Sent folder before retrying.", 504);
    }
    if (!res.ok) return sendFailure(res, "gmail");
    const j = (await res.json().catch(() => ({}))) as { id?: string };
    if (!j.id) throw new MailError("failed", "Gmail didn't confirm the message.", 502);
    return { id: j.id };
  },
};

// ---------- Microsoft (Graph API) ----------

const MS_SCOPES = "openid email offline_access https://graph.microsoft.com/Mail.Send";
const GRAPH = "https://graph.microsoft.com/v1.0";
const SMALL_ATTACHMENT = 3 * 1024 * 1024;
const CHUNK = 327_680 * 10; // upload-session chunks must be multiples of 320 KiB

const msBase = () => `https://login.microsoftonline.com/${config.mail.microsoft.tenant}/oauth2/v2.0`;

export const microsoft: Provider = {
  id: "microsoft",
  label: "Microsoft",
  maxAttachmentBytes: 20 * 1024 * 1024,
  configured: () => !!(config.mail.microsoft.clientId && config.mail.microsoft.clientSecret),
  authUrl: ({ redirectUri, state, challenge, loginHint }) =>
    `${msBase()}/authorize?${new URLSearchParams({
      client_id: config.mail.microsoft.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      response_mode: "query",
      scope: MS_SCOPES,
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
      prompt: "select_account",
      ...(loginHint ? { login_hint: loginHint } : {}),
    })}`,
  exchange: (code, verifier, redirectUri) =>
    tokenCall(`${msBase()}/token`, { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri, client_id: config.mail.microsoft.clientId, client_secret: config.mail.microsoft.clientSecret, scope: MS_SCOPES }),
  refresh: (refreshToken) => tokenCall(`${msBase()}/token`, { grant_type: "refresh_token", refresh_token: refreshToken, client_id: config.mail.microsoft.clientId, client_secret: config.mail.microsoft.clientSecret, scope: MS_SCOPES }),
  async revoke() {
    // Microsoft has no token-revocation endpoint for this flow; deleting our copy ends our access.
  },
  async send(accessToken, mail) {
    const auth = { authorization: `Bearer ${accessToken}` };
    const recipients = (list: string[]) => list.map((address) => ({ emailAddress: { address } }));
    const call = async (url: string, init: RequestInit): Promise<Response> => {
      try {
        return await net(url, { ...init, headers: { ...auth, ...(init.headers as Record<string, string>) } });
      } catch {
        throw new MailError("provider_unavailable", "Couldn't reach Outlook. The email may not have been sent; check your Sent folder before retrying.", 504);
      }
    };
    // Build a draft, attach files, then send it. (sendMail itself is limited to ~4 MB requests.)
    const created = await call(`${GRAPH}/me/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        subject: headerSafe(mail.subject),
        body: mail.html !== undefined ? { contentType: "HTML", content: mail.html } : { contentType: "Text", content: mail.text },
        toRecipients: recipients(mail.to),
        ccRecipients: recipients(mail.cc),
        bccRecipients: recipients(mail.bcc),
      }),
    });
    if (!created.ok) return sendFailure(created, "graph");
    const draft = (await created.json().catch(() => ({}))) as { id?: string };
    if (!draft.id) throw new MailError("failed", "Outlook didn't create the message.", 502);
    const id = encodeURIComponent(draft.id);
    const discard = () => call(`${GRAPH}/me/messages/${id}`, { method: "DELETE" }).catch(() => {});
    try {
      for (const a of mail.attachments) {
        if (a.data.length <= SMALL_ATTACHMENT) {
          const r = await call(`${GRAPH}/me/messages/${id}/attachments`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ "@odata.type": "#microsoft.graph.fileAttachment", name: headerSafe(a.name), contentType: a.mime, contentBytes: a.data.toString("base64") }),
          });
          if (!r.ok) return await sendFailure(r, "graph");
          continue;
        }
        const session = await call(`${GRAPH}/me/messages/${id}/attachments/createUploadSession`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ AttachmentItem: { attachmentType: "file", name: headerSafe(a.name), size: a.data.length, contentType: a.mime } }),
        });
        if (!session.ok) return await sendFailure(session, "graph");
        const { uploadUrl } = (await session.json().catch(() => ({}))) as { uploadUrl?: string };
        if (!uploadUrl) throw new MailError("failed", "Outlook didn't accept the attachment.", 502);
        for (let start = 0; start < a.data.length; start += CHUNK) {
          const end = Math.min(start + CHUNK, a.data.length);
          let r: Response;
          try {
            // The upload URL is pre-authorised: sending the bearer token to it would be wrong.
            r = await net(uploadUrl, { method: "PUT", headers: { "content-length": String(end - start), "content-range": `bytes ${start}-${end - 1}/${a.data.length}` }, body: new Uint8Array(a.data.subarray(start, end)) });
          } catch {
            throw new MailError("provider_unavailable", "The attachment upload to Outlook was interrupted.", 504);
          }
          if (!r.ok) return await sendFailure(r, "graph");
        }
      }
      const sent = await call(`${GRAPH}/me/messages/${id}/send`, { method: "POST" });
      if (sent.status !== 202 && !sent.ok) return await sendFailure(sent, "graph");
    } catch (err) {
      await discard();
      throw err;
    }
    // A sent draft is moved to Sent Items; Graph returns no other identifier for it.
    return { id: draft.id };
  },
};

export const PROVIDERS: Record<ProviderId, Provider> = { google, microsoft };
export const isProvider = (v: unknown): v is ProviderId => v === "google" || v === "microsoft";

export { htmlToText };
