// End-to-end check of the desktop app against the live cloud, in a throw-away profile:
// (Electron on Windows doesn't write to a piped stdout, so results go to E2E_LOG, default ./e2e.log.)
const __fs = require("node:fs");
const __out = (...a) => __fs.appendFileSync(process.env.E2E_LOG || "e2e.log", a.join(" ") + "\n");
console.log = __out;
console.error = __out;
// walkthrough gate -> loopback sign-in (this script plays the browser) -> sync up/down -> sign-out isolation.
// Run: E2E_API=<apiUrl> E2E_POOL=<userPoolId> E2E_CLIENT=<clientId> npx electron scripts/e2e-desktop.cjs
const { app, BrowserWindow, shell } = require("electron");
const { execFileSync } = require("node:child_process");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const assert = require("node:assert/strict");

const { E2E_API: API, E2E_POOL: POOL, E2E_CLIENT: CLIENT } = process.env;
const tmp = mkdtempSync(join(tmpdir(), "notchai-e2e-"));
app.setPath("userData", tmp);
const env = { ...process.env, AWS_REGION: "us-east-1", MSYS_NO_PATHCONV: "1" };
for (const k of ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"]) delete env[k];
const aws = (...a) => execFileSync("aws", a, { env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what, ms = 20000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error("timeout: " + what); await sleep(250); } };
const log = (s) => console.log("  ok  " + s);
const call = async (method, path, { body, token } = {}) => {
  const r = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};

const user = { email: `success+desk-${Date.now().toString(36)}@simulator.amazonses.com`, password: `Dd1-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}` };
let opened = null;
shell.openExternal = async (url) => { opened = url; };

(async () => {
  await call("POST", "/v1/auth/signup", { body: user });
  aws("cognito-idp", "admin-confirm-sign-up", "--user-pool-id", POOL, "--username", user.email);

  require("../out/main/index.js");
  await app.whenReady();
  const studio = await until(() => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("studio.html")), "studio window opens for a signed-out user");
  log("signed-out launch opens Studio (walkthrough)");
  const ev = (w, code) => w.webContents.executeJavaScript(code);
  await until(() => ev(studio, "document.querySelector('.tour') !== null"), "walkthrough rendered");
  assert.equal((await ev(studio, "window.notch.auth.state()")).status, "signed-out");
  assert.equal((await ev(studio, "window.notch.store.snapshot().then(s => s.scripts.length + s.notes.length)")), 0);
  log("walkthrough shown, nothing from any account is visible");
  const err = await ev(studio, "window.notch.store.addNote('x','typed').then(() => 'allowed', e => 'blocked')");
  assert.equal(err, "blocked"); log("writes are blocked while signed out");

  // ---- sign in: the app opens the website; we act as the browser ----
  await ev(studio, "window.notch.auth.signIn('login')");
  await until(() => opened, "app opens the login page");
  const u = new URL(opened);
  assert.equal(u.pathname, "/login"); assert.equal(u.searchParams.get("app"), "1");
  const [challenge, state, port] = ["challenge", "state", "port"].map((k) => u.searchParams.get(k));
  assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);
  assert.equal((await ev(studio, "window.notch.auth.state()")).status, "signing-in");
  log("sign-in opens the website with a PKCE challenge; app shows 'waiting'");
  const bad = await fetch(`http://127.0.0.1:${port}/callback?code=abc&state=wrong`); assert.equal(bad.status, 400);
  log("loopback rejects a wrong state");
  const login = await call("POST", "/v1/auth/login", { body: { ...user, app: { challenge, state, port: Number(port) } } });
  assert.equal(login.status, 200);
  const cb = await fetch(login.json.redirect); assert.equal(cb.status, 200);
  const signedIn = await until(async () => { const s = await ev(studio, "window.notch.auth.state()"); return s.status === "signed-in" && s; }, "signed in");
  assert.equal(signedIn.user.email, user.email);
  log(`browser hand-off completes; app signed in as ${signedIn.user.email}`);
  await until(() => ev(studio, "document.querySelector('.tour') === null && document.querySelector('.sidebar') !== null"), "main UI shown");
  log("Studio switches from walkthrough to the app");

  // ---- sync ----
  const tok = JSON.parse(aws("cognito-idp", "initiate-auth", "--client-id", CLIENT, "--auth-flow", "USER_PASSWORD_AUTH", "--auth-parameters", `USERNAME=${user.email},PASSWORD=${user.password}`)).AuthenticationResult.AccessToken;
  await until(async () => (await ev(studio, "window.notch.store.snapshot().then(s => s.scripts.length)")) >= 1, "welcome script seeded");
  await ev(studio, "window.notch.store.addNote('e2e note from this PC','typed')");
  await until(async () => { const r = await call("GET", "/v1/sync?cursor=0", { token: tok }); const k = r.json.items.map((i) => i.k); return k.some((x) => x.startsWith("NOTE#")) && k.some((x) => x.startsWith("SCRIPT#")) && k.includes("SETTINGS"); }, "local data reaches the cloud", 15000);
  log("local note, welcome script and settings were pushed to this user's cloud partition");
  const sid = "SCRIPT#" + require("node:crypto").randomUUID();
  const remote = { id: sid.slice(7), title: "From my other PC", body: "hello", createdAt: Date.now(), updatedAt: Date.now() };
  assert.equal((await call("POST", "/v1/sync", { token: tok, body: { items: [{ k: sid, v: JSON.stringify(remote), updatedAt: remote.updatedAt }] } })).json.accepted, 1);
  await ev(studio, "window.notch.account.syncNow()");
  await until(async () => (await ev(studio, "window.notch.store.snapshot().then(s => s.scripts.some(x => x.title === 'From my other PC'))")), "remote script pulled");
  log("an item created on another device is pulled into this app");
  const act = await ev(studio, "window.notch.account.activity()");
  assert.ok(act.some((e) => e.event === "app_token_issued")); log(`account activity visible in app (${act.length} events)`);

  // ---- sign out isolation ----
  await ev(studio, "window.notch.auth.signOut()");
  await until(async () => (await ev(studio, "window.notch.auth.state()")).status === "signed-out", "signed out");
  assert.equal(await ev(studio, "window.notch.store.snapshot().then(s => s.scripts.length + s.notes.length + s.conversations.length)"), 0);
  log("after sign-out the app shows none of the account's data");
  const me = await call("GET", "/v1/me", { token: tok }); assert.equal(me.status, 200);

  // ---- cleanup ----
  assert.equal((await call("DELETE", "/v1/account", { token: tok, body: { password: user.password } })).status, 200);
  console.log("\nDESKTOP E2E PASSED");
})().then(() => finish(0), (e) => { console.error("\nFAILED:", e.message); finish(1); });

function finish(code) {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
  app.exit(code);
}
