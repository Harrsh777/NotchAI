import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

// Order mode: keys set, no subscription plan ids. Pro is bought up front through Razorpay Standard Checkout.
Object.assign(process.env, {
  NOTCH_DEV_AUTH: "1",
  RAZORPAY_KEY_ID: "rzp_test_key",
  RAZORPAY_KEY_SECRET: "test_secret",
  RAZORPAY_WEBHOOK_SECRET: "whsec_test",
  RAZORPAY_PRO_MONTHLY_PLAN_ID: "",
  RAZORPAY_PRO_YEARLY_PLAN_ID: "",
  PRO_PRICE_MONTHLY_CENTS: "900",
  PRO_PRICE_YEARLY_CENTS: "9000",
  SITE_URL: "https://site.test",
  DATA_TABLE: "",
  AUDIT_TABLE: "",
  RATE_LIMIT_TABLE: "",
  SHARE_TABLE: "",
  SHARE_BUCKET: "",
  SHARE_FREE_MAX_FILE_BYTES: "1000",
});
const { makeHarness } = await import("./helpers.js");
const billing = await import("../src/billing.js");
const h = await makeHarness();
after(() => h.close());

let orders: Record<string, any> = {};
let n = 1;
const fake = (async (input: any, init: any = {}) => {
  const url = String(input);
  const reply = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
  let m: RegExpExecArray | null;
  if (url.endsWith("/v1/orders") && init.method === "POST") {
    const body = JSON.parse(init.body);
    const o = { id: `order_T${n++}AAAAAAAA`, status: "created", amount_paid: 0, ...body };
    orders[o.id] = o;
    return reply(200, o);
  }
  if ((m = /\/v1\/orders\/(\w+)$/.exec(url))) return orders[m[1]] ? reply(200, orders[m[1]]) : reply(400, { error: { description: "no such order" } });
  return reply(404, { error: { description: "not found" } });
}) as typeof fetch;

const sig = (order: string, pay: string, secret = "test_secret") => createHmac("sha256", secret).update(`${order}|${pay}`).digest("hex");
const pay = (orderId: string, amount?: number) => {
  orders[orderId].status = "paid";
  orders[orderId].amount_paid = amount ?? orders[orderId].amount;
};

async function buy(interval: "monthly" | "yearly", user = "dev-user") {
  void user;
  const r = await h.call("POST", "/v1/billing/subscribe", { body: { plan: "pro", interval } });
  assert.equal(r.status, 200, r.text);
  const params = new URLSearchParams(String(r.json.url).split("#")[1]);
  return { url: r.json.url as string, order: params.get("order")!, params };
}
const verify = (order: string, payment: string, signature: string) => h.call("POST", "/v1/billing/verify", { auth: null, body: { razorpay_order_id: order, razorpay_payment_id: payment, razorpay_signature: signature } });
const status = async () => (await h.call("GET", "/v1/billing")).json;

beforeEach(() => {
  orders = {};
  n = 1;
  billing.resetBillingMemory();
  billing.setBillingFetch(fake);
});

test("status shows Free, Pro and Enterprise with dollar prices from the server's config", async () => {
  const s = await status();
  assert.equal(s.configured, true);
  assert.equal(s.mode, "prepaid");
  assert.equal(s.plan, "free");
  const pro = s.plans.find((p: any) => p.id === "pro");
  assert.deepEqual(pro.prices, [
    { interval: "monthly", amount: 900, currency: "USD" },
    { interval: "yearly", amount: 9000, currency: "USD" },
  ]);
  assert.deepEqual(s.plans.map((p: any) => p.id), ["free", "pro", "enterprise"]);
});

test("subscribe creates a USD order tagged with the user and returns the checkout page (no secret in it)", async () => {
  const { url, order, params } = await buy("monthly");
  assert.ok(url.startsWith("https://site.test/checkout#"));
  assert.equal(params.get("key"), "rzp_test_key");
  assert.equal(params.get("amount"), "900");
  assert.ok(!url.includes("test_secret"));
  assert.equal(orders[order].amount, 900);
  assert.equal(orders[order].currency, "USD");
  assert.equal(orders[order].notes.user, "dev-user");
  assert.equal(orders[order].notes.interval, "monthly");
});

test("verify: a bad signature or missing fields never grants Pro", async () => {
  const { order } = await buy("monthly");
  pay(order);
  assert.equal((await verify(order, "pay_ABCDEFGH", sig(order, "pay_OTHERRRR"))).status, 400);
  assert.equal((await verify(order, "pay_ABCDEFGH", sig(order, "pay_ABCDEFGH", "wrong_secret"))).status, 400);
  assert.equal((await h.call("POST", "/v1/billing/verify", { auth: null, body: { razorpay_order_id: order } })).status, 400);
  assert.equal((await status()).plan, "free");
});

test("verify: a good signature on a paid order grants Pro for a month, and repeating it changes nothing", async () => {
  const { order } = await buy("monthly");
  pay(order);
  const r = await verify(order, "pay_ABCDEFGH", sig(order, "pay_ABCDEFGH"));
  assert.equal(r.status, 200, r.text);
  const s = await status();
  assert.equal(s.plan, "pro");
  assert.equal(s.status, "active");
  assert.ok(Math.abs(s.renewsAt - (Date.now() + 30 * 86_400_000)) < 60_000);
  assert.equal(s.cancelAtPeriodEnd, true);
  const again = await verify(order, "pay_ABCDEFGH", sig(order, "pay_ABCDEFGH"));
  assert.equal(again.status, 200);
  assert.equal((await status()).renewsAt, s.renewsAt);
});

test("verify: an unpaid order, or one paid for less than Pro costs, is refused", async () => {
  const a = await buy("monthly");
  assert.equal((await verify(a.order, "pay_UNPAID001", sig(a.order, "pay_UNPAID001"))).status, 400);
  const b = await buy("monthly");
  orders[b.order].amount = 100; // tampered order for 1 dollar
  pay(b.order);
  assert.equal((await verify(b.order, "pay_CHEAP0001", sig(b.order, "pay_CHEAP0001"))).status, 400);
  assert.equal((await status()).plan, "free");
});

test("buying again while Pro is running adds to the end; the webhook is a safe second path", async () => {
  const a = await buy("yearly");
  pay(a.order);
  await verify(a.order, "pay_YEAR00001", sig(a.order, "pay_YEAR00001"));
  const first = (await status()).renewsAt;
  const b = await buy("monthly");
  pay(b.order);
  const raw = JSON.stringify({ event: "order.paid", payload: { order: { entity: orders[b.order] }, payment: { entity: { id: "pay_MONTH0001" } } } });
  const hook = await h.call("POST", "/v1/billing/webhook", { auth: null, raw, headers: { "x-razorpay-signature": createHmac("sha256", "whsec_test").update(raw).digest("hex") } });
  assert.equal(hook.status, 200);
  assert.equal((await status()).renewsAt, first + 30 * 86_400_000);
  // the checkout page confirming the same payment afterwards doesn't add a second month
  await verify(b.order, "pay_MONTH0001", sig(b.order, "pay_MONTH0001"));
  assert.equal((await status()).renewsAt, first + 30 * 86_400_000);
});

test("Pro ends by itself when the paid period is over, and there is nothing to cancel", async () => {
  const a = await buy("monthly");
  pay(a.order);
  await verify(a.order, "pay_END000001", sig(a.order, "pay_END000001"));
  const rec = (await billing.getRecord("dev-user"))!;
  assert.equal(billing.effectivePlan(rec, rec.currentEnd! - 1), "pro");
  assert.equal(billing.effectivePlan(rec, rec.currentEnd! + 1), "free");
  assert.equal((await h.call("POST", "/v1/billing/cancel")).status, 400);
});

test("guardrails: Free has smaller cloud limits; Pro gets the full ones", async () => {
  const body = (size: number) => ({ kind: "file", name: "a.pdf", size, settings: {} });
  const free = await h.call("POST", "/v1/share", { body: body(5000) });
  assert.equal(free.status, 413);
  assert.match(free.json.error, /Free plan/);
  assert.match(free.json.error, /Upgrade to Pro/);
  const ok = await h.call("POST", "/v1/share", { body: body(500) });
  assert.equal(ok.status, 200, ok.text);
  const a = await buy("monthly");
  pay(a.order);
  await verify(a.order, "pay_PRO0000001", sig(a.order, "pay_PRO0000001"));
  const pro = await h.call("POST", "/v1/share", { body: body(5000) });
  assert.equal(pro.status, 200, pro.text);
});
