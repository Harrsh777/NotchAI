// End-to-end check of accounts, desktop handoff, per-user isolation, sync, audit and deletion against the live API.
// Uses the SES mailbox simulator so no real inbox is emailed, and confirms users via the admin API (the real
// flow is the emailed link). Run: node infra/e2e.mjs <apiUrl> <userPoolId>
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import assert from "node:assert/strict";

const [API, POOL] = process.argv.slice(2);
const env = { ...process.env, AWS_REGION: "us-east-1", MSYS_NO_PATHCONV: "1" };
for (const k of ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"]) delete env[k];
const aws = (...a) => execFileSync("aws", a, { env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

const call = async (method, path, { body, token } = {}) => {
  const r = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json };
};
const ok = (name) => console.log("  ok  " + name);

const run = Date.now().toString(36);
const A = { email: `success+nb-a-${run}@simulator.amazonses.com`, password: `Aa1-${randomBytes(9).toString("base64url")}` };
const B = { email: `success+nb-b-${run}@simulator.amazonses.com`, password: `Bb2-${randomBytes(9).toString("base64url")}` };

async function makeUser(u) {
  let r = await call("POST", "/v1/auth/signup", { body: u });
  assert.equal(r.status, 200, "signup " + JSON.stringify(r.json));
  r = await call("POST", "/v1/auth/login", { body: u });
  assert.equal(r.status, 403); assert.equal(r.json.code, "UNVERIFIED");
  aws("cognito-idp", "admin-confirm-sign-up", "--user-pool-id", POOL, "--username", u.email);
}

async function appLogin(u) {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(24).toString("base64url");
  const r = await call("POST", "/v1/auth/login", { body: { ...u, app: { challenge, state, port: 53123 } } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const url = new URL(r.json.redirect);
  assert.equal(url.origin, "http://127.0.0.1:53123"); assert.equal(url.searchParams.get("state"), state);
  const code = url.searchParams.get("code");
  const bad = await call("POST", "/v1/auth/token", { body: { code, verifier: randomBytes(48).toString("base64url") } });
  assert.equal(bad.status, 400, "wrong verifier must fail");
  const again = await call("POST", "/v1/auth/token", { body: { code, verifier } });
  assert.equal(again.status, 400, "code is single-use (the failed attempt consumed it)");
  // fresh code for the happy path
  const r2 = await call("POST", "/v1/auth/login", { body: { ...u, app: { challenge, state, port: 53123 } } });
  const code2 = new URL(r2.json.redirect).searchParams.get("code");
  const t = await call("POST", "/v1/auth/token", { body: { code: code2, verifier } });
  assert.equal(t.status, 200, JSON.stringify(t.json));
  const reuse = await call("POST", "/v1/auth/token", { body: { code: code2, verifier } });
  assert.equal(reuse.status, 400, "code reuse rejected");
  return t.json;
}

console.log("account lifecycle");
let r = await call("GET", "/health"); assert.equal(r.status, 200); ok("health");
for (const [p, m] of [["/v1/chat", "POST"], ["/v1/sync", "GET"], ["/v1/me", "GET"], ["/v1/audit", "GET"]]) {
  r = await call(m, p); assert.equal(r.status, 401); assert.ok(!JSON.stringify(r.json).includes("models"));
}
r = await call("GET", "/v1/me", { token: "not-a-jwt" }); assert.equal(r.status, 401); ok("protected routes reject missing/forged tokens");
r = await call("POST", "/v1/auth/signup", { body: { email: "nope", password: "x" } }); assert.equal(r.status, 400);
r = await call("POST", "/v1/auth/signup", { body: { email: `success+weak-${run}@simulator.amazonses.com`, password: "short" } }); assert.equal(r.status, 400); ok("invalid email / weak password rejected");

await makeUser(A); await makeUser(B); ok("signup -> unverified login blocked -> verified");
r = await call("POST", "/v1/auth/login", { body: { email: A.email, password: "Wrong-password-1" } }); assert.equal(r.status, 401);
const ghost = await call("POST", "/v1/auth/login", { body: { email: `success+ghost-${run}@simulator.amazonses.com`, password: "Wrong-password-1" } });
assert.equal(ghost.status, 401); assert.equal(ghost.json.error, r.json.error); ok("wrong password and unknown user look identical");
r = await call("POST", "/v1/auth/signup", { body: A }); assert.equal(r.status, 200); ok("re-signup of an existing address reveals nothing");

const a = await appLogin(A); const b = await appLogin(B);
assert.notEqual(a.user.id, b.user.id); ok("desktop PKCE handoff (single-use, verifier-bound); distinct user ids");
r = await call("GET", "/v1/me", { token: a.accessToken }); assert.equal(r.json.email, A.email); assert.equal(r.json.id, a.user.id); ok("/v1/me");
r = await call("POST", "/v1/auth/refresh", { body: { refreshToken: a.refreshToken } }); assert.equal(r.status, 200); const aToken = r.json.accessToken; ok("refresh");

console.log("multi-tenant data");
const now = Date.now(); const sid = `SCRIPT#${randomBytes(8).toString("hex")}`; const nid = `NOTE#${randomBytes(8).toString("hex")}`;
r = await call("POST", "/v1/sync", { token: aToken, body: { items: [{ k: sid, v: JSON.stringify({ title: "A's secret script" }), updatedAt: now }, { k: nid, v: "{}", updatedAt: now }, { k: "../evil", v: "x", updatedAt: now }] } });
assert.equal(r.json.accepted, 2); assert.equal(r.json.rejected[0].reason, "invalid-key"); ok("A pushes items; bad key rejected");
r = await call("GET", "/v1/sync?cursor=0", { token: aToken }); assert.equal(r.json.items.length, 2); ok("A reads own items back");
r = await call("GET", "/v1/sync?cursor=0", { token: b.accessToken }); assert.equal(r.json.items.length, 0); ok("B sees none of A's data");
r = await call("POST", "/v1/sync", { token: aToken, body: { items: [{ k: sid, v: "old", updatedAt: now - 5000 }] } }); assert.equal(r.json.rejected[0].reason, "stale"); ok("stale write loses (last-write-wins)");
r = await call("POST", "/v1/sync", { token: aToken, body: { items: [{ k: sid, deleted: true, updatedAt: now + 10 }] } }); assert.equal(r.json.accepted, 1);
r = await call("GET", "/v1/sync?cursor=0", { token: aToken }); assert.ok(r.json.items.find((i) => i.k === sid && i.deleted)); ok("delete syncs as a tombstone");
r = await call("POST", "/v1/sync", { token: aToken, body: { items: [{ k: "NOTE#" + "a".repeat(10), v: "x".repeat(310_000), updatedAt: now }] } }); assert.ok([413, 200].includes(r.status));

console.log("audit trail");
r = await call("GET", "/v1/audit", { token: aToken });
const events = r.json.events.map((e) => e.event);
for (const e of ["login", "app_authorized", "app_token_issued", "sync_push"]) assert.ok(events.includes(e), "missing audit event " + e);
assert.ok(!JSON.stringify(r.json).includes(A.password) && !JSON.stringify(r.json).includes("secret script")); ok(`A's audit has ${events.length} events, no secrets/content`);
r = await call("GET", "/v1/audit", { token: b.accessToken }); assert.ok(!r.json.events.some((e) => e.event === "sync_push")); ok("B's audit trail is separate");

console.log("chat + voice use the user's identity");
r = await call("POST", "/v1/transcribe/session", { token: aToken, body: {} }); assert.equal(r.status, 200); ok("voice session");
r = await fetch(API + "/v1/chat", { method: "POST", headers: { authorization: `Bearer ${aToken}`, "content-type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", text: "Say hi in 2 words" }] }) });
const text = await r.text(); assert.ok(text.includes("event: done")); ok("chat streams");

console.log("deletion");
r = await call("DELETE", "/v1/account", { token: aToken, body: { password: "wrong" } }); assert.equal(r.status, 401); ok("delete needs the right password");
r = await call("DELETE", "/v1/account", { token: aToken, body: { password: A.password } }); assert.equal(r.status, 200);
r = await call("POST", "/v1/auth/login", { body: A }); assert.equal(r.status, 401); ok("account deleted; login no longer works");
r = await call("DELETE", "/v1/account", { token: b.accessToken, body: { password: B.password } }); assert.equal(r.status, 200);
console.log("\nALL PASSED");
