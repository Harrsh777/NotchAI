import { createHash, createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { audit } from "./audit.js";
import { config } from "./config.js";
import { checkContent, cleanFilename, extOf, isBlocked, safeMime, type PreviewKind } from "./filetypes.js";
import { HttpError, json, parseBody, type Request, type Sink } from "./http.js";
import { dueAttrs, NOT_DUE, shareTable, type Item } from "./kv.js";
import { planFor, type PlanId } from "./billing.js";
import { checkLimits } from "./security.js";
import { objectStore } from "./storage.js";

/**
 * NotchShare: turn a file or a piece of text into a link.
 *
 *  - File contents: private object storage, uploaded straight from the desktop app with a one-use signed URL.
 *  - Metadata: the share table. `U#<sub> / FILE#id` and `U#<sub> / LINK#id` belong to the owner (the user id
 *    always comes from the verified access token). `T#<sha256(token)> / T` maps a public token to a link.
 *  - Public tokens are 128 random bits; only their SHA-256 is stored, so a leaked database can't produce links.
 *    The raw token exists once: in the response that creates (or rotates) the link.
 *  - Every public request re-checks the link (revoked? expired? limit?) before a short-lived storage URL is made.
 */

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: { N: number; r: number; p: number }) => Promise<Buffer>;

export const EXPIRY_PRESETS = { "1h": 3_600_000, "24h": 86_400_000, "7d": 7 * 86_400_000, "30d": 30 * 86_400_000 } as const;
export type ExpiryPreset = keyof typeof EXPIRY_PRESETS | "never";
const DAY = 86_400_000;
/** How long a deleted/expired-and-removed link keeps answering with a proper "gone" page before it is purged. */
const TOMBSTONE_MS = 30 * DAY;

export type LinkStatus = "pending" | "active" | "revoked" | "expired" | "deleted";
export type EffectiveStatus = "active" | "revoked" | "expired" | "deleted" | "limit" | "pending" | "held";

export interface FileRec extends Item {
  id: string;
  kind: "file" | "text";
  name: string;
  /** The content type we serve (derived from the name, never from the client). */
  mime: string;
  size: number;
  checksum?: string;
  storageKey: string;
  status: "pending" | "active" | "expired" | "deleting";
  createdAt: number;
  updatedAt: number;
}

export interface LinkRec extends Item {
  id: string;
  fileId: string;
  tokenHash?: string;
  allowDownload: boolean;
  passwordHash?: string;
  expiresAt?: number;
  maxDownloads?: number;
  downloadCount: number;
  viewCount: number;
  status: LinkStatus;
  title?: string;
  // Denormalised so history keeps working after the file itself has been removed.
  name: string;
  mime: string;
  size: number;
  kind: "file" | "text";
  fileGone?: boolean;
  createdAt: number;
  updatedAt: number;
  revokedAt?: number;
  lastAccessAt?: number;
  /** Taken down: reported by visitors or switched off by an operator. The owner cannot lift it. */
  held?: boolean;
  heldReason?: string;
}

const pk = (sub: string) => `U#${sub}`;
export const hashToken = (token: string) => createHash("sha256").update(token).digest("base64url");
const newId = () => randomBytes(12).toString("base64url");
/** Short links: 64 random bits (11 characters), like a YouTube id. Unknown tokens are rate-limited per visitor, so guessing is not feasible. */
export const newToken = () => randomBytes(8).toString("base64url");
/** 11 characters for new links; 22 for links issued before links were shortened (they keep working). */
const TOKEN_RE = /^(?:[A-Za-z0-9_-]{11}|[A-Za-z0-9_-]{22})$/;
export const validToken = (t: string) => TOKEN_RE.test(t);

// ---------- passwords ----------

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  const h = await scrypt(pw, salt, 32, { N: 16384, r: 8, p: 1 });
  return `s1$${salt.toString("base64url")}$${h.toString("base64url")}`;
}

export async function verifyLinkPassword(pw: string, stored: string) {
  const [v, salt, hash] = stored.split("$");
  if (v !== "s1" || !salt || !hash) return false;
  const h = await scrypt(pw.slice(0, 256), Buffer.from(salt, "base64url"), 32, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(hash, "base64url");
  return h.length === want.length && timingSafeEqual(h, want);
}

// ---------- settings ----------

export interface ShareSettings {
  allowDownload: boolean;
  expiresAt?: number;
  password?: string;
  maxDownloads?: number;
  title?: string;
}

export function expiryFrom(v: unknown, now = Date.now()): number | undefined {
  if (v === "never" || v === null || v === undefined) return undefined;
  if (typeof v === "string" && v in EXPIRY_PRESETS) return now + EXPIRY_PRESETS[v as keyof typeof EXPIRY_PRESETS];
  throw new HttpError(400, "Choose an expiry of 1 hour, 24 hours, 7 days, 30 days or never.");
}

export function parseSettings(raw: any, now = Date.now()): ShareSettings {
  const s = raw && typeof raw === "object" ? raw : {};
  const out: ShareSettings = { allowDownload: s.allowDownload !== false };
  out.expiresAt = expiryFrom(s.expires ?? "7d", now);
  if (s.password !== undefined && s.password !== null && s.password !== "") {
    if (typeof s.password !== "string" || s.password.length < 4 || s.password.length > 128) throw new HttpError(400, "The password must be 4 to 128 characters.");
    out.password = s.password;
  }
  if (s.maxDownloads !== undefined && s.maxDownloads !== null && s.maxDownloads !== "") {
    const n = Number(s.maxDownloads);
    if (!Number.isInteger(n) || n < 1 || n > 100_000) throw new HttpError(400, "The download limit must be a whole number from 1 to 100000.");
    out.maxDownloads = n;
  }
  if (typeof s.title === "string" && s.title.trim()) out.title = s.title.trim().replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 80);
  return out;
}

// ---------- views ----------

export function effectiveStatus(link: LinkRec, now = Date.now()): EffectiveStatus {
  if (link.status === "deleted" || link.fileGone) return "deleted";
  if (link.held) return "held";
  if (link.status === "revoked") return "revoked";
  if (link.status === "pending") return "pending";
  if (link.status === "expired" || (link.expiresAt !== undefined && link.expiresAt <= now)) return "expired";
  if (link.maxDownloads !== undefined && link.downloadCount >= link.maxDownloads) return "limit";
  return "active";
}

export function previewKind(name: string): PreviewKind | null {
  return safeMime(name).preview;
}

/** What the owner's app sees. Never contains storage keys or the token. */
export function summary(link: LinkRec, now = Date.now()) {
  return {
    id: link.id,
    name: link.name,
    title: link.title ?? null,
    kind: link.kind,
    mime: link.mime,
    size: link.size,
    preview: previewKind(link.name),
    status: effectiveStatus(link, now),
    allowDownload: link.allowDownload,
    hasPassword: !!link.passwordHash,
    expiresAt: link.expiresAt ?? null,
    maxDownloads: link.maxDownloads ?? null,
    downloadCount: link.downloadCount,
    viewCount: link.viewCount,
    createdAt: link.createdAt,
    lastAccessAt: link.lastAccessAt ?? null,
  };
}
export type ShareSummary = ReturnType<typeof summary>;

export function shareUrl(base: string, token: string) {
  return `${base}/s/${token}`;
}

export function publicBase(req: { headers: Record<string, string | undefined> }) {
  if (config.share.publicUrl) return config.share.publicUrl;
  const host = req.headers["x-forwarded-host"] ?? req.headers.host ?? `${config.host}:${config.port}`;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(host);
  return `${local ? "http" : "https"}://${host}`;
}

// ---------- repository helpers ----------

const files = {
  get: (sub: string, id: string) => shareTable().get(pk(sub), `FILE#${id}`) as Promise<FileRec | null>,
  list: (sub: string) => shareTable().query(pk(sub), "FILE#") as Promise<FileRec[]>,
};
const links = {
  get: (sub: string, id: string) => shareTable().get(pk(sub), `LINK#${id}`) as Promise<LinkRec | null>,
  list: (sub: string) => shareTable().query(pk(sub), "LINK#") as Promise<LinkRec[]>,
};

async function ownedLink(sub: string, id: string): Promise<LinkRec> {
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{8,40}$/.test(id)) throw new HttpError(404, "Share not found.");
  const l = await links.get(sub, id);
  if (!l) throw new HttpError(404, "Share not found.");
  return l;
}

/** Marks the file as expired (kept for a grace period so it can be extended) when no link needs it any more. */
export async function releaseFileIfUnused(sub: string, fileId: string, now = Date.now()) {
  const f = await files.get(sub, fileId);
  if (!f || f.status !== "active") return;
  const all = await links.list(sub);
  const inUse = all.some((l) => l.fileId === fileId && (l.status === "active" || l.status === "pending") && !(l.expiresAt !== undefined && l.expiresAt <= now));
  if (inUse) return;
  await shareTable().update(pk(sub), `FILE#${fileId}`, { set: { status: "expired", updatedAt: now, ...dueAttrs(now + config.share.expiredGraceHours * 3_600_000, `F${fileId}`) } }, [{ attr: "status", op: "eq", value: "active" }]);
}

// ---------- owner API ----------

export interface CreateInput {
  kind: "file" | "text";
  name: string;
  size?: number;
  checksum?: string;
  text?: string;
  settings: ShareSettings;
}

/** What a plan may store: Free is smaller than Pro, Enterprise has the most room. */
export function planShareLimits(plan: PlanId) {
  const s = config.share;
  if (plan === "free") return { maxFileBytes: Math.min(s.freeMaxFileBytes, s.maxFileBytes), quotaBytes: Math.min(s.freeQuotaBytes, s.userQuotaBytes), maxActive: Math.min(s.freeMaxActiveShares, s.maxActiveShares), name: "Free" };
  if (plan === "pro") return { maxFileBytes: s.maxFileBytes, quotaBytes: s.userQuotaBytes, maxActive: s.maxActiveShares, name: "Pro" };
  return { maxFileBytes: s.maxFileBytes, quotaBytes: s.userQuotaBytes * 4, maxActive: s.maxActiveShares * 4, name: "Enterprise" };
}

function validateCreate(body: any, plan: PlanId): CreateInput {
  const kind = body.kind === "text" ? "text" : "file";
  const settings = parseSettings(body.settings);
  if (kind === "text") {
    if (typeof body.text !== "string" || !body.text.trim()) throw new HttpError(400, "There's no text to share.");
    if (Buffer.byteLength(body.text) > config.share.maxTextBytes) throw new HttpError(413, "That text is too long to share (1 MB maximum).");
    const name = cleanFilename(body.name || "Shared text", "Shared text").replace(/(\.txt)?$/i, ".txt");
    return { kind, name, text: body.text, settings };
  }
  const name = cleanFilename(body.name);
  if (isBlocked(name)) throw new HttpError(400, `.${extOf(name)} files (programs and scripts) can't be shared.`);
  const size = Number(body.size);
  if (!Number.isInteger(size) || size <= 0) throw new HttpError(400, "The file is empty or its size is missing.");
  const cap = planShareLimits(plan);
  if (size > cap.maxFileBytes) throw new HttpError(413, `The ${cap.name} plan can share files up to ${Math.round(cap.maxFileBytes / 1048576)} MB.${plan === "free" ? " Upgrade to Pro for bigger files." : ""}`);
  const checksum = typeof body.checksum === "string" && /^[a-f0-9]{64}$/i.test(body.checksum) ? body.checksum.toLowerCase() : undefined;
  return { kind, name, size, checksum, settings };
}

async function enforceQuota(sub: string, add: number, plan: PlanId) {
  const cap = planShareLimits(plan);
  const [fs, ls] = await Promise.all([files.list(sub), links.list(sub)]);
  const used = fs.filter((f) => f.status !== "deleting").reduce((n, f) => n + f.size, 0);
  if (used + add > cap.quotaBytes) throw new HttpError(413, `That would go over your ${cap.name} plan's ${Math.round((cap.quotaBytes / 1073741824) * 10) / 10} GB of storage. Delete some files${plan === "free" ? " or upgrade to Pro" : ""}.`);
  if (ls.filter((l) => l.status === "active" || l.status === "pending").length >= cap.maxActive) throw new HttpError(429, `Your ${cap.name} plan allows ${cap.maxActive} active shares. Delete some${plan === "free" ? " or upgrade to Pro" : ""}.`);
}

async function writeShare(sub: string, input: CreateInput, now: number) {
  const fileId = newId();
  const linkId = newId();
  const { mime } = safeMime(input.name);
  const size = input.kind === "text" ? Buffer.byteLength(input.text!) : input.size!;
  const passwordHash = input.settings.password ? await hashPassword(input.settings.password) : undefined;
  const file: FileRec = {
    pk: pk(sub),
    sk: `FILE#${fileId}`,
    id: fileId,
    kind: input.kind,
    name: input.name,
    mime,
    size,
    checksum: input.checksum,
    storageKey: `share/${randomBytes(24).toString("base64url")}`,
    status: "pending",
    createdAt: now,
    updatedAt: now,
    ...dueAttrs(now + config.share.pendingHours * 3_600_000, `F${fileId}`),
  };
  const link: LinkRec = {
    pk: pk(sub),
    sk: `LINK#${linkId}`,
    id: linkId,
    fileId,
    allowDownload: input.settings.allowDownload,
    passwordHash,
    expiresAt: input.settings.expiresAt,
    maxDownloads: input.settings.maxDownloads,
    downloadCount: 0,
    viewCount: 0,
    status: "pending",
    title: input.settings.title,
    name: input.name,
    mime,
    size,
    kind: input.kind,
    createdAt: now,
    updatedAt: now,
  };
  await shareTable().put(file);
  await shareTable().put(link);
  return { file, link };
}

/** Switches a pending share on and issues its token. */
async function activate(sub: string, file: FileRec, link: LinkRec, now: number) {
  const token = newToken();
  const tokenHash = hashToken(token);
  await shareTable().put({ pk: `T#${tokenHash}`, sk: "T", sub, linkId: link.id });
  const linkChange = { set: { status: "active", tokenHash, updatedAt: now, ...(link.expiresAt !== undefined ? dueAttrs(link.expiresAt, `L${link.id}`) : {}) } };
  const ok = await shareTable().update(pk(sub), link.sk, linkChange, [{ attr: "status", op: "eq", value: "pending" }]);
  if (!ok) {
    await shareTable().delete(`T#${tokenHash}`, "T");
    throw new HttpError(409, "This upload was already completed.");
  }
  await shareTable().update(pk(sub), file.sk, { set: { status: "active", updatedAt: now }, remove: NOT_DUE });
  return { token, link: ok as LinkRec };
}

export async function createShare(sub: string, body: any, base: string, now = Date.now()) {
  if (await isShareBanned(sub)) throw new HttpError(403, "Link sharing is turned off for this account. Contact support if you think this is a mistake.");
  const plan = await planFor(sub);
  const input = validateCreate(body, plan);
  await enforceQuota(sub, input.kind === "text" ? Buffer.byteLength(input.text!) : input.size!, plan);
  const { file, link } = await writeShare(sub, input, now);
  const store = objectStore();
  if (input.kind === "text") {
    await store.put(file.storageKey, Buffer.from(input.text!, "utf8"), file.mime);
    const { token, link: active } = await activate(sub, file, link, now);
    return { share: summary(active, now), url: shareUrl(base, token) };
  }
  const upload = await store.presignPut(file.storageKey, { mime: file.mime, size: file.size, seconds: 3600 });
  return { share: summary(link, now), upload, expiresIn: 3600 };
}

export async function completeShare(sub: string, linkId: string, base: string, now = Date.now()) {
  const link = await ownedLink(sub, linkId);
  if (link.status !== "pending") throw new HttpError(409, "This upload was already completed.");
  const file = await files.get(sub, link.fileId);
  if (!file || file.status !== "pending") throw new HttpError(409, "This upload is no longer valid. Start again.");
  const store = objectStore();
  const abandon = async (message: string, status = 400) => {
    await store.delete(file.storageKey).catch(() => {});
    await shareTable().delete(file.pk, file.sk);
    await shareTable().delete(link.pk, link.sk);
    throw new HttpError(status, message);
  };
  const head = await store.head(file.storageKey);
  if (!head) throw new HttpError(409, "The upload didn't arrive. Try again.");
  if (head.size !== file.size) return abandon("The uploaded file doesn't match what was announced. Try again.");
  const problem = checkContent(file.name, await store.readHead(file.storageKey, 16));
  if (problem) return abandon(problem);
  const { token, link: active } = await activate(sub, file, link, now);
  return { share: summary(active, now), url: shareUrl(base, token) };
}

export async function listShares(sub: string, now = Date.now()) {
  const all = await links.list(sub);
  return all
    .filter((l) => l.status !== "pending")
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((l) => summary(l, now));
}

export async function updateShare(sub: string, id: string, body: any, now = Date.now()) {
  const link = await ownedLink(sub, id);
  if (link.status === "deleted" || link.fileGone) throw new HttpError(410, "This file was already removed.");
  if (link.status === "pending") throw new HttpError(409, "The upload isn't finished.");
  const set: Record<string, unknown> = { updatedAt: now };
  const remove: string[] = [];
  if (typeof body.allowDownload === "boolean") set.allowDownload = body.allowDownload;
  if (typeof body.title === "string") {
    const t = body.title.trim().replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 80);
    if (t) set.title = t;
    else remove.push("title");
  }
  if (body.password === null || body.password === "") remove.push("passwordHash");
  else if (body.password !== undefined) {
    if (typeof body.password !== "string" || body.password.length < 4 || body.password.length > 128) throw new HttpError(400, "The password must be 4 to 128 characters.");
    set.passwordHash = await hashPassword(body.password);
  }
  if (body.maxDownloads === null) remove.push("maxDownloads");
  else if (body.maxDownloads !== undefined) {
    const n = Number(body.maxDownloads);
    if (!Number.isInteger(n) || n < 1 || n > 100_000) throw new HttpError(400, "The download limit must be a whole number from 1 to 100000.");
    set.maxDownloads = n;
  }
  let newExpiry: number | undefined | "keep" = "keep";
  if (body.expires !== undefined) newExpiry = expiryFrom(body.expires, now);
  else if (typeof body.extendBy === "string" && body.extendBy in EXPIRY_PRESETS) {
    // Extending counts from the later of now and the current expiry.
    newExpiry = Math.max(now, link.expiresAt ?? now) + EXPIRY_PRESETS[body.extendBy as keyof typeof EXPIRY_PRESETS];
  }
  const revive = newExpiry !== "keep" && (newExpiry === undefined || newExpiry > now) && (link.status === "expired" || (link.expiresAt !== undefined && link.expiresAt <= now));
  if (newExpiry !== "keep") {
    if (newExpiry === undefined) remove.push("expiresAt", ...NOT_DUE);
    else Object.assign(set, { expiresAt: newExpiry }, dueAttrs(newExpiry, `L${link.id}`));
    if (newExpiry !== undefined && newExpiry <= now && body.extendBy !== undefined) throw new HttpError(400, "Choose an expiry in the future.");
  }
  if (revive) {
    if (link.status === "revoked") throw new HttpError(409, "Revoked links can't be extended. Create a new link.");
    const f = await files.get(sub, link.fileId);
    if (!f || f.status === "deleting") throw new HttpError(410, "This file was already removed.");
    set.status = "active";
    await shareTable().update(pk(sub), f.sk, { set: { status: "active", updatedAt: now }, remove: NOT_DUE });
  }
  if (link.status === "revoked" && newExpiry !== "keep") throw new HttpError(409, "Revoked links can't be changed. Create a new link.");
  const next = await shareTable().update(pk(sub), link.sk, { set, remove });
  if (!next) throw new HttpError(404, "Share not found.");
  return summary(next as LinkRec, now);
}

export async function revokeShare(sub: string, id: string, now = Date.now()) {
  const link = await ownedLink(sub, id);
  if (link.status === "deleted") throw new HttpError(410, "This file was already removed.");
  const next = await shareTable().update(pk(sub), link.sk, { set: { status: "revoked", revokedAt: now, updatedAt: now }, remove: NOT_DUE });
  await releaseFileIfUnused(sub, link.fileId, now);
  return summary(next as LinkRec, now);
}

/** Issues a fresh token. The old URL stops working at once. Used when the app no longer has the link. */
export async function rotateShare(sub: string, id: string, base: string, now = Date.now()) {
  const link = await ownedLink(sub, id);
  if (effectiveStatus(link, now) !== "active") throw new HttpError(409, "Only an active link can be re-issued. Extend it first, or create a new one.");
  const token = newToken();
  const tokenHash = hashToken(token);
  await shareTable().put({ pk: `T#${tokenHash}`, sk: "T", sub, linkId: link.id });
  const next = await shareTable().update(pk(sub), link.sk, { set: { tokenHash, updatedAt: now } }, [{ attr: "status", op: "eq", value: "active" }]);
  if (!next) {
    await shareTable().delete(`T#${tokenHash}`, "T");
    throw new HttpError(409, "This link changed. Reload and try again.");
  }
  if (link.tokenHash) await shareTable().delete(`T#${link.tokenHash}`, "T");
  return { share: summary(next as LinkRec, now), url: shareUrl(base, token) };
}

/** Deletes the shared file: links stop working immediately and the stored object is removed. */
export async function deleteShare(sub: string, id: string, now = Date.now()) {
  const link = await ownedLink(sub, id);
  const file = await files.get(sub, link.fileId);
  const siblings = (await links.list(sub)).filter((l) => l.fileId === link.fileId);
  for (const l of siblings) {
    await shareTable().update(pk(sub), l.sk, { set: { status: "deleted", fileGone: true, updatedAt: now, ...dueAttrs(now + TOMBSTONE_MS, `L${l.id}`) } });
  }
  if (!file) return;
  // Mark first so a failure below is retried by the cleanup worker.
  await shareTable().update(pk(sub), file.sk, { set: { status: "deleting", updatedAt: now, ...dueAttrs(now, `F${file.id}`) } });
  try {
    await objectStore().delete(file.storageKey);
    await shareTable().delete(file.pk, file.sk);
  } catch (err) {
    console.error(JSON.stringify({ route: "share-delete", error: (err as Error).name }));
  }
}

/** A short-lived URL for the owner's own preview (image / PDF / media) or the text itself. */
export async function ownerPreview(sub: string, id: string) {
  const link = await ownedLink(sub, id);
  const file = await files.get(sub, link.fileId);
  if (!file || file.status === "deleting" || file.status === "pending") throw new HttpError(410, "This file is no longer stored.");
  const kind = previewKind(file.name);
  if (file.kind === "text" || kind === "text") {
    const buf = await objectStore().get(file.storageKey, config.share.maxTextBytes);
    return { kind: "text" as const, text: buf.toString("utf8") };
  }
  if (!kind) return { kind: null, url: null };
  const url = await objectStore().presignGet(file.storageKey, { filename: file.name, inline: true, mime: file.mime, seconds: 300 });
  return { kind, url };
}

/** The owner saving their own file back to a PC: a short-lived attachment URL. Works for links that have since expired or hit a limit. */
export async function ownerDownload(sub: string, id: string) {
  const link = await ownedLink(sub, id);
  const file = await files.get(sub, link.fileId);
  if (!file || file.status === "deleting" || file.status === "pending") throw new HttpError(410, "This file is no longer stored.");
  const url = await objectStore().presignGet(file.storageKey, { filename: file.name, inline: false, mime: file.mime, seconds: 300 });
  return { url, name: file.name, size: file.size };
}

export async function deleteAllForUser(sub: string) {
  const all = await shareTable().query(pk(sub));
  for (const item of all) {
    if (item.sk.startsWith("FILE#")) await objectStore().delete((item as FileRec).storageKey).catch(() => {});
    if (item.sk.startsWith("LINK#") && (item as LinkRec).tokenHash) await shareTable().delete(`T#${(item as LinkRec).tokenHash}`, "T");
    await shareTable().delete(item.pk, item.sk);
  }
}

// ---------- abuse controls: takedown switch, reports, download budget ----------

/** Operator switch: an account with this item cannot create links, and every link it already has answers as unavailable. */
export const BAN_SK = "SHAREBAN";
export async function isShareBanned(sub: string) {
  return !!(await shareTable().get(pk(sub), BAN_SK).catch(() => null));
}

/** Visitors needed to take a link down automatically (distinct connections). Serious reasons count double. */
export const REPORT_HOLD_AT = 3;
export const REPORT_REASONS = ["malware", "illegal", "private", "spam", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/**
 * Records a visitor report. One vote per connection per link. Enough votes switch the link off (held) until an
 * operator restores it; nothing is deleted, so a false alarm can be undone.
 */
export async function reportLink(sub: string, link: LinkRec, reason: ReportReason, voter: string, now = Date.now()) {
  const sk = `REPORT#${link.id}`;
  const cur = (await shareTable().get(pk(sub), sk)) as (Item & { voters?: string[]; reasons?: Record<string, number> }) | null;
  const voters = cur?.voters ?? [];
  if (voters.includes(voter)) return { held: !!link.held, counted: false };
  const reasons = { ...(cur?.reasons ?? {}) };
  reasons[reason] = (reasons[reason] ?? 0) + 1;
  const next = [...voters, voter].slice(-50);
  await shareTable().put({ pk: pk(sub), sk, linkId: link.id, name: link.name, voters: next, reasons, count: next.length, firstAt: cur?.firstAt ?? now, lastAt: now });
  const weight = next.length + (reasons.malware ?? 0) + (reasons.illegal ?? 0);
  if (weight >= REPORT_HOLD_AT && !link.held) {
    await shareTable().update(pk(sub), link.sk, { set: { held: true, heldReason: "reports", updatedAt: now } });
    return { held: true, counted: true };
  }
  return { held: !!link.held, counted: true };
}

/**
 * A per-user, per-day budget of bytes served through links, so one popular file can't run up the bandwidth bill.
 * One item per user that rolls over each UTC day. Returns false when today's allowance is used up.
 */
export async function consumeEgress(sub: string, bytes: number, multiplier = 1, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  const cap = config.share.dailyEgressBytes * Math.max(1, multiplier);
  const cur = await shareTable().get(pk(sub), "EGRESS");
  if (!cur || cur.day !== day) {
    await shareTable().put({ pk: pk(sub), sk: "EGRESS", day, bytes });
    return true;
  }
  if (Number(cur.bytes) >= cap) return false;
  await shareTable().update(pk(sub), "EGRESS", { add: { bytes } });
  return true;
}

// ---------- public access (used by sharepub.ts) ----------

export type Resolved = { ok: true; link: LinkRec; file: FileRec | null; sub: string; status: EffectiveStatus } | { ok: false };

export async function resolveToken(token: string, now = Date.now()): Promise<Resolved> {
  // (account-wide takedown is checked below, once the link is known)
  if (!validToken(token)) return { ok: false };
  const idx = await shareTable().get(`T#${hashToken(token)}`, "T");
  if (!idx) return { ok: false };
  const link = await links.get(idx.sub, idx.linkId);
  // The index entry must still be the link's current token (rotation retires the old one).
  if (!link || link.tokenHash !== hashToken(token)) return { ok: false };
  let status = effectiveStatus(link, now);
  if (status === "active" && (await isShareBanned(idx.sub))) status = "held";
  const file = status === "active" || status === "limit" || status === "expired" ? await files.get(idx.sub, link.fileId) : null;
  return { ok: true, link, file, sub: idx.sub, status };
}

export async function recordView(sub: string, link: LinkRec, now = Date.now()) {
  await shareTable().update(pk(sub), link.sk, { add: { viewCount: 1 }, set: { lastAccessAt: now } }).catch(() => {});
}

/**
 * Atomically counts a download. Fails (returns false) if the link was revoked, or reached its limit, between
 * the page check and now, so a limit of N never lets N+1 downloads through even under concurrency.
 */
export async function consumeDownload(sub: string, link: LinkRec, now = Date.now()) {
  const conds: { attr: string; op: "eq" | "lt"; value: unknown }[] = [{ attr: "status", op: "eq", value: "active" }];
  if (link.maxDownloads !== undefined) conds.push({ attr: "downloadCount", op: "lt", value: link.maxDownloads });
  const next = await shareTable().update(pk(sub), link.sk, { add: { downloadCount: 1 }, set: { lastAccessAt: now } }, conds);
  return !!next;
}

export const passwordCookieName = (link: LinkRec) => `ns_${link.id.slice(0, 8)}`;

export function signUnlock(link: LinkRec, expiresMs: number) {
  const mac = createHmac("sha256", link.passwordHash ?? "").update(`${link.id}.${expiresMs}`).digest("base64url");
  return `${expiresMs}.${mac}`;
}
export function checkUnlock(link: LinkRec, value: string | undefined, now = Date.now()) {
  if (!link.passwordHash) return true;
  if (!value) return false;
  const [exp, mac] = value.split(".");
  const expiresMs = Number(exp);
  if (!Number.isFinite(expiresMs) || expiresMs < now || !mac) return false;
  const want = Buffer.from(signUnlock(link, expiresMs).split(".")[1]);
  const got = Buffer.from(mac);
  return want.length === got.length && timingSafeEqual(want, got);
}

// ---------- HTTP (owner endpoints) ----------

export async function route(req: Request, sink: Sink, sub: string): Promise<boolean> {
  const { method, path } = req;
  if (!path.startsWith("/v1/share")) return false;
  const limited = await checkLimits("shareapi", sub);
  if (limited) {
    json(sink, 429, { error: limited });
    return true;
  }
  const base = publicBase(req);
  const m = /^\/v1\/share(?:\/([A-Za-z0-9_-]+))?(?:\/(complete|revoke|rotate|preview|download))?$/.exec(path);
  if (!m) return false;
  const [, id, action] = m;
  const ctx = { ip: req.ip, ua: req.userAgent, sub };

  if (!id && method === "GET") {
    json(sink, 200, { shares: await listShares(sub), limits: { maxFileBytes: config.share.maxFileBytes, maxTextBytes: config.share.maxTextBytes } });
    return true;
  }
  if (!id && method === "POST") {
    const slow = await checkLimits("sharecreate", sub);
    if (slow) return json(sink, 429, { error: slow }), true;
    const r = await createShare(sub, parseBody(req.body), base);
    await audit({ event: "share_created", ...ctx, detail: { kind: r.share.kind, size: r.share.size, pw: r.share.hasPassword, dl: r.share.allowDownload } });
    json(sink, 200, r);
    return true;
  }
  if (!id && method === "DELETE") {
    // "Delete everything": every file, link and counter this account has in sharing. Irreversible.
    await deleteAllForUser(sub);
    await audit({ event: "share_deleted", ...ctx, detail: { all: true } });
    json(sink, 200, { ok: true });
    return true;
  }
  if (id && action === "complete" && method === "POST") {
    const r = await completeShare(sub, id, base);
    await audit({ event: "share_created", ...ctx, detail: { kind: r.share.kind, size: r.share.size, pw: r.share.hasPassword, dl: r.share.allowDownload } });
    json(sink, 200, r);
    return true;
  }
  if (id && action === "revoke" && method === "POST") {
    json(sink, 200, { share: await revokeShare(sub, id) });
    await audit({ event: "share_revoked", ...ctx });
    return true;
  }
  if (id && action === "rotate" && method === "POST") {
    json(sink, 200, await rotateShare(sub, id, base));
    await audit({ event: "share_updated", ...ctx, detail: { rotated: true } });
    return true;
  }
  if (id && action === "preview" && method === "GET") {
    json(sink, 200, await ownerPreview(sub, id));
    return true;
  }
  if (id && action === "download" && method === "GET") {
    json(sink, 200, await ownerDownload(sub, id));
    return true;
  }
  if (id && !action && method === "PATCH") {
    json(sink, 200, { share: await updateShare(sub, id, parseBody(req.body)) });
    await audit({ event: "share_updated", ...ctx });
    return true;
  }
  if (id && !action && method === "DELETE") {
    await deleteShare(sub, id);
    await audit({ event: "share_deleted", ...ctx });
    json(sink, 200, { ok: true });
    return true;
  }
  return false;
}
