import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";

Object.assign(process.env, {
  NOTCH_DEV_AUTH: "1",
  ADMIN_SUBS: "dev-user",
  RAZORPAY_KEY_ID: "rzp_test_key",
  RAZORPAY_KEY_SECRET: "test_secret",
  RAZORPAY_PRO_MONTHLY_PLAN_ID: "plan_month",
  RAZORPAY_PRO_YEARLY_PLAN_ID: "plan_year",
  DATA_TABLE: "",
  AUDIT_TABLE: "",
  RATE_LIMIT_TABLE: "",
});
const { makeHarness } = await import("./helpers.js");
const admin = await import("../src/admin.js");
const billing = await import("../src/billing.js");
const { config } = await import("../src/config.js");

const DAY = 86_400_000;
const h = await makeHarness();
after(() => h.close());

function fakeRazorpay(): typeof fetch {
  return (async (input: any) => {
    const url = String(input);
    const reply = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } });
    if (url.includes("/plans/plan_month")) return reply({ item: { amount: 49900, currency: "INR" } });
    if (url.includes("/plans/plan_year")) return reply({ item: { amount: 499900, currency: "INR" } });
    if (url.includes("/invoices?subscription_id=sub_1")) return reply({ items: [{ status: "paid", amount_paid: 49900, currency: "INR", paid_at: 1_700_000_000 }, { status: "paid", amount_paid: 49900, currency: "INR", paid_at: 1_702_000_000 }, { status: "issued", amount_paid: 0, currency: "INR" }] });
    return reply({ items: [] });
  }) as typeof fetch;
}

beforeEach(() => {
  config.adminSubs.add("dev-user");
  admin.resetAdminCache();
  billing.resetBillingMemory();
  billing.setBillingFetch(fakeRazorpay());
  admin.setAdminUserSource(async () => [
    { id: "u-new", email: "new@example.com", emailVerified: true, enabled: true, status: "CONFIRMED", joinedAt: Date.now() - 2 * DAY },
    { id: "u-pro", email: "pro@example.com", emailVerified: true, enabled: true, status: "CONFIRMED", joinedAt: Date.now() - 40 * DAY },
    { id: "u-unverified", email: "x@example.com", emailVerified: false, enabled: true, status: "UNCONFIRMED", joinedAt: Date.now() - 1 * DAY },
  ]);
});

test("signed-out callers get 401, non-admins get a plain 404", async () => {
  assert.equal((await h.call("GET", "/v1/admin/overview", { auth: null })).status, 401);
  config.adminSubs.delete("dev-user");
  const r = await h.call("GET", "/v1/admin/overview");
  assert.equal(r.status, 404);
  assert.deepEqual(r.json, { error: "Not found" });
});

test("admin login never issues a token to a failed or non-admin sign-in", async () => {
  const bad = await h.call("POST", "/v1/admin/login", { auth: null, body: { email: "someone@example.com", password: "wrong" } });
  assert.equal(bad.status, 401);
  assert.equal(bad.json.error, "Incorrect email or password.");
  assert.equal(bad.json.accessToken, undefined);
  assert.equal((await h.call("POST", "/v1/admin/login", { auth: null, body: {} })).status, 401);
});

test("overview lists every customer with plan, join date and what they paid", async () => {
  // u-pro has an active Pro subscription with two paid invoices.
  await billing.seedBillingForTests("u-pro", { plan: "pro", status: "active", subscriptionId: "sub_1", interval: "monthly", currentEnd: Date.now() + 10 * DAY, updatedAt: Date.now() });
  const r = await h.call("GET", "/v1/admin/overview");
  assert.equal(r.status, 200);
  assert.equal(r.json.totals.users, 3);
  assert.equal(r.json.totals.verified, 2);
  assert.equal(r.json.totals.joined7d, 2);
  assert.equal(r.json.totals.joined30d, 2);
  const pro = r.json.users.find((u: any) => u.id === "u-pro");
  assert.equal(pro.plan, "pro");
  assert.deepEqual(pro.paid, { INR: 99800 });
  assert.equal(pro.payments, 2);
  assert.equal(r.json.totals.revenue.INR, 99800);
  assert.equal(r.json.totals.paying, 1);
  assert.equal(r.json.totals.mrr.INR, 49900);
  assert.equal(r.json.users[0].id, "u-unverified", "newest customer first");
  assert.equal(r.json.signupsByDay.length, 30);
  assert.equal(r.json.users.find((u: any) => u.id === "u-new").paid && Object.keys(r.json.users.find((u: any) => u.id === "u-new").paid).length, 0);
});
