import { InitiateAuthCommand, ListUsersCommand, CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { BatchGetCommand, QueryCommand, type BatchGetCommandOutput } from "@aws-sdk/lib-dynamodb";
import { audit } from "./audit.js";
import { effectivePlan, getRecord, paidInvoices, proPrices, type BillingRecord, type PlanId } from "./billing.js";
import { config } from "./config.js";
import { doc } from "./db.js";
import { HttpError, json, parseBody, type Request, type Sink } from "./http.js";
import { authenticate, checkLimits, hashId } from "./security.js";

/**
 * Admin dashboard API (read-only).
 *
 *  - Who: only Cognito users whose id is in ADMIN_SUBS. Every route answers "not found" to anyone else, so the
 *    dashboard's existence isn't revealed; denied attempts are written to the audit trail.
 *  - Sign-in: POST /v1/admin/login checks the password with Cognito and only hands out a short-lived access token
 *    when the account is an admin. No refresh token is issued; the session ends when the token expires.
 *  - Data: the customer list comes from Cognito, plans from the billing records, and what each customer has paid
 *    from Razorpay's paid invoices. Nothing here can change an account.
 */

const cognito = new CognitoIdentityProviderClient({ region: config.cognito.region });
const MAX_USERS = 2000;
const CACHE_MS = 60_000;

export const isAdmin = (sub: string) => config.adminSubs.has(sub);

export interface AdminUser {
  id: string;
  email: string;
  emailVerified: boolean;
  enabled: boolean;
  status: string;
  /** Epoch ms. */
  joinedAt: number;
  plan: PlanId;
  subscription: { status: string; interval?: string; renewsAt?: number; cancelsAtPeriodEnd: boolean; id?: string } | null;
  /** Paid so far per currency, in minor units (paise / cents). null when Razorpay couldn't be asked. */
  paid: Record<string, number> | null;
  payments: number;
  lastPaidAt: number | null;
  lastActiveAt: number | null;
}

export interface AdminOverview {
  generatedAt: number;
  users: AdminUser[];
  truncated: boolean;
  totals: {
    users: number;
    verified: number;
    joined7d: number;
    joined30d: number;
    byPlan: Record<PlanId, number>;
    paying: number;
    revenue: Record<string, number>;
    /** Estimated monthly recurring revenue from active Pro subscriptions, per currency (minor units). */
    mrr: Record<string, number>;
  };
  signupsByDay: { day: string; count: number }[];
}

interface RawUser {
  id: string;
  email: string;
  emailVerified: boolean;
  enabled: boolean;
  status: string;
  joinedAt: number;
}

let userSource: () => Promise<RawUser[]> = listCognitoUsers;
/** Tests replace Cognito. */
export function setAdminUserSource(fn: () => Promise<RawUser[]>) {
  userSource = fn;
}

async function listCognitoUsers(): Promise<RawUser[]> {
  const out: RawUser[] = [];
  let token: string | undefined;
  do {
    const r = await cognito.send(new ListUsersCommand({ UserPoolId: config.cognito.userPoolId, Limit: 60, PaginationToken: token }));
    for (const u of r.Users ?? []) {
      const attr = (n: string) => u.Attributes?.find((a) => a.Name === n)?.Value ?? "";
      const id = attr("sub");
      if (!id) continue;
      out.push({ id, email: attr("email"), emailVerified: attr("email_verified") === "true", enabled: u.Enabled !== false, status: u.UserStatus ?? "UNKNOWN", joinedAt: u.UserCreateDate?.getTime() ?? 0 });
    }
    token = r.PaginationToken;
  } while (token && out.length < MAX_USERS + 1);
  return out;
}

async function billingRecords(subs: string[]): Promise<Map<string, BillingRecord>> {
  const map = new Map<string, BillingRecord>();
  if (!config.tables.data) {
    // Local development and tests: the in-memory store.
    for (const s of subs) {
      const rec = await getRecord(s);
      if (rec) map.set(s, rec);
    }
    return map;
  }
  for (let i = 0; i < subs.length; i += 100) {
    let keys: Record<string, unknown>[] | undefined = subs.slice(i, i + 100).map((s) => ({ pk: `U#${s}`, sk: "BILLING" }));
    for (let attempt = 0; keys?.length && attempt < 3; attempt++) {
      const r: BatchGetCommandOutput = await doc.send(new BatchGetCommand({ RequestItems: { [config.tables.data]: { Keys: keys } } }));
      for (const item of r.Responses?.[config.tables.data] ?? []) map.set(String(item.pk).slice(2), item.billing as BillingRecord);
      keys = r.UnprocessedKeys?.[config.tables.data]?.Keys;
    }
  }
  return map;
}

async function lastActive(sub: string): Promise<number | null> {
  if (!config.tables.audit) return null;
  try {
    const r = await doc.send(
      new QueryCommand({ TableName: config.tables.audit, KeyConditionExpression: "pk = :pk", ExpressionAttributeValues: { ":pk": `U#${sub}` }, ScanIndexForward: false, Limit: 1 }),
    );
    const sk = r.Items?.[0]?.sk;
    const t = sk ? Date.parse(String(sk).split("#")[0]) : NaN;
    return Number.isFinite(t) ? t : null;
  } catch {
    return null;
  }
}

/** Runs `fn` over `items` with a few at a time. */
async function pool<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      for (let i = next++; i < items.length; i = next++) out[i] = await fn(items[i]);
    }),
  );
  return out;
}

const paidCache = new Map<string, { at: number; v: Awaited<ReturnType<typeof paidInvoices>> | null }>();
async function invoicesOf(subscriptionId: string, fresh: boolean) {
  const hit = paidCache.get(subscriptionId);
  if (hit && !fresh && Date.now() - hit.at < 10 * 60_000) return hit.v;
  let v: Awaited<ReturnType<typeof paidInvoices>> | null = null;
  try {
    v = await paidInvoices(subscriptionId);
  } catch {
    v = hit?.v ?? null;
  }
  paidCache.set(subscriptionId, { at: Date.now(), v });
  return v;
}

let cached: { at: number; value: AdminOverview } | null = null;

export async function buildOverview(fresh = false): Promise<AdminOverview> {
  if (cached && !fresh && Date.now() - cached.at < CACHE_MS) return cached.value;
  const all = await userSource();
  const truncated = all.length > MAX_USERS;
  const raw = all.slice(0, MAX_USERS);
  const records = await billingRecords(raw.map((u) => u.id));
  const now = Date.now();

  const users = await pool(raw, 8, async (u): Promise<AdminUser> => {
    const rec = records.get(u.id) ?? null;
    const plan = effectivePlan(rec, now);
    let paid: Record<string, number> | null = {};
    let payments = 0;
    let lastPaidAt: number | null = null;
    if (rec?.payments?.length) {
      // One-off purchases are recorded by the server itself.
      for (const p of rec.payments) {
        paid[p.currency] = (paid[p.currency] ?? 0) + p.amount;
        payments++;
        if (!lastPaidAt || p.at > lastPaidAt) lastPaidAt = p.at;
      }
    } else if (rec?.subscriptionId) {
      const inv = await invoicesOf(rec.subscriptionId, fresh);
      if (inv) {
        for (const p of inv) {
          paid[p.currency] = (paid[p.currency] ?? 0) + p.amount;
          payments++;
          if (p.paidAt && (!lastPaidAt || p.paidAt > lastPaidAt)) lastPaidAt = p.paidAt;
        }
      } else paid = null;
    }
    return {
      ...u,
      plan,
      subscription: rec && rec.status !== "none" ? { status: rec.status, interval: rec.interval, renewsAt: rec.currentEnd, cancelsAtPeriodEnd: !!rec.cancelAtPeriodEnd, id: rec.subscriptionId } : null,
      paid,
      payments,
      lastPaidAt,
      lastActiveAt: await lastActive(u.id),
    };
  });
  users.sort((a, b) => b.joinedAt - a.joinedAt);

  const byPlan: Record<PlanId, number> = { free: 0, pro: 0, enterprise: 0 };
  const revenue: Record<string, number> = {};
  const mrr: Record<string, number> = {};
  let paying = 0;
  const prices = await proPrices().catch(() => []);
  for (const u of users) {
    byPlan[u.plan]++;
    for (const [cur, amt] of Object.entries(u.paid ?? {})) revenue[cur] = (revenue[cur] ?? 0) + amt;
    if (u.plan === "pro" && u.subscription?.status === "active") {
      paying++;
      const price = prices.find((p) => p.interval === (u.subscription?.interval === "yearly" ? "yearly" : "monthly"));
      if (price) mrr[price.currency] = (mrr[price.currency] ?? 0) + Math.round(price.interval === "yearly" ? price.amount / 12 : price.amount);
    }
  }

  const days = new Map<string, number>();
  for (let i = 29; i >= 0; i--) days.set(new Date(now - i * 86_400_000).toISOString().slice(0, 10), 0);
  for (const u of users) {
    const d = new Date(u.joinedAt).toISOString().slice(0, 10);
    if (days.has(d)) days.set(d, (days.get(d) ?? 0) + 1);
  }

  const value: AdminOverview = {
    generatedAt: now,
    users,
    truncated,
    totals: {
      users: users.length,
      verified: users.filter((u) => u.emailVerified).length,
      joined7d: users.filter((u) => u.joinedAt > now - 7 * 86_400_000).length,
      joined30d: users.filter((u) => u.joinedAt > now - 30 * 86_400_000).length,
      byPlan,
      paying,
      revenue,
      mrr,
    },
    signupsByDay: [...days].map(([day, count]) => ({ day, count })),
  };
  cached = { at: now, value };
  return value;
}

/** Test helper. */
export function resetAdminCache() {
  cached = null;
  paidCache.clear();
}

// ---------- HTTP ----------

const GENERIC_LOGIN_ERROR = "Incorrect email or password.";

export async function login(req: Request, sink: Sink) {
  const body = parseBody(req.body);
  const mail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const pw = typeof body.password === "string" ? body.password : "";
  if (!mail || mail.length > 254 || !pw || pw.length > 256) return json(sink, 401, { error: GENERIC_LOGIN_ERROR });
  if (!config.cognito.userPoolId || !config.cognito.clientId) return json(sink, 401, { error: GENERIC_LOGIN_ERROR });
  const limited = (await checkLimits("adminlogin", hashId(req.ip))) ?? (await checkLimits("adminlogin", hashId(mail)));
  if (limited) {
    await audit({ event: "rate_limited", ip: req.ip, ua: req.userAgent, ok: false, detail: { kind: "adminlogin" } });
    return json(sink, 429, { error: limited });
  }
  let token: string | undefined;
  let expiresIn = 3600;
  try {
    const out = await cognito.send(new InitiateAuthCommand({ AuthFlow: "USER_PASSWORD_AUTH", ClientId: config.cognito.clientId, AuthParameters: { USERNAME: mail, PASSWORD: pw } }));
    token = out.AuthenticationResult?.AccessToken;
    expiresIn = Math.min(out.AuthenticationResult?.ExpiresIn ?? 3600, 3600);
  } catch (err) {
    await audit({ event: "admin_login_failed", ip: req.ip, ua: req.userAgent, email: mail, ok: false, detail: { reason: (err as Error).name } });
    return json(sink, 401, { error: GENERIC_LOGIN_ERROR });
  }
  const who = token ? await authenticate(`Bearer ${token}`) : null;
  if (!who || !isAdmin(who.sub)) {
    // Right password, not an admin: same answer as a wrong password, and nothing is handed out.
    await audit({ event: "admin_login_failed", ip: req.ip, ua: req.userAgent, email: mail, ok: false, detail: { reason: "not_admin" } });
    return json(sink, 401, { error: GENERIC_LOGIN_ERROR });
  }
  await audit({ event: "admin_login", ip: req.ip, ua: req.userAgent, sub: who.sub });
  json(sink, 200, { accessToken: token, expiresIn, email: mail });
}

/** Routes for a signed-in caller. Returns false for paths that aren't admin routes. */
export async function route(req: Request, sink: Sink, sub: string): Promise<boolean> {
  if (!req.path.startsWith("/v1/admin/")) return false;
  if (!isAdmin(sub)) {
    await audit({ event: "admin_denied", ip: req.ip, ua: req.userAgent, sub, ok: false, detail: { path: req.path } });
    json(sink, 404, { error: "Not found" });
    return true;
  }
  const limited = await checkLimits("admin", sub);
  if (limited) return json(sink, 429, { error: limited }), true;
  if (req.method === "GET" && req.path === "/v1/admin/overview") {
    const fresh = req.query.refresh === "1";
    const overview = await buildOverview(fresh);
    await audit({ event: "admin_view", ip: req.ip, ua: req.userAgent, sub, detail: { users: overview.users.length } });
    json(sink, 200, overview);
    return true;
  }
  throw new HttpError(404, "Not found");
}
