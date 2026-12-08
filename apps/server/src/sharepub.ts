import { randomBytes } from "node:crypto";
import { audit } from "./audit.js";
import { config } from "./config.js";
import { safeMime, extOf } from "./filetypes.js";
import { type Request, type Sink } from "./http.js";
import { checkLimits, hashId } from "./security.js";
import { checkUnlock, consumeDownload, passwordCookieName, previewKind, recordView, resolveToken, signUnlock, verifyLinkPassword, type EffectiveStatus } from "./share.js";
import { errorPage, gatePage, pageCsp, viewPage, type ErrorKind } from "./sharepage.js";
import { objectStore } from "./storage.js";

/**
 * The public side of NotchShare: /s/<token> and its sub-routes. No sign-in; the token is the capability.
 * Every request re-reads the link, so revoking, expiring or a reached download limit takes effect on the very
 * next request. Storage URLs are only minted here, after those checks, and live for seconds to minutes.
 */

const PAGE_HEADERS = (nonce: string) => ({
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "content-security-policy": pageCsp(nonce),
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow",
  "strict-transport-security": "max-age=63072000; includeSubDomains",
});

function html(sink: Sink, status: number, body: string, nonce: string, extra: Record<string, string> = {}) {
  sink.start(status, { ...PAGE_HEADERS(nonce), ...extra });
  sink.write(body);
  sink.end();
}

function redirect(sink: Sink, status: number, location: string, extra: Record<string, string> = {}) {
  sink.start(status, { location, "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff", ...extra });
  sink.end();
}

const ERROR_STATUS: Record<ErrorKind, number> = { expired: 410, revoked: 410, gone: 410, limit: 410, notfound: 404, busy: 429 };

function failure(sink: Sink, kind: ErrorKind) {
  const nonce = randomBytes(12).toString("base64");
  html(sink, ERROR_STATUS[kind], errorPage(kind, nonce), nonce);
}

const kindFor = (s: EffectiveStatus): ErrorKind => (s === "expired" ? "expired" : s === "revoked" ? "revoked" : s === "limit" ? "limit" : "gone");

function cookies(header: string | undefined) {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function secureCookie(req: Request) {
  return !/^(localhost|127\.0\.0\.1)/.test(req.headers.host ?? "") && !config.devAuth;
}

export async function handlePublic(req: Request, sink: Sink): Promise<boolean> {
  const m = /^\/s\/([^/]+)(?:\/(unlock|preview|download))?\/?$/.exec(req.path);
  if (!m) return false;
  const [, token, action] = m;
  const visitor = hashId(req.ip);
  const now = Date.now();

  if (await checkLimits("sharepub", visitor)) return failure(sink, "busy"), true;
  const r = await resolveToken(token, now);
  if (!r.ok) {
    // Guessing tokens is the one attack that matters here: misses are throttled much harder than hits.
    if (await checkLimits("sharemiss", visitor)) failure(sink, "busy");
    else failure(sink, "notfound");
    return true;
  }
  const { link, file, sub, status } = r;
  const log = (event: "share_viewed" | "share_downloaded" | "share_password_failed", ok = true) =>
    audit({ event, ip: visitor, ua: req.userAgent, sub, ok, detail: { link: link.id.slice(0, 6) } });

  if (status !== "active") {
    failure(sink, kindFor(status));
    return true;
  }
  if (!file || file.status !== "active") {
    failure(sink, "gone");
    return true;
  }

  const unlocked = checkUnlock(link, cookies(req.headers.cookie)[passwordCookieName(link)], now);

  // ----- password submission -----
  if (action === "unlock") {
    if (req.method !== "POST") return redirect(sink, 303, `/s/${token}`), true;
    if (!link.passwordHash) return redirect(sink, 303, `/s/${token}`), true;
    const nonce = randomBytes(12).toString("base64");
    if (await checkLimits("sharepw", hashId(`${req.ip}|${link.id}`))) {
      html(sink, 429, gatePage(token, nonce, false, true), nonce);
      return true;
    }
    const given = new URLSearchParams(req.body.slice(0, 2048)).get("password") ?? "";
    if (!(await verifyLinkPassword(given, link.passwordHash))) {
      await log("share_password_failed", false);
      html(sink, 401, gatePage(token, nonce, true), nonce);
      return true;
    }
    const lifetime = Math.min(60 * 60_000, link.expiresAt !== undefined ? link.expiresAt - now : 60 * 60_000);
    const value = signUnlock(link, now + lifetime);
    const flags = `Path=/s/${token}; Max-Age=${Math.max(1, Math.floor(lifetime / 1000))}; HttpOnly; SameSite=Lax${secureCookie(req) ? "; Secure" : ""}`;
    redirect(sink, 303, `/s/${token}`, { "set-cookie": `${passwordCookieName(link)}=${value}; ${flags}` });
    return true;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    failure(sink, "notfound");
    return true;
  }

  if (!unlocked) {
    if (action) {
      failure(sink, "notfound"); // sub-resources never reveal anything before the password is entered
    } else {
      const nonce = randomBytes(12).toString("base64");
      html(sink, 200, gatePage(token, nonce), nonce);
    }
    return true;
  }

  const store = objectStore();
  const preview = previewKind(file.name);
  const { mime } = safeMime(file.name);

  // ----- inline preview / media (re-checked on every request) -----
  if (action === "preview") {
    if (!preview || preview === "text") return failure(sink, "notfound"), true;
    redirect(sink, 302, await store.presignGet(file.storageKey, { filename: file.name, inline: true, mime, seconds: config.share.previewUrlSeconds }));
    return true;
  }

  // ----- download (counted atomically) -----
  if (action === "download") {
    if (!link.allowDownload) return failure(sink, "notfound"), true;
    if (!(await consumeDownload(sub, link, now))) {
      const again = await resolveToken(token, now);
      failure(sink, again.ok ? kindFor(again.status === "active" ? "limit" : again.status) : "notfound");
      return true;
    }
    await log("share_downloaded");
    redirect(sink, 302, await store.presignGet(file.storageKey, { filename: file.name, inline: false, mime: file.kind === "text" ? "text/plain; charset=utf-8" : mime, seconds: config.share.downloadUrlSeconds }));
    return true;
  }

  // ----- the page -----
  let text: string | undefined;
  let truncated = false;
  if (file.kind === "text" || (preview === "text" && file.size <= 256 * 1024)) {
    const buf = await store.get(file.storageKey, config.share.maxTextBytes).catch(() => null);
    text = buf ? buf.toString("utf8") : "";
  } else if (preview === "text") {
    const head = await store.readHead(file.storageKey, 64 * 1024).catch(() => Buffer.alloc(0));
    text = head.toString("utf8");
    truncated = true;
  }
  await recordView(sub, link, now);
  await log("share_viewed");
  const nonce = randomBytes(12).toString("base64");
  html(
    sink,
    200,
    viewPage(
      {
        token,
        name: file.name,
        title: link.title,
        mime,
        size: file.size,
        createdAt: link.createdAt,
        expiresAt: link.expiresAt,
        allowDownload: link.allowDownload,
        preview: file.kind === "text" ? "text" : preview,
        isText: file.kind === "text" || extOf(file.name) === "txt",
        text,
        textTruncated: truncated,
        downloadsLeft: link.maxDownloads !== undefined ? Math.max(0, link.maxDownloads - link.downloadCount) : undefined,
        hasPassword: !!link.passwordHash,
      },
      nonce,
      now,
    ),
    nonce,
  );
  return true;
}
