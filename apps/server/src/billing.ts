import { createHmac, timingSafeEqual } from "node:crypto";
import { GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { audit } from "./audit.js";
import { config } from "./config.js";
import { doc } from "./db.js";
import { HttpError, json, parseBody, type Request, type Sink } from "./http.js";
import { checkLimits, hashId } from "./security.js";

/**
 * Billing with Razorpay Subscriptions (REST API, no SDK).
 *
 *  - Plans: Free, Pro (monthly / yearly Razorpay plans configured by id; prices are read live from Razorpay,
 *    never hard-coded) and Enterprise (contact sales; set on an account by an operator).
 *  - Checkout: the server creates a subscription tagged with the user's id (notes.user) and returns Razorpay's
 *    hosted payment page (short_url). Card / UPI details are only ever entered on Razorpay's page.
 *  - State: webhooks (HMAC-verified) keep the user's BILLING record current; status reads also refresh
 *    non-final subscriptions straight from Razorpay, so it works without webhooks (local development) too.
 *  - Enforcement: paid plans multiply the per-user chat / NotchDrop / voice limits (security.ts).
 */

export type PlanId = "free" | "pro" | "enterprise";
export type BillingInterval = "monthly" | "yearly";
export type SubscriptionStatus = "none" | "created" | "authenticated" | "active" | "pending" | "halted" | "cancelled" | "completed" | "expired";

export interface BillingRecord {
  plan: PlanId;
  status: SubscriptionStatus;
  subscriptionId?: string;
  interval?: BillingInterval;
  /** Epoch ms: end of the current paid period. */
  currentEnd?: number;
  cancelAtPeriodEnd?: boolean;
  updatedAt: number;
  /** Bought up front with Standard Checkout: Pro lasts until currentEnd and does not renew by itself. */
  prepaid?: boolean;
  /** Every successful one-off payment, newest last. */
  payments?: { id: string; orderId: string; amount: number; currency: string; at: number; interval: BillingInterval }[];
  /** Webhook idempotency. */
  lastEventId?: string;
  lastEventAt?: number;
}

const RZP = "https://api.razorpay.com/v1";
const b = config.billing;

let fetcher: typeof fetch = (...a) => fetch(...a);
/** Tests replace Razorpay with a fake. */
export function setBillingFetch(f: typeof fetch) {
  fetcher = f;
}

const subscriptionPlans = () => !!(b.proMonthlyPlanId || b.proYearlyPlanId);
/** No subscription plans configured: Pro is sold as prepaid periods through Razorpay Standard Checkout. */
export const orderMode = () => !!(b.keyId && b.keySecret) && !subscriptionPlans();
export const billingConfigured = () => !!(b.keyId && b.keySecret);
const planIdFor = (interval: BillingInterval) => (interval === "monthly" ? b.proMonthlyPlanId : b.proYearlyPlanId);

const ORDER_PRICES = (): PlanPrice[] => [
  { interval: "monthly", amount: b.priceMonthly, currency: b.currency },
  { interval: "yearly", amount: b.priceYearly, currency: b.currency },
];
const PERIOD_MS: Record<BillingInterval, number> = { monthly: 30 * 86_400_000, yearly: 365 * 86_400_000 };

async function rzp<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetcher(`${RZP}${path}`, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Basic ${Buffer.from(`${b.keyId}:${b.keySecret}`).toString("base64")}`,
        ...(init.body ? { "content-type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    console.error(JSON.stringify({ route: "billing", error: (err as Error).name, path }));
    throw new HttpError(502, "Can't reach the payment provider right now. Please try again.");
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: { description?: string; code?: string } };
  if (!res.ok) {
    console.error(JSON.stringify({ route: "billing", status: res.status, code: data.error?.code, path }));
    throw new HttpError(res.status === 400 ? 400 : 502, data.error?.description ? `Payment provider: ${data.error.description}` : "The payment provider returned an error.");
  }
  return data;
}

/** What a subscription has actually paid so far (Razorpay invoices that are paid), in minor units (paise / cents). */
export async function paidInvoices(subscriptionId: string): Promise<{ amount: number; currency: string; paidAt: number | null }[]> {
  if (!billingConfigured()) return [];
  const r = await rzp<{ items?: { status?: string; amount_paid?: number; currency?: string; paid_at?: number | null }[] }>(`/invoices?subscription_id=${encodeURIComponent(subscriptionId)}&count=100`);
  return (r.items ?? [])
    .filter((i) => i.status === "paid" && typeof i.amount_paid === "number" && i.currency)
    .map((i) => ({ amount: i.amount_paid as number, currency: String(i.currency), paidAt: i.paid_at ? i.paid_at * 1000 : null }));
}

// ---------- storage ----------

const memory = new Map<string, BillingRecord>();

export async function getRecord(sub: string): Promise<BillingRecord | null> {
  if (!config.tables.data) return memory.get(sub) ?? null;
  const out = await doc.send(new GetCommand({ TableName: config.tables.data, Key: { pk: `U#${sub}`, sk: "BILLING" } }));
  return (out.Item?.billing as BillingRecord | undefined) ?? null;
}

async function putRecord(sub: string, rec: BillingRecord) {
  planCache.delete(sub);
  if (!config.tables.data) {
    memory.set(sub, rec);
    return;
  }
  // No `seq` attribute: the item stays out of the sync index, so it never syncs to devices.
  await doc.send(new PutCommand({ TableName: config.tables.data, Item: { pk: `U#${sub}`, sk: "BILLING", billing: rec, updatedAt: rec.updatedAt } }));
}

/** Test helper: writes a billing record. */
export const seedBillingForTests = putRecord;

/** Test helper. */
export function resetBillingMemory() {
  memory.clear();
  planCache.clear();
  priceCache = null;
}

// ---------- plan resolution ----------

export function effectivePlan(rec: BillingRecord | null, now = Date.now()): PlanId {
  if (!rec || rec.plan === "free") return "free";
  if (rec.prepaid) return rec.status === "active" && (rec.currentEnd ?? 0) > now ? rec.plan : "free";
  const paidUntil = rec.currentEnd ?? 0;
  switch (rec.status) {
    case "active":
    case "authenticated":
      return rec.plan;
    case "pending": // a renewal payment failed and Razorpay is retrying: keep the plan for a short grace period
      return paidUntil + b.graceDays * 86_400_000 > now ? rec.plan : "free";
    case "cancelled": // cancelled at period end: paid until the period is over
      return rec.cancelAtPeriodEnd && paidUntil > now ? rec.plan : "free";
    default:
      return "free";
  }
}

const planCache = new Map<string, { plan: PlanId; exp: number }>();

/** The user's plan for rate limiting, cached for a minute. Failing lookups fall back to the last known plan. */
export async function planFor(sub: string): Promise<PlanId> {
  const hit = planCache.get(sub);
  if (hit && hit.exp > Date.now()) return hit.plan;
  try {
    const plan = effectivePlan(await getRecord(sub));
    planCache.set(sub, { plan, exp: Date.now() + 60_000 });
    if (planCache.size > 10_000) for (const [k, v] of planCache) if (v.exp < Date.now()) planCache.delete(k);
    return plan;
  } catch {
    return hit?.plan ?? "free";
  }
}

export function planMultiplier(plan: PlanId) {
  return plan === "enterprise" ? b.enterpriseMultiplier : plan === "pro" ? b.proMultiplier : 1;
}

// ---------- Razorpay → our status ----------

interface RzpSubscription {
  id: string;
  status: string;
  plan_id: string;
  current_end?: number | null;
  ended_at?: number | null;
  short_url?: string;
  notes?: Record<string, string>;
}

const STATUS_MAP: Record<string, SubscriptionStatus> = {
  created: "created",
  authenticated: "authenticated",
  active: "active",
  pending: "pending",
  halted: "halted",
  paused: "halted",
  cancelled: "cancelled",
  completed: "completed",
  expired: "expired",
};

export function applySubscription(rec: BillingRecord, s: RzpSubscription): BillingRecord {
  const status = STATUS_MAP[s.status] ?? rec.status;
  const interval: BillingInterval | undefined = s.plan_id === b.proYearlyPlanId ? "yearly" : s.plan_id === b.proMonthlyPlanId ? "monthly" : rec.interval;
  return {
    ...rec,
    status,
    interval,
    currentEnd: s.current_end ? s.current_end * 1000 : rec.currentEnd,
    // Once it's finally over there's nothing left to cancel at period end.
    cancelAtPeriodEnd: status === "completed" || status === "expired" ? false : rec.cancelAtPeriodEnd,
    updatedAt: Date.now(),
  };
}

const FINAL = new Set<SubscriptionStatus>(["cancelled", "completed", "expired", "none"]);

// ---------- prices & plans ----------

interface PlanPrice {
  interval: BillingInterval;
  amount: number;
  currency: string;
}

let priceCache: { at: number; prices: PlanPrice[] } | null = null;

export async function proPrices(): Promise<PlanPrice[]> {
  if (!billingConfigured()) return [];
  if (orderMode()) return ORDER_PRICES();
  if (priceCache && Date.now() - priceCache.at < 10 * 60_000) return priceCache.prices;
  const prices: PlanPrice[] = [];
  for (const interval of ["monthly", "yearly"] as const) {
    const id = planIdFor(interval);
    if (!id) continue;
    const p = await rzp<{ item?: { amount?: number; currency?: string } }>(`/plans/${encodeURIComponent(id)}`);
    if (typeof p.item?.amount === "number" && p.item.currency) prices.push({ interval, amount: p.item.amount, currency: p.item.currency });
  }
  priceCache = { at: Date.now(), prices };
  return prices;
}

function dailyLimits(mult: number) {
  const day = (k: string) => Math.round((config.limits[k]?.[1] ?? 0) * mult);
  return { chat: day("chat"), task: day("task"), voice: day("voice") };
}

const gb = (n: number) => `${Math.round((n / 1073741824) * 10) / 10} GB`;
const mb = (n: number) => `${Math.round(n / 1048576)} MB`;

function plans(prices: PlanPrice[]) {
  const free = dailyLimits(1);
  const pro = dailyLimits(b.proMultiplier);
  return [
    {
      id: "free" as const,
      name: "Free",
      tagline: "Everything NotchAI does, with daily limits.",
      features: [
        "Luma assistant: chat, voice and screen context",
        "Voice-follow teleprompter",
        "NotchDrop file tools on your PC: convert, compress, OCR, background removal, ZIP",
        "NotchDrop AI: summaries, translation, document Q&A, transcription",
        "Scripts, notes and settings synced to your account",
        `${free.chat} AI chats · ${free.task} NotchDrop AI requests · ${free.voice} voice sessions per day`,
        `Cloud storage: ${gb(config.share.freeQuotaBytes)}, files up to ${mb(config.share.freeMaxFileBytes)}`,
      ],
      prices: [],
    },
    {
      id: "pro" as const,
      name: "Pro",
      tagline: "For daily use, long documents and long recordings.",
      features: [
        "Everything in Free",
        `${b.proMultiplier}× the daily limits: ${pro.chat} AI chats · ${pro.task} NotchDrop AI requests · ${pro.voice} voice sessions`,
        "Room for long PDFs, meetings and videos in NotchDrop",
        `Cloud storage: ${gb(config.share.userQuotaBytes)}, files up to ${mb(config.share.maxFileBytes)}`,
        orderMode() ? "Pay once for a month or a year. No automatic renewal; buy again any time to extend" : "Cancel any time; Pro stays on until the end of the paid period",
      ],
      prices,
    },
    {
      id: "enterprise" as const,
      name: "Enterprise",
      tagline: "For teams and organisations.",
      features: ["Everything in Pro", `${b.enterpriseMultiplier}× the Free daily limits`, `Cloud storage: ${gb(config.share.userQuotaBytes * 4)}`, "Volume licensing and invoicing", "Set up with our team"],
      prices: [],
      ...(b.salesContact ? { contact: b.salesContact } : {}),
    },
  ];
}

async function statusFor(sub: string) {
  let rec = await getRecord(sub);
  let error: string | undefined;
  // Keep non-final subscriptions in step with Razorpay even if a webhook was missed (or there are none locally).
  if (rec?.subscriptionId && !FINAL.has(rec.status) && billingConfigured() && Date.now() - rec.updatedAt > 30_000) {
    try {
      const s = await rzp<RzpSubscription>(`/subscriptions/${encodeURIComponent(rec.subscriptionId)}`);
      rec = applySubscription(rec, s);
      await putRecord(sub, rec);
    } catch (err) {
      error = (err as Error).message;
    }
  }
  let prices: PlanPrice[] = [];
  try {
    prices = await proPrices();
  } catch (err) {
    error ??= (err as Error).message;
  }
  const plan = effectivePlan(rec);
  return {
    configured: billingConfigured(),
    mode: orderMode() ? ("prepaid" as const) : ("subscription" as const),
    plan,
    status: rec?.prepaid && plan === "free" && rec.status === "active" ? "expired" : (rec?.status ?? "none"),
    ...(rec?.interval ? { interval: rec.interval } : {}),
    ...(rec?.currentEnd ? { renewsAt: rec.currentEnd } : {}),
    ...(rec?.cancelAtPeriodEnd ? { cancelAtPeriodEnd: true } : {}),
    plans: plans(prices),
    limits: { free: dailyLimits(1), pro: dailyLimits(b.proMultiplier), enterprise: dailyLimits(b.enterpriseMultiplier) },
    ...(error ? { error } : {}),
  };
}

// ---------- one-off purchases (Standard Checkout) ----------

interface RzpOrder {
  id: string;
  status?: string;
  amount: number;
  amount_paid?: number;
  currency: string;
  notes?: Record<string, string> | unknown[];
}

const priceFor = (interval: BillingInterval) => (interval === "yearly" ? b.priceYearly : b.priceMonthly);

/** Creates the Razorpay order and returns the page that opens Razorpay's checkout for it. */
async function startCheckout(req: Request, sink: Sink, sub: string, interval: BillingInterval) {
  const rec = await getRecord(sub);
  if (effectivePlan(rec) === "enterprise") throw new HttpError(409, "Your account is on an Enterprise plan.");
  const amount = priceFor(interval);
  if (!Number.isInteger(amount) || amount < 100) throw new HttpError(503, "Pro isn't priced yet.");
  const order = await rzp<RzpOrder>("/orders", {
    method: "POST",
    body: { amount, currency: b.currency, receipt: `pro_${Date.now().toString(36)}_${hashId(sub).slice(0, 12)}`, notes: { user: sub, interval, plan: "pro" } },
  });
  await audit({ event: "billing_subscribe", ip: req.ip, ua: req.userAgent, sub, detail: { interval, order: order.id } });
  // The order id and public key id travel in the URL fragment, so they never reach a server log.
  const params = new URLSearchParams({ order: order.id, key: b.keyId, amount: String(amount), currency: b.currency, interval });
  json(sink, 200, { url: `${config.siteUrl}/checkout#${params.toString()}` });
}

/** Credits Pro for a paid order. Safe to call twice for the same payment (checkout page and webhook both do). */
export async function fulfillOrder(order: RzpOrder, paymentId: string): Promise<{ sub: string; rec: BillingRecord } | null> {
  const notes = (Array.isArray(order.notes) ? {} : (order.notes ?? {})) as Record<string, string>;
  const sub = notes.user;
  const interval: BillingInterval | null = notes.interval === "yearly" ? "yearly" : notes.interval === "monthly" ? "monthly" : null;
  if (!sub || !interval || notes.plan !== "pro") return null;
  // What was charged must be exactly what Pro costs, in full.
  if (order.status !== "paid" || order.currency !== b.currency || order.amount !== priceFor(interval) || (order.amount_paid ?? order.amount) !== order.amount) {
    throw new HttpError(400, "That payment doesn't match a Pro purchase.");
  }
  const prev = await getRecord(sub);
  if (prev?.payments?.some((p) => p.id === paymentId)) return { sub, rec: prev };
  const now = Date.now();
  const payment = { id: paymentId, orderId: order.id, amount: order.amount, currency: order.currency, at: now, interval };
  const payments = [...(prev?.payments ?? []), payment].slice(-200);
  let rec: BillingRecord;
  if (prev && effectivePlan(prev, now) === "enterprise") {
    rec = { ...prev, payments, updatedAt: now }; // an operator-set Enterprise plan stays as it is; the payment is only recorded
  } else {
    // Buying again while Pro is still running adds to the end of the current period.
    const running = prev?.prepaid && effectivePlan(prev, now) === "pro";
    const from = running ? Math.max(now, prev?.currentEnd ?? 0) : now;
    rec = { plan: "pro", status: "active", prepaid: true, interval, currentEnd: from + PERIOD_MS[interval], cancelAtPeriodEnd: true, updatedAt: now, payments };
  }
  await putRecord(sub, rec);
  return { sub, rec };
}

/** Public: the checkout page sends what Razorpay returned. Authenticated by Razorpay's signature, not by a user token. */
export async function verify(req: Request, sink: Sink) {
  if (!billingConfigured()) return json(sink, 503, { error: "Payments aren't set up yet." });
  const body = parseBody(req.body);
  const orderId = String(body.razorpay_order_id ?? "");
  const paymentId = String(body.razorpay_payment_id ?? "");
  const signature = String(body.razorpay_signature ?? "");
  if (!/^order_[A-Za-z0-9]{6,40}$/.test(orderId) || !/^pay_[A-Za-z0-9]{6,40}$/.test(paymentId) || !/^[a-f0-9]{64}$/i.test(signature)) {
    return json(sink, 400, { error: "Missing or invalid payment details." });
  }
  const limited = await checkLimits("billingverify", hashId(req.ip));
  if (limited) return json(sink, 429, { error: limited });
  const expected = createHmac("sha256", b.keySecret).update(`${orderId}|${paymentId}`).digest();
  const given = Buffer.from(signature, "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    await audit({ event: "billing_payment_failed", ip: req.ip, ua: req.userAgent, ok: false, detail: { reason: "bad-signature" } });
    return json(sink, 400, { error: "The payment couldn't be verified." });
  }
  const order = await rzp<RzpOrder>(`/orders/${encodeURIComponent(orderId)}`);
  const done = await fulfillOrder(order, paymentId);
  if (!done) return json(sink, 400, { error: "That payment isn't for a NotchAI plan." });
  await audit({ event: "billing_paid", ip: req.ip, ua: req.userAgent, sub: done.sub, detail: { via: "checkout", interval: done.rec.interval } });
  json(sink, 200, { ok: true, plan: effectivePlan(done.rec), endsAt: done.rec.currentEnd });
}

// ---------- routes ----------

export async function status(_req: Request, sink: Sink, sub: string) {
  json(sink, 200, await statusFor(sub));
}

export async function subscribe(req: Request, sink: Sink, sub: string) {
  const body = parseBody(req.body);
  if (body.plan !== "pro") throw new HttpError(400, "Only the Pro plan can be bought in the app. Contact us for Enterprise.");
  const interval: BillingInterval = body.interval === "yearly" ? "yearly" : "monthly";
  if (!billingConfigured()) throw new HttpError(503, "Payments aren't set up yet.");
  if (orderMode()) return await startCheckout(req, sink, sub, interval);
  const planId = planIdFor(interval);
  if (!planId) throw new HttpError(400, `${interval === "yearly" ? "Yearly" : "Monthly"} billing isn't available.`);
  const limited = await checkLimits("billing", sub);
  if (limited) return json(sink, 429, { error: limited });
  const rec = await getRecord(sub);
  if (effectivePlan(rec) !== "free" && !(rec?.status === "cancelled")) throw new HttpError(409, "You already have an active plan.");
  const s = await rzp<RzpSubscription>("/subscriptions", {
    method: "POST",
    body: { plan_id: planId, total_count: interval === "monthly" ? 120 : 10, customer_notify: 1, notes: { user: sub } },
  });
  if (!s.short_url) throw new HttpError(502, "The payment provider didn't return a checkout link.");
  await putRecord(sub, { plan: "pro", status: STATUS_MAP[s.status] ?? "created", subscriptionId: s.id, interval, updatedAt: Date.now(), cancelAtPeriodEnd: false });
  await audit({ event: "billing_subscribe", ip: req.ip, ua: req.userAgent, sub, detail: { interval } });
  json(sink, 200, { url: s.short_url });
}

export async function cancel(req: Request, sink: Sink, sub: string) {
  const rec = await getRecord(sub);
  if (rec?.prepaid && effectivePlan(rec) === "pro") throw new HttpError(400, `Pro was paid for up front, so there is nothing to cancel and it won't renew. It ends on ${new Date(rec.currentEnd ?? 0).toLocaleDateString("en", { day: "numeric", month: "long", year: "numeric" })}.`);
  if (!rec?.subscriptionId || FINAL.has(rec.status)) throw new HttpError(400, "There's no active subscription to cancel.");
  // A subscription that was never paid is cancelled right away; a paid one runs until the end of its period.
  const atCycleEnd = rec.status === "active" || rec.status === "pending";
  const s = await rzp<RzpSubscription>(`/subscriptions/${encodeURIComponent(rec.subscriptionId)}/cancel`, { method: "POST", body: { cancel_at_cycle_end: atCycleEnd ? 1 : 0 } });
  await putRecord(sub, { ...applySubscription(rec, s), cancelAtPeriodEnd: atCycleEnd });
  await audit({ event: "billing_cancel", ip: req.ip, ua: req.userAgent, sub, detail: { atCycleEnd } });
  json(sink, 200, await statusFor(sub));
}

/** Constant-time check of Razorpay's X-Razorpay-Signature (hex HMAC-SHA256 of the exact raw body). */
export function verifySignature(rawBody: string, signature: string | undefined, secret: string) {
  if (!signature || !secret) return false;
  const expected = createHmac("sha256", secret).update(Buffer.from(rawBody, "utf8")).digest();
  let given: Buffer;
  try {
    given = Buffer.from(signature.trim(), "hex");
  } catch {
    return false;
  }
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const HANDLED = new Set([
  "subscription.authenticated",
  "subscription.activated",
  "subscription.charged",
  "subscription.pending",
  "subscription.halted",
  "subscription.cancelled",
  "subscription.completed",
  "subscription.paused",
  "subscription.resumed",
  "subscription.updated",
]);

/** Public: Razorpay calls this. The raw body must be exactly what Razorpay sent (lambda.ts decodes base64 bodies). */
export async function webhook(req: Request, sink: Sink) {
  if (!b.webhookSecret) return json(sink, 503, { error: "Webhooks aren't configured." });
  if (!verifySignature(req.body, req.headers["x-razorpay-signature"], b.webhookSecret)) {
    await audit({ event: "billing_webhook", ip: req.ip, ua: req.userAgent, ok: false, detail: { reason: "bad-signature" } });
    return json(sink, 400, { error: "Invalid signature" });
  }
  let evt: { event?: string; created_at?: number; payload?: { subscription?: { entity?: RzpSubscription }; order?: { entity?: RzpOrder }; payment?: { entity?: { id?: string } } } };
  try {
    evt = JSON.parse(req.body);
  } catch {
    return json(sink, 400, { error: "Invalid JSON" });
  }
  // One-off Pro purchase: a safety net for when the checkout page was closed before it could confirm.
  if (evt.event === "order.paid") {
    const order = evt.payload?.order?.entity;
    const paymentId = evt.payload?.payment?.entity?.id;
    if (!order?.id || !paymentId) return json(sink, 200, { ok: true, ignored: true });
    try {
      const done = await fulfillOrder(order, paymentId);
      await audit({ event: "billing_paid", ip: req.ip, sub: done?.sub, ok: !!done, detail: { via: "webhook" } });
    } catch (err) {
      await audit({ event: "billing_webhook", ip: req.ip, ok: false, detail: { event: evt.event, reason: (err as Error).message.slice(0, 80) } });
    }
    return json(sink, 200, { ok: true });
  }
  const entity = evt.payload?.subscription?.entity;
  if (!evt.event || !HANDLED.has(evt.event) || !entity?.id) return json(sink, 200, { ok: true, ignored: true });
  const sub = entity.notes?.user;
  const rec = sub ? await getRecord(sub) : null;
  // The subscription must be the one we created for this user; anything else is ignored.
  if (!sub || !rec || rec.subscriptionId !== entity.id) {
    await audit({ event: "billing_webhook", ip: req.ip, ok: false, detail: { event: evt.event, reason: "unknown-subscription" } });
    return json(sink, 200, { ok: true, ignored: true });
  }
  const eventId = req.headers["x-razorpay-event-id"];
  const at = Number(evt.created_at ?? 0) * 1000;
  if ((eventId && rec.lastEventId === eventId) || (at && rec.lastEventAt && at < rec.lastEventAt)) return json(sink, 200, { ok: true, duplicate: true });
  await putRecord(sub, { ...applySubscription(rec, entity), lastEventId: eventId ?? rec.lastEventId, lastEventAt: at || rec.lastEventAt });
  await audit({ event: "billing_webhook", ip: req.ip, sub, detail: { event: evt.event, status: entity.status } });
  json(sink, 200, { ok: true });
}
