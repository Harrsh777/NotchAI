import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

// Config is read at import time: set a fake Razorpay setup first (no tables → in-memory storage, no AWS calls).
Object.assign(process.env, {
  RAZORPAY_KEY_ID: "rzp_test_key",
  RAZORPAY_KEY_SECRET: "test_secret",
  RAZORPAY_WEBHOOK_SECRET: "whsec_test",
  RAZORPAY_PRO_MONTHLY_PLAN_ID: "plan_month",
  RAZORPAY_PRO_YEARLY_PLAN_ID: "plan_year",
  NOTCH_SALES_CONTACT: "mailto:sales@example.com",
  DATA_TABLE: "",
  AUDIT_TABLE: "",
  RATE_LIMIT_TABLE: "",
});
const billing = await import("../src/billing.js");
const { checkLimits } = await import("../src/security.js");
const { handle } = await import("../src/app.js");

type Call = { url: string; method: string; body?: any; auth?: string };
let calls: Call[] = [];
let subs: Record<string, any> = {};
let nextId = 1;

function fakeRazorpay(): typeof fetch {
  return (async (input: any, init: any = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ url, method, body, auth: init.headers?.authorization });
    const reply = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
    let m: RegExpExecArray | null;
    if ((m = /\/v1\/plans\/(\w+)$/.exec(url))) {
      if (m[1] === "plan_month") return reply(200, { id: m[1], period: "monthly", item: { amount: 49900, currency: "INR" } });
      if (m[1] === "plan_year") return reply(200, { id: m[1], period: "yearly", item: { amount: 499900, currency: "INR" } });
      return reply(400, { error: { code: "BAD_REQUEST_ERROR", description: "The id provided does not exist" } });
    }
    if (url.endsWith("/v1/subscriptions") && method === "POST") {
      const s = { id: `sub_${nextId++}`, status: "created", plan_id: body.plan_id, notes: body.notes, short_url: "https://rzp.io/i/abc123" };
      subs[s.id] = s;
      return reply(200, s);
    }
    if ((m = /\/v1\/subscriptions\/(\w+)\/cancel$/.exec(url))) {
      const s = subs[m[1]];
      // Razorpay keeps a subscription cancelled at cycle end "active" until the period is over.
      if (!body.cancel_at_cycle_end) s.status = "cancelled";
      return reply(200, s);
    }
    if ((m = /\/v1\/subscriptions\/(\w+)$/.exec(url))) return reply(200, subs[m[1]]);
    return reply(404, { error: { description: "not found" } });
  }) as typeof fetch;
}

function sink() {
  const out = { status: 0, body: "" as string, json: undefined as any };
  return {
    out,
    start(status: number) {
      out.status = status;
    },
    write(c: string) {
      out.body += c;
    },
    end() {
      try {
        out.json = JSON.parse(out.body);
      } catch {}
    },
  };
}

const req = (body: unknown, headers: Record<string, string> = {}, path = "/") => ({
  method: "POST",
  path,
  query: {},
  headers,
  body: typeof body === "string" ? body : JSON.stringify(body),
  ip: "127.0.0.1",
  signal: new AbortController().signal,
});

async function run(fn: (r: any, s: any, sub: string) => Promise<unknown>, body: unknown, sub = "user-1") {
  const s = sink();
  await fn(req(body), s, sub);
  return s.out;
}

const sign = (raw: string, secret = "whsec_test") => createHmac("sha256", secret).update(Buffer.from(raw, "utf8")).digest("hex");

function event(name: string, entity: Record<string, unknown>, createdAt = Math.floor(Date.now() / 1000)) {
  return JSON.stringify({ entity: "event", event: name, created_at: createdAt, payload: { subscription: { entity } } });
}

async function deliver(raw: string, eventId: string, signature = sign(raw)) {
  const s = sink();
  await handle({ ...req(raw, { "x-razorpay-signature": signature, "x-razorpay-event-id": eventId }), path: "/v1/billing/webhook" }, s);
  return s.out;
}

beforeEach(() => {
  calls = [];
  subs = {};
  nextId = 1;
  billing.resetBillingMemory();
  billing.setBillingFetch(fakeRazorpay());
});

test("status: live Pro prices from Razorpay plans (cached), Free default, Enterprise is contact-only", async () => {
  const a = await run(billing.status, undefined);
  assert.equal(a.status, 200);
  assert.equal(a.json.configured, true);
  assert.equal(a.json.plan, "free");
  assert.equal(a.json.status, "none");
  const pro = a.json.plans.find((p: any) => p.id === "pro");
  assert.deepEqual(pro.prices, [
    { interval: "monthly", amount: 49900, currency: "INR" },
    { interval: "yearly", amount: 499900, currency: "INR" },
  ]);
  const ent = a.json.plans.find((p: any) => p.id === "enterprise");
  assert.deepEqual(ent.prices, []);
  assert.equal(ent.contact, "mailto:sales@example.com");
  assert.equal(a.json.limits.pro.chat, a.json.limits.free.chat * 5);
  assert.equal(calls[0].auth, `Basic ${Buffer.from("rzp_test_key:test_secret").toString("base64")}`);
  const n = calls.length;
  await run(billing.status, undefined);
  assert.equal(calls.length, n, "prices are cached");
});

test("status reports a Razorpay error instead of inventing prices", async () => {
  billing.setBillingFetch((async () => new Response(JSON.stringify({ error: { description: "Authentication failed" } }), { status: 401 })) as typeof fetch);
  const a = await run(billing.status, undefined);
  assert.equal(a.status, 200);
  assert.deepEqual(a.json.plans.find((p: any) => p.id === "pro").prices, []);
  assert.match(a.json.error, /Authentication failed/);
});

test("subscribe creates a subscription tagged with the user and returns Razorpay's checkout link", async () => {
  const r = await run(billing.subscribe, { plan: "pro", interval: "yearly" });
  assert.equal(r.status, 200);
  assert.equal(r.json.url, "https://rzp.io/i/abc123");
  const create = calls.find((c) => c.url.endsWith("/subscriptions"))!;
  assert.equal(create.body.plan_id, "plan_year");
  assert.deepEqual(create.body.notes, { user: "user-1" });
  const rec = await billing.getRecord("user-1");
  assert.equal(rec?.subscriptionId, "sub_1");
  assert.equal(rec?.status, "created");
  assert.equal(billing.effectivePlan(rec), "free", "not Pro until paid");
});

test("subscribe refuses Enterprise and unknown plans", async () => {
  await assert.rejects(run(billing.subscribe, { plan: "enterprise" }), /Contact us/);
  await assert.rejects(run(billing.subscribe, { plan: "gold" }), /Only the Pro plan/);
});

test("webhook: valid signature activates Pro; bad or tampered signatures are rejected", async () => {
  await run(billing.subscribe, { plan: "pro", interval: "monthly" });
  const end = Math.floor(Date.now() / 1000) + 30 * 86_400;
  const raw = event("subscription.activated", { id: "sub_1", status: "active", plan_id: "plan_month", current_end: end, notes: { user: "user-1" } });

  const bad = await deliver(raw, "evt_x", sign(raw, "wrong-secret"));
  assert.equal(bad.status, 400);
  const tampered = await deliver(raw.replace("plan_month", "plan_year"), "evt_y", sign(raw));
  assert.equal(tampered.status, 400);
  const missing = await deliver(raw, "evt_z", "");
  assert.equal(missing.status, 400);
  assert.equal(billing.effectivePlan(await billing.getRecord("user-1")), "free");

  const ok = await deliver(raw, "evt_1");
  assert.equal(ok.status, 200);
  const rec = await billing.getRecord("user-1");
  assert.equal(rec?.status, "active");
  assert.equal(rec?.interval, "monthly");
  assert.equal(rec?.currentEnd, end * 1000);
  assert.equal(billing.effectivePlan(rec), "pro");
  assert.equal(await billing.planFor("user-1"), "pro");
});

test("webhook: signature is over the exact UTF-8 bytes (non-ASCII notes survive)", async () => {
  await run(billing.subscribe, { plan: "pro", interval: "monthly" });
  const raw = event("subscription.activated", { id: "sub_1", status: "active", plan_id: "plan_month", current_end: 2_000_000_000, notes: { user: "user-1", name: "Zoë ₹ 日本" } });
  // lambda.ts decodes base64 bodies to a UTF-8 string before handing them over.
  const viaLambda = Buffer.from(Buffer.from(raw, "utf8").toString("base64"), "base64").toString("utf8");
  assert.equal((await deliver(viaLambda, "evt_u", sign(raw))).status, 200);
});

test("webhook: duplicates and out-of-order events are ignored; unknown subscriptions can't grant a plan", async () => {
  await run(billing.subscribe, { plan: "pro", interval: "monthly" });
  const t = Math.floor(Date.now() / 1000);
  const active = event("subscription.activated", { id: "sub_1", status: "active", plan_id: "plan_month", current_end: t + 86_400, notes: { user: "user-1" } }, t);
  assert.equal((await deliver(active, "evt_1")).json.ok, true);
  assert.equal((await deliver(active, "evt_1")).json.duplicate, true);
  const older = event("subscription.halted", { id: "sub_1", status: "halted", plan_id: "plan_month", notes: { user: "user-1" } }, t - 100);
  assert.equal((await deliver(older, "evt_0")).json.duplicate, true);
  assert.equal((await billing.getRecord("user-1"))?.status, "active");

  // Someone else's (or a forged-notes) subscription can't upgrade user-2.
  const foreign = event("subscription.activated", { id: "sub_999", status: "active", plan_id: "plan_month", current_end: t + 86_400, notes: { user: "user-2" } });
  assert.equal((await deliver(foreign, "evt_f")).json.ignored, true);
  assert.equal(await billing.planFor("user-2"), "free");

  const halted = event("subscription.halted", { id: "sub_1", status: "halted", plan_id: "plan_month", notes: { user: "user-1" } }, t + 10);
  await deliver(halted, "evt_2");
  assert.equal(billing.effectivePlan(await billing.getRecord("user-1")), "free");
});

test("effectivePlan: grace for pending renewals, paid-until for cancel-at-period-end", () => {
  const now = Date.now();
  const base = { plan: "pro" as const, updatedAt: now };
  assert.equal(billing.effectivePlan({ ...base, status: "pending", currentEnd: now - 86_400_000 }, now), "pro");
  assert.equal(billing.effectivePlan({ ...base, status: "pending", currentEnd: now - 10 * 86_400_000 }, now), "free");
  assert.equal(billing.effectivePlan({ ...base, status: "cancelled", cancelAtPeriodEnd: true, currentEnd: now + 1000 }, now), "pro");
  assert.equal(billing.effectivePlan({ ...base, status: "cancelled", cancelAtPeriodEnd: true, currentEnd: now - 1000 }, now), "free");
  assert.equal(billing.effectivePlan({ ...base, status: "cancelled", currentEnd: now + 1000 }, now), "free");
  assert.equal(billing.effectivePlan({ ...base, status: "completed" }, now), "free");
  assert.equal(billing.effectivePlan({ ...base, plan: "enterprise", status: "active" }, now), "enterprise");
});

test("cancel: a paid subscription runs to the end of the period; an unpaid one is cancelled now", async () => {
  await run(billing.subscribe, { plan: "pro", interval: "monthly" }, "user-c");
  const end = Math.floor(Date.now() / 1000) + 10 * 86_400;
  await deliver(event("subscription.activated", { id: "sub_1", status: "active", plan_id: "plan_month", current_end: end, notes: { user: "user-c" } }), "evt_1");
  subs.sub_1 = { ...subs.sub_1, status: "active", current_end: end };
  const r = await run(billing.cancel, {}, "user-c");
  assert.equal(r.status, 200);
  assert.equal(calls.find((c) => c.url.endsWith("/cancel"))!.body.cancel_at_cycle_end, 1);
  assert.equal(r.json.plan, "pro");
  assert.equal(r.json.cancelAtPeriodEnd, true);
  assert.equal(r.json.renewsAt, end * 1000);
  // Already active: can't buy a second subscription on top.
  await assert.rejects(run(billing.subscribe, { plan: "pro", interval: "monthly" }, "user-c"), /already have an active plan/);

  // Unpaid checkout (user-3) → immediate cancel.
  await run(billing.subscribe, { plan: "pro", interval: "monthly" }, "user-3");
  calls = [];
  const c = await run(billing.cancel, {}, "user-3");
  assert.equal(calls.find((x) => x.url.endsWith("/cancel"))!.body.cancel_at_cycle_end, 0);
  assert.equal(c.json.status, "cancelled");
  await assert.rejects(run(billing.cancel, {}, "user-3"), /no active subscription/);
});

test("status refreshes a non-final subscription from Razorpay when webhooks were missed", async () => {
  await run(billing.subscribe, { plan: "pro", interval: "monthly" }, "user-r");
  subs.sub_1 = { ...subs.sub_1, status: "active", current_end: Math.floor(Date.now() / 1000) + 86_400 };
  const realNow = Date.now;
  Date.now = () => realNow() + 60_000;
  try {
    const r = await run(billing.status, undefined, "user-r");
    assert.equal(r.json.plan, "pro");
    assert.equal(r.json.status, "active");
  } finally {
    Date.now = realNow;
  }
});

test("webhook route is public (no token) and refuses unsigned bodies", async () => {
  const s = sink();
  await handle({ ...req("{}", {}), path: "/v1/billing/webhook" }, s);
  assert.equal(s.out.status, 400);
  const t = sink();
  await handle({ ...req("{}", {}), method: "GET", path: "/v1/billing" }, t);
  assert.equal(t.out.status, 401, "status needs sign-in");
});

test("plan multiplier scales rate limits", async () => {
  assert.equal(billing.planMultiplier("free"), 1);
  assert.equal(billing.planMultiplier("pro"), 5);
  assert.equal(billing.planMultiplier("enterprise"), 20);
  // "billing" is limited to 5/minute; doubling allows 10.
  const results: (string | null)[] = [];
  for (let i = 0; i < 11; i++) results.push(await checkLimits("billing", "limit-user", 2));
  assert.equal(results.filter((r) => r === null).length, 10);
  assert.match(results[10]!, /Too many requests/);
  const free: (string | null)[] = [];
  for (let i = 0; i < 6; i++) free.push(await checkLimits("billing", "limit-user-2"));
  assert.equal(free.filter((r) => r === null).length, 5);
});
