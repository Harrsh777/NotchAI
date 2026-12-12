import { randomBytes, randomUUID } from "node:crypto";
import { audit } from "./audit.js";
import { config } from "./config.js";
import { cryptoConfigured, open as openSealed, seal } from "./cryptobox.js";
import { HttpError, json, parseBody, type Request, type Sink } from "./http.js";
import { shareTable, type Item } from "./kv.js";
import { planFor, type PlanId } from "./billing.js";
import { checkLimits } from "./security.js";
import { objectStore } from "./storage.js";

/**
 * The Vault: zero-knowledge storage. Everything stored here was encrypted on the user's PC before it left it.
 *
 *  - What we hold: the user's wrapped vault key (the "header": useless without the PIN), encrypted blobs in private
 *    object storage, and a per-account random "pepper".
 *  - The pepper is mixed into the key derived from the PIN. It lives in the database only sealed by KMS, and is handed
 *    out only to the signed-in owner at a few requests a minute. A 7-digit PIN alone is guessable; with the pepper it is
 *    not: a copy of the database has no pepper, and a stolen session can't ask for it fast enough to try a million PINs.
 *  - Blobs are never overwritten in place: each upload gets its own storage key and the record points at it only once
 *    the upload is verified, so a half-finished upload can't corrupt the vault. The index (the list of items, itself an
 *    encrypted blob) is versioned, so two devices can't silently overwrite each other.
 */

const pk = (sub: string) => `VAULT#${sub}`;
const HEAD = "HEAD";
const PEPPER = "PEPPER";
const blobSk = (name: string) => `BLOB#${name}`;
const NAME = /^(index|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const MAX_HEADER = 8000;

export function quotaFor(plan: PlanId) {
  const v = config.vault;
  return plan === "free" ? v.freeQuotaBytes : plan === "pro" ? v.proQuotaBytes : v.enterpriseQuotaBytes;
}

interface BlobRec extends Item {
  name: string;
  /** Storage key of the verified content (none until the first upload completes). */
  key?: string;
  size?: number;
  ver: number;
  /** An upload that was announced but not completed yet. */
  pendingKey?: string;
  pendingSize?: number;
  pendingAt?: number;
  expectVer?: number;
}

const t = () => shareTable();

function ensureReady() {
  if (!cryptoConfigured()) throw new HttpError(503, "The vault isn't available right now.");
}

async function blobs(sub: string): Promise<BlobRec[]> {
  return (await t().query(pk(sub), "BLOB#")) as BlobRec[];
}

async function usage(sub: string) {
  const all = await blobs(sub);
  // Pending uploads count too, so parallel uploads can't jointly exceed the quota.
  const now = Date.now();
  let used = 0;
  for (const b of all) {
    used += b.size ?? 0;
    if (b.pendingSize && (b.pendingAt ?? 0) + config.vault.pendingMs > now) used += b.pendingSize;
  }
  return { used, count: all.filter((b) => b.name !== "index").length, all };
}

async function dropPending(b: BlobRec) {
  if (b.pendingKey) await objectStore().delete(b.pendingKey).catch(() => {});
  await t().update(b.pk, b.sk, { remove: ["pendingKey", "pendingSize", "pendingAt", "expectVer"] });
}

/** Removes uploads that were started but never finished. */
async function sweepStale(sub: string, all: BlobRec[], now = Date.now()) {
  for (const b of all) if (b.pendingKey && (b.pendingAt ?? 0) + config.vault.pendingMs < now) await dropPending(b);
}

// ---------- the pepper ----------

/** The account's pepper, made on first use. Returned as base64; never stored unsealed. */
export async function getPepper(sub: string): Promise<string> {
  ensureReady();
  const row = await t().get(pk(sub), PEPPER);
  if (row?.sealed) return await openSealed(row.sealed as string, `vault:${sub}`);
  const fresh = randomBytes(32).toString("base64");
  const ok = await t().put({ pk: pk(sub), sk: PEPPER, sealed: await seal(fresh, `vault:${sub}`), createdAt: Date.now() }, [{ attr: "pk", op: "notExists" }]);
  if (ok) return fresh;
  const again = await t().get(pk(sub), PEPPER); // another device won the race
  return await openSealed(again!.sealed as string, `vault:${sub}`);
}

// ---------- header ----------

function validHeader(h: unknown): h is Record<string, unknown> {
  if (!h || typeof h !== "object" || Array.isArray(h)) return false;
  const o = h as Record<string, unknown>;
  const kdf = o.kdf as Record<string, unknown> | undefined;
  return (
    o.v === 1 &&
    typeof o.id === "string" && o.id.length <= 64 &&
    typeof o.pin === "string" && typeof o.recovery === "string" &&
    !!kdf && kdf.alg === "scrypt" && typeof kdf.salt === "string" && Number.isInteger(kdf.n) && Number.isInteger(kdf.r) && Number.isInteger(kdf.p) &&
    (kdf.n as number) >= 2 ** 14 && (kdf.n as number) <= 2 ** 20 && Buffer.byteLength(JSON.stringify(h)) <= MAX_HEADER
  );
}

export async function getState(sub: string) {
  const [head, plan, u] = await Promise.all([t().get(pk(sub), HEAD), planFor(sub), usage(sub)]);
  await sweepStale(sub, u.all);
  return {
    exists: !!head,
    header: head ? JSON.parse(head.header as string) : null,
    version: (head?.version as number) ?? 0,
    usedBytes: u.used,
    quotaBytes: quotaFor(plan),
    plan,
  };
}

export async function putHeader(sub: string, body: { header?: unknown; version?: unknown }) {
  ensureReady();
  if (!validHeader(body.header)) throw new HttpError(400, "That vault header isn't valid.");
  const version = Number(body.version);
  if (!Number.isInteger(version) || version < 0) throw new HttpError(400, "Bad version.");
  const raw = JSON.stringify(body.header);
  const now = Date.now();
  if (version === 0) {
    if (!(await t().get(pk(sub), PEPPER))) throw new HttpError(409, "Ask for the vault key first.");
    const ok = await t().put({ pk: pk(sub), sk: HEAD, header: raw, version: 1, createdAt: now, updatedAt: now }, [{ attr: "pk", op: "notExists" }]);
    if (!ok) throw new HttpError(409, "You already have a vault.");
    return { version: 1 };
  }
  const next = await t().update(pk(sub), HEAD, { set: { header: raw, version: version + 1, updatedAt: now } }, [{ attr: "version", op: "eq", value: version }]);
  if (!next) throw new HttpError(409, "The vault changed on another device. Reload and try again.");
  return { version: version + 1 };
}

// ---------- blobs ----------

function nameOf(v: unknown) {
  if (typeof v !== "string" || !NAME.test(v)) throw new HttpError(400, "Bad item.");
  return v;
}

export async function startUpload(sub: string, body: { name?: unknown; size?: unknown; expectVer?: unknown }) {
  ensureReady();
  const name = nameOf(body.name);
  const size = Number(body.size);
  if (!Number.isInteger(size) || size < 1) throw new HttpError(400, "Bad size.");
  if (!(await t().get(pk(sub), HEAD))) throw new HttpError(409, "Create your vault first.");
  const plan = await planFor(sub);
  const quota = quotaFor(plan);
  const u = await usage(sub);
  const cur = u.all.find((b) => b.name === name);
  const others = u.used - (cur?.size ?? 0) - (cur?.pendingSize ?? 0);
  if (others + size > quota) throw new HttpError(413, `Your vault is full (${plan === "free" ? "Free plan: 100 MB. Upgrade to Pro for 1 GB" : "limit reached"}).`);
  if (!cur && name !== "index" && u.count >= config.vault.maxItems) throw new HttpError(413, "Too many items in the vault.");
  const expectVer = name === "index" ? Number(body.expectVer ?? 0) : 0;
  if (name === "index") {
    if (!Number.isInteger(expectVer) || expectVer < 0) throw new HttpError(400, "Bad version.");
    if ((cur?.ver ?? 0) !== expectVer) throw new HttpError(409, "The vault changed on another device.");
  }
  if (cur?.pendingKey) await objectStore().delete(cur.pendingKey).catch(() => {});
  const key = `vault/${sub}/${name}.${randomBytes(8).toString("hex")}`;
  const now = Date.now();
  const rec = { pk: pk(sub), sk: blobSk(name), name, ver: cur?.ver ?? 0, key: cur?.key, size: cur?.size, pendingKey: key, pendingSize: size, pendingAt: now, expectVer };
  await t().put(rec);
  const upload = await objectStore().presignPut(key, { mime: "application/octet-stream", size, seconds: config.vault.uploadSeconds });
  return { upload, expiresIn: config.vault.uploadSeconds };
}

export async function completeUpload(sub: string, nameRaw: string) {
  const name = nameOf(nameRaw);
  const rec = (await t().get(pk(sub), blobSk(name))) as BlobRec | null;
  if (!rec?.pendingKey || !rec.pendingSize) throw new HttpError(409, "No upload to complete.");
  const head = await objectStore().head(rec.pendingKey);
  if (!head || head.size !== rec.pendingSize) {
    await dropPending(rec);
    throw new HttpError(400, "The upload didn't arrive intact. Try again.");
  }
  const conds = name === "index" ? [{ attr: "ver", op: "eq" as const, value: rec.expectVer ?? 0 }] : [{ attr: "pendingKey", op: "eq" as const, value: rec.pendingKey }];
  const next = await t().update(
    pk(sub), blobSk(name),
    { set: { key: rec.pendingKey, size: rec.pendingSize, ver: rec.ver + 1, updatedAt: Date.now() }, remove: ["pendingKey", "pendingSize", "pendingAt", "expectVer"] },
    conds,
  );
  if (!next) {
    await objectStore().delete(rec.pendingKey).catch(() => {});
    throw new HttpError(409, "The vault changed on another device.");
  }
  if (rec.key) await objectStore().delete(rec.key).catch(() => {}); // the version it replaced
  return { ver: rec.ver + 1 };
}

export async function getBlob(sub: string, nameRaw: string) {
  const name = nameOf(nameRaw);
  const rec = (await t().get(pk(sub), blobSk(name))) as BlobRec | null;
  if (!rec?.key) throw new HttpError(404, "Not found.");
  const url = await objectStore().presignGet(rec.key, { filename: "item.bin", inline: false, mime: "application/octet-stream", seconds: config.vault.downloadSeconds });
  return { url, size: rec.size, ver: rec.ver };
}

export async function deleteBlob(sub: string, nameRaw: string) {
  const name = nameOf(nameRaw);
  if (name === "index") throw new HttpError(400, "The index can't be deleted.");
  const rec = (await t().get(pk(sub), blobSk(name))) as BlobRec | null;
  if (!rec) return;
  for (const k of [rec.key, rec.pendingKey]) if (k) await objectStore().delete(k).catch(() => {});
  await t().delete(rec.pk, rec.sk);
}

/** Everything the account has in the vault: used by "Delete vault" and by account deletion. */
export async function deleteVaultForUser(sub: string) {
  for (const item of await t().query(pk(sub))) {
    const b = item as BlobRec;
    for (const k of [b.key, b.pendingKey]) if (k) await objectStore().delete(k).catch(() => {});
    await t().delete(item.pk, item.sk);
  }
}

// ---------- HTTP ----------

export async function route(req: Request, sink: Sink, sub: string): Promise<boolean> {
  const { method, path } = req;
  if (!path.startsWith("/v1/vault")) return false;
  const limited = await checkLimits("vaultapi", sub);
  if (limited) return json(sink, 429, { error: limited }), true;
  const ctx = { ip: req.ip, ua: req.userAgent, sub };

  if (path === "/v1/vault" && method === "GET") return json(sink, 200, await getState(sub)), true;
  if (path === "/v1/vault" && method === "DELETE") {
    await deleteVaultForUser(sub);
    await audit({ event: "vault_deleted", ...ctx });
    return json(sink, 200, { ok: true }), true;
  }
  if (path === "/v1/vault/pepper" && method === "POST") {
    const slow = await checkLimits("vaultkey", sub);
    if (slow) {
      await audit({ event: "rate_limited", ...ctx, ok: false, detail: { what: "vault_key" } });
      return json(sink, 429, { error: "Too many unlock attempts. Wait a few minutes." }), true;
    }
    const pepper = await getPepper(sub);
    await audit({ event: "vault_key", ...ctx });
    return json(sink, 200, { pepper }), true;
  }
  if (path === "/v1/vault/header" && method === "PUT") {
    const r = await putHeader(sub, parseBody(req.body));
    if (r.version === 1) await audit({ event: "vault_created", ...ctx });
    return json(sink, 200, r), true;
  }
  if (path === "/v1/vault/blob" && method === "POST") return json(sink, 200, await startUpload(sub, parseBody(req.body))), true;
  const m = /^\/v1\/vault\/blob\/([^/]+?)(?:\/(complete))?$/.exec(path);
  if (m) {
    if (m[2] === "complete" && method === "POST") return json(sink, 200, await completeUpload(sub, m[1])), true;
    if (!m[2] && method === "GET") return json(sink, 200, await getBlob(sub, m[1])), true;
    if (!m[2] && method === "DELETE") return await deleteBlob(sub, m[1]), json(sink, 200, { ok: true }), true;
  }
  return false;
}

export const newItemId = () => randomUUID();
