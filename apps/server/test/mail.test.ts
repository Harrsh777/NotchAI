import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

Object.assign(process.env, {
  NOTCH_DEV_AUTH: "1",
  DATA_TABLE: "", AUDIT_TABLE: "", RATE_LIMIT_TABLE: "", SHARE_TABLE: "", MAIL_TABLE: "", SHARE_BUCKET: "",
  GOOGLE_CLIENT_ID: "g-client", GOOGLE_CLIENT_SECRET: "g-secret",
  MS_CLIENT_ID: "m-client", MS_CLIENT_SECRET: "m-secret",
  MAIL_TOKEN_KEY: randomBytes(32).toString("base64"),
});

const { config } = await import("../src/config.js");
config.limits.mailapi = [100000, 1e6];
config.limits.mailsend = [100000, 1e6];
config.limits.mailconn = [100000, 1e6];
const { makeHarness } = await import("./helpers.js");
const { resetMemoryTables, mailTable } = await import("../src/kv.js");
const { setMailFetch } = await import("../src/mailproviders.js");
const { seal, open } = await import("../src/cryptobox.js");
const { buildMime, encodeHeaderText, textToHtml } = await import("../src/mime.js");
const h = await makeHarness();
after(() => h.close());
beforeEach(() => {
  resetMemoryTables();
  net.reset();
});

// ---------- a fake Google + Microsoft ----------

const jwt = (email: string) => `x.${Buffer.from(JSON.stringify({ email })).toString("base64url")}.y`;
interface Req { url: string; method: string; headers: Record<string, string>; body: any }
const net = {
  calls: [] as Req[],
  revokeRefresh: false, // simulate the user removing access in their Google/Microsoft account
  gmailStatus: 200,
  gmailBody: undefined as any,
  graphFailAt: "" as string,
  nextEmail: { google: "harsh@gmail.com", microsoft: "harsh@company.com" } as Record<string, string>,
  reset() {
    this.calls = [];
    this.revokeRefresh = false;
    this.gmailStatus = 200;
    this.gmailBody = undefined;
    this.graphFailAt = "";
    this.nextEmail = { google: "harsh@gmail.com", microsoft: "harsh@company.com" };
  },
};
const reply = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

setMailFetch((async (input: any, init: any = {}) => {
  const url = String(input);
  const headers = Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
  const body = init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : init.body instanceof Uint8Array ? Buffer.from(init.body) : init.body ? (headers["content-type"]?.includes("json") ? JSON.parse(init.body) : init.body) : undefined;
  net.calls.push({ url, method: init.method ?? "GET", headers, body });
  const prov = url.includes("googleapis.com/token") ? "google" : url.includes("microsoftonline.com") ? "microsoft" : "";
  if (prov && url.endsWith("/token")) {
    if (body.grant_type === "refresh_token") return net.revokeRefresh ? reply(400, { error: "invalid_grant" }) : reply(200, { access_token: `${prov}-access`, ...(prov === "microsoft" ? { refresh_token: "ms-refresh-2" } : {}) });
    if (body.code === "bad") return reply(400, { error: "invalid_grant" });
    return reply(200, { access_token: `${prov}-access`, refresh_token: `${prov}-refresh-1`, id_token: jwt(net.nextEmail[prov]), scope: "x" });
  }
  if (url.includes("oauth2.googleapis.com/revoke")) return reply(200, {});
  if (url.includes("gmail.googleapis.com")) return net.gmailStatus === 200 ? reply(200, { id: "gmail-msg-1", threadId: "t1" }) : reply(net.gmailStatus, net.gmailBody ?? { error: { message: "nope" } });
  if (url.includes("graph.microsoft.com")) {
    const step = url.endsWith("/me/messages") ? "draft" : url.includes("createUploadSession") ? "session" : url.endsWith("/attachments") ? "attach" : url.endsWith("/send") ? "send" : "other";
    if (net.graphFailAt === step) return reply(400, { error: { code: "ErrorInvalidRecipients", message: "bad recipient" } });
    if (step === "draft") return reply(201, { id: "AAMk-draft-1" });
    if (step === "attach") return reply(201, { id: "att1" });
    if (step === "session") return reply(200, { uploadUrl: "https://upload.graph.test/session/1" });
    if (step === "send") return new Response(null, { status: 202 });
    return new Response(null, { status: 204 });
  }
  if (url.startsWith("https://upload.graph.test/")) return reply(200, {});
  return reply(404, {});
}) as typeof fetch);

async function connect(provider: "google" | "microsoft", email?: string) {
  if (email) net.nextEmail[provider] = email;
  const start = await h.call("POST", "/v1/mail/connect", { body: { provider } });
  assert.equal(start.status, 200, start.text);
  const state = start.json.state as string;
  const cb = await h.call("GET", `/oauth/callback/${provider}`, { auth: null, query: { code: "good-code", state } });
  assert.equal(cb.status, 200, cb.text);
  const st = await h.call("GET", `/v1/mail/connect/${state}`);
  assert.equal(st.json.status, "done");
  return { account: st.json.account, start: start.json };
}

async function attach(name: string, data: Buffer) {
  const r = await h.call("POST", "/v1/mail/attachments", { body: { name, size: data.length, mime: "application/pdf" } });
  assert.equal(r.status, 200, r.text);
  assert.equal(await h.upload(r.json.upload, data), 200);
  return r.json.id as string;
}

let seq = 0;
const send = (extra: Record<string, unknown>) => h.call("POST", "/v1/mail/send", { body: { requestId: `req-${Date.now()}-${seq++}-abcdef`, subject: "Hello", text: "Hi there", to: ["bob@example.com"], ...extra } });
const PDF = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(4000, 66)]);

// ---------- pieces ----------

test("refresh tokens are encrypted and bound to their owner", async () => {
  const sealed = await seal("1//refresh-token", "user-a#acct1");
  assert.ok(!sealed.includes("refresh-token"));
  assert.equal(await open(sealed, "user-a#acct1"), "1//refresh-token");
  await assert.rejects(open(sealed, "user-b#acct1")); // copied into another user's record
  await assert.rejects(open(sealed.slice(0, -4) + "AAAA", "user-a#acct1")); // tampered
});

test("MIME: unicode subjects, attachments and header injection", () => {
  const data = Buffer.from("hello attachment");
  const raw = buildMime({ from: "a@x.com", to: ["b@y.com"], cc: ["c@y.com"], subject: "Résumé — 履歴書\r\nBcc: evil@x.com", text: "Body ✓", attachments: [{ name: "Résumé 履歴.pdf", mime: "application/pdf", data }] }).toString("utf8");
  assert.doesNotMatch(raw, /\r\nBcc: evil/);
  assert.match(raw, /Subject: =\?UTF-8\?B\?/);
  assert.match(raw, /Content-Type: multipart\/mixed; boundary=/);
  assert.match(raw, /filename\*=UTF-8''R%C3%A9sum%C3%A9%20%E5%B1%A5%E6%AD%B4\.pdf/);
  assert.match(raw, new RegExp(data.toString("base64")));
  for (const word of encodeHeaderText("é".repeat(60)).split("\r\n ")) assert.ok(word.length <= 75, "encoded words stay within 75 chars");
  const html = textToHtml("See https://share.example.com/s/abc123. Thanks <b>");
  assert.match(html, /<a href="https:\/\/share\.example\.com\/s\/abc123">/);
  assert.match(html, /&lt;b&gt;/);
});

// ---------- connecting ----------

test("connect Google: PKCE state, no password, only the send scope", async () => {
  const { start, account } = await connect("google");
  const url = new URL(start.authUrl);
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.equal(url.searchParams.get("redirect_uri"), "https://share.test/oauth/callback/google");
  const scopes = url.searchParams.get("scope")!.split(" ");
  assert.ok(scopes.includes("https://www.googleapis.com/auth/gmail.send"));
  assert.ok(!scopes.some((s) => /gmail\.(readonly|modify|compose)|mail\.google\.com/.test(s)), "no read permissions requested");
  assert.equal(account.email, "harsh@gmail.com");
  assert.equal(account.isDefault, true);
  // The token exchange carried the PKCE verifier and the client secret stays server-side.
  const ex = net.calls.find((c) => c.url.includes("/token"))!;
  assert.equal(ex.body.grant_type, "authorization_code");
  assert.ok(ex.body.code_verifier);
  // Stored encrypted.
  const stored = (await mailTable().query("U#dev-user", "ACCT#"))[0];
  assert.match(stored.refreshToken, /^l1:/);
  assert.ok(!JSON.stringify(stored).includes("google-refresh-1"));
});

test("connect Microsoft with Mail.Send; several accounts; default; disconnect", async () => {
  const g = await connect("google");
  const m = await connect("microsoft");
  const url = new URL(m.start.authUrl);
  assert.match(url.pathname, /\/oauth2\/v2\.0\/authorize$/);
  assert.ok(url.searchParams.get("scope")!.includes("Mail.Send"));
  assert.ok(url.searchParams.get("scope")!.includes("offline_access"));
  const g2 = await connect("google", "harsh@gmail.com"); // reconnecting the same mailbox updates it, not duplicates
  assert.equal(g2.account.id, g.account.id);
  net.nextEmail.google = "other@gmail.com";
  await connect("google");

  let list = (await h.call("GET", "/v1/mail/accounts")).json;
  assert.equal(list.accounts.length, 3);
  assert.deepEqual(list.providers, { google: true, microsoft: true });
  assert.equal(list.accounts.filter((a: any) => a.isDefault).length, 1);
  assert.equal(list.accounts.find((a: any) => a.isDefault).id, g.account.id);

  await h.call("POST", `/v1/mail/accounts/${m.account.id}/default`);
  list = (await h.call("GET", "/v1/mail/accounts")).json;
  assert.equal(list.accounts.find((a: any) => a.isDefault).email, "harsh@company.com");

  assert.equal((await h.call("DELETE", `/v1/mail/accounts/${m.account.id}`)).status, 200);
  list = (await h.call("GET", "/v1/mail/accounts")).json;
  assert.equal(list.accounts.length, 2);
  assert.ok(!list.accounts.some((a: any) => a.email === "harsh@company.com"));
  assert.ok(net.calls.some((c) => c.url.includes("/revoke")) === false, "only the Google account revokes remotely");
  await h.call("DELETE", `/v1/mail/accounts/${g.account.id}`);
  assert.ok(net.calls.some((c) => c.url.includes("oauth2.googleapis.com/revoke")), "Google token revoked on disconnect");
});

test("OAuth callback rejects replays, wrong providers, cancelled consent and bad codes", async () => {
  const start = await h.call("POST", "/v1/mail/connect", { body: { provider: "google" } });
  const state = start.json.state;
  assert.equal((await h.call("GET", "/oauth/callback/microsoft", { auth: null, query: { code: "x", state } })).status, 400);
  assert.equal((await h.call("GET", "/oauth/callback/google", { auth: null, query: { code: "x", state: "nope" } })).status, 400);
  assert.equal((await h.call("GET", "/oauth/callback/google", { auth: null, query: { code: "bad", state } })).status, 400);
  // A used state can't be replayed.
  assert.equal((await h.call("GET", "/oauth/callback/google", { auth: null, query: { code: "good-code", state } })).status, 400);

  const second = await h.call("POST", "/v1/mail/connect", { body: { provider: "google" } });
  const denied = await h.call("GET", "/oauth/callback/google", { auth: null, query: { error: "access_denied", state: second.json.state } });
  assert.equal(denied.status, 400);
  assert.match(denied.text, /cancelled/);
  assert.equal((await h.call("GET", `/v1/mail/connect/${second.json.state}`)).json.status, "error");
});

test("another user can't poll or use someone else's connection", async () => {
  const { account, start } = await connect("google");
  const { sendMail } = await import("../src/mail.js");
  await assert.rejects(() => sendMail("mallory", { requestId: "abcdefgh12", accountId: account.id, to: ["a@b.co"], subject: "x", text: "y" }, { ip: "1" }), (e: any) => e.status === 404);
  const { connectStatus, disconnect } = await import("../src/mail.js");
  await assert.rejects(() => connectStatus("mallory", start.state));
  await assert.rejects(() => disconnect("mallory", account.id));
});

// ---------- sending ----------

test("send plain text through the Gmail API and record it", async () => {
  const { account } = await connect("google");
  const r = await send({ accountId: account.id });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.status, "submitted");
  assert.equal(r.json.providerMessageId, "gmail-msg-1");
  assert.match(r.json.note, /can't be confirmed/);
  const call = net.calls.find((c) => c.url.includes("gmail.googleapis.com"))!;
  assert.equal(call.headers.authorization, "Bearer google-access");
  assert.equal(call.headers["content-type"], "message/rfc822");
  const mime = (call.body as Buffer).toString("utf8");
  assert.match(mime, /From: harsh@gmail\.com/);
  assert.match(mime, /To: bob@example\.com/);
  const text = Buffer.from(mime.split("\r\n\r\n")[1].replace(/\r\n/g, ""), "base64").toString();
  assert.equal(text, "Hi there");
  const hist = (await h.call("GET", "/v1/mail/history")).json.history;
  assert.equal(hist.length, 1);
  assert.deepEqual([hist[0].status, hist[0].subject, hist[0].from, hist[0].providerMessageId], ["submitted", "Hello", "harsh@gmail.com", "gmail-msg-1"]);
  assert.ok(!JSON.stringify(hist).includes("Hi there"), "message content is not kept");
});

test("send HTML and multiple attachments via Gmail", async () => {
  const { account } = await connect("google");
  const a1 = await attach("Invoice.pdf", PDF);
  const a2 = await attach("Résumé.pdf", Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(900, 1)]));
  const r = await send({ accountId: account.id, format: "html", text: "See https://share.test/s/abc", attachments: [a1, a2], cc: ["c@example.com"], bcc: ["d@example.com"] });
  assert.equal(r.status, 200, r.text);
  const mime = (net.calls.find((c) => c.url.includes("gmail"))!.body as Buffer).toString("utf8");
  assert.match(mime, /multipart\/mixed/);
  assert.match(mime, /multipart\/alternative/);
  assert.match(mime, /text\/html/);
  assert.match(mime, /Cc: c@example\.com/);
  assert.match(mime, /Bcc: d@example\.com/);
  assert.match(mime, /filename="Invoice\.pdf"/);
  assert.match(mime, /filename\*=UTF-8''R%C3%A9sum%C3%A9\.pdf/);
  assert.match(mime, new RegExp(PDF.toString("base64").slice(0, 60)));
  const hist = (await h.call("GET", "/v1/mail/history")).json.history[0];
  assert.deepEqual(hist.attachments.map((a: any) => a.name), ["Invoice.pdf", "Résumé.pdf"]);
  // Staged copies are gone after sending.
  assert.equal((await mailTable().query("U#dev-user", "ATT#")).length, 0);
});

test("send through Microsoft Graph: draft, attachments (small and large), send", async () => {
  const { account } = await connect("microsoft");
  const small = await attach("note.pdf", PDF);
  const big = Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(3.5 * 1024 * 1024, 2)]);
  const large = await attach("large.pdf", big);
  const r = await send({ accountId: account.id, attachments: [small, large] });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.provider, "microsoft");
  const graph = net.calls.filter((c) => c.url.includes("graph.microsoft.com") || c.url.includes("upload.graph.test"));
  const steps = graph.map((c) => `${c.method} ${c.url.replace("https://graph.microsoft.com/v1.0", "").replace(/AAMk-draft-1/, "ID")}`);
  assert.deepEqual(steps.slice(0, 3), ["POST /me/messages", "POST /me/messages/ID/attachments", "POST /me/messages/ID/attachments/createUploadSession"]);
  assert.equal(steps.filter((s) => s.startsWith("PUT https://upload.graph.test")).length, 2, "3.5 MB goes up in 2 chunks");
  assert.equal(steps.at(-1), "POST /me/messages/ID/send");
  const chunkCalls = graph.filter((c) => c.method === "PUT");
  assert.equal(chunkCalls[0].headers["content-range"], `bytes 0-3276799/${big.length}`);
  assert.equal(chunkCalls[0].headers.authorization, undefined, "the pre-authorised upload URL doesn't get our bearer token");
  const draft = graph[0].body;
  assert.deepEqual([draft.subject, draft.body.contentType, draft.toRecipients[0].emailAddress.address], ["Hello", "Text", "bob@example.com"]);
  // Microsoft rotates refresh tokens; the new one is stored.
  const stored = await mailTable().query("U#dev-user", "ACCT#");
  assert.equal(await open(stored[0].refreshToken, `dev-user#${stored[0].id}`), "ms-refresh-2");
});

test("provider errors are reported accurately, and nothing is recorded as sent", async () => {
  const { account } = await connect("google");
  net.gmailStatus = 400;
  net.gmailBody = { error: { message: "Invalid To header", errors: [{ reason: "invalidArgument" }] } };
  let r = await send({ accountId: account.id });
  assert.equal(r.status, 400);
  assert.equal(r.json.code, "invalid_recipient");
  net.gmailStatus = 429;
  net.gmailBody = { error: { errors: [{ reason: "rateLimitExceeded" }] } };
  r = await send({ accountId: account.id });
  assert.equal(r.json.code, "rate_limited");
  net.gmailStatus = 503;
  net.gmailBody = undefined;
  r = await send({ accountId: account.id });
  assert.equal(r.json.code, "provider_unavailable");
  const hist = (await h.call("GET", "/v1/mail/history")).json.history;
  assert.equal(hist.length, 3);
  assert.ok(hist.every((x: any) => x.status === "failed"));
  assert.ok(hist.every((x: any) => x.providerMessageId === null));
});

test("expired OAuth access marks the account for reconnection", async () => {
  const { account } = await connect("google");
  net.revokeRefresh = true;
  const r = await send({ accountId: account.id });
  assert.equal(r.status, 401);
  assert.equal(r.json.code, "auth_expired");
  assert.equal((await h.call("GET", "/v1/mail/accounts")).json.accounts[0].status, "reauth");
  net.revokeRefresh = false;
  assert.equal((await send({ accountId: account.id })).json.code, "auth_expired", "stays blocked until reconnected");
  await connect("google", "harsh@gmail.com");
  assert.equal((await send({ accountId: account.id })).status, 200);
});

test("validation: recipients, empty emails, attachment size, blocked types", async () => {
  const { account } = await connect("google");
  const bad = await send({ accountId: account.id, to: ["not-an-email"] });
  assert.equal(bad.json.code, "invalid_recipient");
  assert.equal((await send({ accountId: account.id, to: [] })).json.code, "invalid_recipient");
  assert.equal((await send({ accountId: account.id, to: ["a@b.co\r\nBcc: x@y.co"] })).json.code, "invalid_recipient");
  assert.equal((await send({ accountId: account.id, subject: "", text: "" })).status, 400);
  assert.equal((await h.call("POST", "/v1/mail/attachments", { body: { name: "setup.exe", size: 100 } })).status, 400);
  const huge = await h.call("POST", "/v1/mail/attachments", { body: { name: "movie.mp4", size: 30 * 1024 * 1024 } });
  assert.equal(huge.status, 413);
  assert.match(huge.json.error, /NotchShare link/);
  // Several files that are each allowed but together exceed the provider's limit.
  const ids: string[] = [];
  for (let i = 0; i < 3; i++) {
    const r = await h.call("POST", "/v1/mail/attachments", { body: { name: `part${i}.zip`, size: 9 * 1024 * 1024 } });
    ids.push(r.json.id);
    const zip = Buffer.concat([Buffer.from("PK"), Buffer.alloc(9 * 1024 * 1024 - 2, 3)]);
    await h.upload(r.json.upload, zip);
  }
  const tooBig = await send({ accountId: account.id, attachments: ids });
  assert.equal(tooBig.status, 413);
  assert.equal(tooBig.json.code, "attachment_too_large");
  assert.equal(net.calls.filter((c) => c.url.includes("gmail.googleapis")).length, 0, "nothing was sent");
  // An executable renamed to .pdf is stopped too.
  const exeId = await attach("report.pdf", Buffer.concat([Buffer.from("MZ"), Buffer.alloc(500)]));
  const exe = await send({ accountId: account.id, attachments: [exeId] });
  assert.match(exe.json.error, /executable/);
});

test("the same request id never sends twice", async () => {
  const { account } = await connect("google");
  const body = { requestId: "once-only-12345", accountId: account.id, subject: "Hi", text: "x", to: ["bob@example.com"] };
  const first = await h.call("POST", "/v1/mail/send", { body });
  assert.equal(first.status, 200);
  const again = await h.call("POST", "/v1/mail/send", { body });
  assert.equal(again.status, 200);
  assert.equal(again.json.duplicate, true);
  assert.equal(again.json.providerMessageId, first.json.providerMessageId);
  assert.equal(net.calls.filter((c) => c.url.includes("gmail.googleapis")).length, 1);
  // A double-click while the first request is still in flight.
  const { account: a2 } = await connect("google", "second@gmail.com");
  const race = await Promise.all(Array.from({ length: 4 }, () => h.call("POST", "/v1/mail/send", { body: { ...body, requestId: "race-request-1234", accountId: a2.id } })));
  assert.equal(net.calls.filter((c) => c.url.includes("gmail.googleapis")).length, 2, "one more send, not four");
  assert.ok(race.every((r) => r.status === 200 || r.status === 409));
  // A failed attempt can be retried with the same id.
  net.gmailStatus = 503;
  const retryBody = { ...body, requestId: "retry-after-fail-1" };
  assert.equal((await h.call("POST", "/v1/mail/send", { body: retryBody })).status, 503);
  net.gmailStatus = 200;
  assert.equal((await h.call("POST", "/v1/mail/send", { body: retryBody })).status, 200);
});

test("history can be cleared and is private", async () => {
  const { account } = await connect("google");
  await send({ accountId: account.id });
  const { history } = await import("../src/mail.js");
  assert.deepEqual(await history("mallory"), []);
  await h.call("DELETE", "/v1/mail/history");
  assert.equal((await h.call("GET", "/v1/mail/history")).json.history.length, 0);
  assert.equal((await h.call("GET", "/v1/mail/history", { auth: null })).status, 401);
});

test("unconfigured providers say so instead of pretending", async () => {
  config.mail.microsoft.clientId = "";
  const r = await h.call("POST", "/v1/mail/connect", { body: { provider: "microsoft" } });
  assert.equal(r.status, 503);
  assert.match(r.json.error, /isn't set up/);
  assert.equal((await h.call("GET", "/v1/mail/accounts")).json.providers.microsoft, false);
  config.mail.microsoft.clientId = "m-client";
});
