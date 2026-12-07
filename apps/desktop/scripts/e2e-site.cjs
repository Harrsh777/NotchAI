// Drives the LIVE website pages in a hidden browser window against the live API (CORS + CSP + forms).
// Run: E2E_SITE=<siteUrl> E2E_POOL=<userPoolId> npx electron scripts/e2e-site.cjs   (results in E2E_LOG)
const { app, BrowserWindow } = require("electron");
const { execFileSync } = require("node:child_process");
const { createHash, randomBytes } = require("node:crypto");
const __fs = require("node:fs");
const assert = require("node:assert/strict");
const __out = (...a) => __fs.appendFileSync(process.env.E2E_LOG || "e2e-site.log", a.join(" ") + "\n");
console.log = __out;
console.error = __out;
const { E2E_SITE: SITE, E2E_POOL: POOL } = process.env;
const env = { ...process.env, AWS_REGION: "us-east-1", MSYS_NO_PATHCONV: "1" };
for (const k of ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"]) delete env[k];
const aws = (...a) => execFileSync("aws", a, { env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (s) => console.log("  ok  " + s);

const run = Date.now().toString(36);
const user = { email: `success+site-${run}@simulator.amazonses.com`, password: `Ss1-${randomBytes(9).toString("base64url")}` };

async function open(path) {
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  const errors = [];
  w.webContents.on("console-message", (_e, level, msg) => level >= 2 && errors.push(msg));
  for (let i = 0; ; i++) { try { await w.loadURL(SITE + path); break; } catch (e) { if (i >= 3) throw e; await sleep(800); } }
  await sleep(1200);
  w.errors = errors;
  return w;
}
const text = (w) => w.webContents.executeJavaScript("document.body.innerText");
const fill = (w, sel, v) => w.webContents.executeJavaScript(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
const submit = (w) => w.webContents.executeJavaScript("document.querySelector('button[type=submit]').click()");
const until = async (w, re, what, ms = 15000) => { const t = Date.now(); for (;;) { const s = await text(w); if (re.test(s)) return s; if (Date.now() - t > ms) throw new Error(`timeout waiting for ${what}. Page says: ${s.slice(0, 300)}`); await sleep(300); } };

app.on("window-all-closed", () => {});
(async () => {
  await app.whenReady();

  // signup page -> API (CORS/CSP must allow the call)
  let w = await open("/signup");
  await fill(w, "input[type=email]", user.email);
  await fill(w, "input[type=password]", user.password);
  await submit(w);
  await until(w, /inbox|check your email/i, "signup confirmation screen");
  assert.deepEqual(w.errors.filter((e) => /Content Security|CORS|blocked/i.test(e)), []);
  ok("signup form -> API call allowed by CORS/CSP -> 'check your inbox' screen");
  w.destroy();

  // unverified login shows the right guidance
  w = await open("/login");
  await fill(w, "input[type=email]", user.email);
  await fill(w, "input[type=password]", user.password);
  await submit(w);
  await until(w, /verify your email/i, "unverified message");
  assert.ok(/resend/i.test(await text(w)));
  ok("login before verifying -> 'verify your email first' + resend option");
  w.destroy();

  // verify page with a bad code fails gracefully
  w = await open(`/verify?email=${encodeURIComponent(user.email)}&code=000000`);
  await until(w, /invalid|expired|couldn.t/i, "bad-link message");
  ok("verify page with a wrong code shows a clear error");
  w.destroy();

  aws("cognito-idp", "admin-confirm-sign-up", "--user-pool-id", POOL, "--username", user.email);

  // app-handoff login: must show the explicit confirmation step, then redirect to loopback
  const challenge = createHash("sha256").update(randomBytes(32)).digest("base64url");
  const state = randomBytes(24).toString("base64url");
  w = await open(`/login?app=1&challenge=${challenge}&state=${state}&port=53999`);
  await fill(w, "input[type=email]", user.email);
  await fill(w, "input[type=password]", user.password);
  await submit(w);
  const s = await until(w, /Open NotchAI/i, "authorize step");
  assert.ok(/Signed in as/i.test(s)); assert.ok(/this computer/i.test(s));
  ok("app login -> asks to authorize this computer (no silent redirect)");
  w.destroy();

  // tampered params are refused
  w = await open("/login?app=1&challenge=short&state=x&port=80");
  assert.ok(/isn.t valid/i.test(await text(w)));
  ok("tampered app parameters are rejected");
  w.destroy();

  // plain web login
  w = await open("/login");
  await fill(w, "input[type=email]", user.email);
  await fill(w, "input[type=password]", "Wrong-password-9");
  await submit(w);
  await until(w, /incorrect email or password/i, "wrong password message");
  ok("wrong password -> generic 'incorrect email or password'");
  w.destroy();

  aws("cognito-idp", "admin-delete-user", "--user-pool-id", POOL, "--username", user.email);
  console.log("\nSITE E2E PASSED");
})().then(() => app.exit(0), (e) => { console.error("\nFAILED:", e.message); app.exit(1); });
