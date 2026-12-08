import { test, after, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { unzipSync } from "fflate";

/**
 * Wire-level end to end: the desktop's real ShareClient / MailClient talk over HTTP to the real NotchAI server
 * (its request handler, local object store and in-memory tables). Only Google and Microsoft are faked.
 */
const PORT = 20000 + Math.floor(Math.random() * 9000);
const work = mkdtempSync(join(tmpdir(), "notch-e2e-"));
Object.assign(process.env, {
  NOTCH_SERVER_PORT: String(PORT), NOTCH_SERVER_HOST: "127.0.0.1", NOTCH_DEV_AUTH: "1", NOTCH_LOCAL_STORE: join(work, "objects"),
  DATA_TABLE: "", AUDIT_TABLE: "", RATE_LIMIT_TABLE: "", SHARE_TABLE: "", MAIL_TABLE: "", SHARE_BUCKET: "",
  GOOGLE_CLIENT_ID: "g", GOOGLE_CLIENT_SECRET: "s", MS_CLIENT_ID: "m", MS_CLIENT_SECRET: "s", MAIL_TOKEN_KEY: randomBytes(32).toString("base64"),
});
const base = `http://127.0.0.1:${PORT}`;

const { server } = await import("../../server/src/index.js");
const { setMailFetch } = await import("../../server/src/mailproviders.js");
const { config } = await import("../../server/src/config.js");
config.limits.shareapi = [1e6, 1e6];
config.limits.mailapi = [1e6, 1e6];
config.limits.mailsend = [1e6, 1e6];
const { ShareClient } = await import("../src/main/share/client.js");
const { MailClient } = await import("../src/main/share/mailclient.js");
before(() => new Promise<void>((r) => (server.listening ? r() : server.once("listening", () => r()))));
after(() => server.close());

const api = (path: string, init: RequestInit = {}) => fetch(`${base}${path}`, { ...init, headers: { "content-type": "application/json", authorization: "Bearer dev", ...(init.headers as object) } });

const files = new Map<string, { path: string; name: string; size: number; format?: string }>();
const addFile = (name: string, data: Buffer) => {
  const path = join(work, `${files.size}-${name}`);
  writeFileSync(path, data);
  const id = `file-${files.size}`;
  files.set(id, { path, name, size: data.length, format: name.split(".").pop()?.toUpperCase() });
  return id;
};
const urlMap = new Map<string, string>();
const share = new ShareClient({
  api,
  urls: { get: (id) => urlMap.get(id), set: (id, u) => void urlMap.set(id, u), delete: (id) => void urlMap.delete(id) },
  file: (id) => files.get(id),
  tempDir: () => join(work, "tmp"),
  openExternal: async () => {},
});
const never = new AbortController().signal;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(300_000)]);
const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(50_000)]);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const opts = { allowDownload: true, expires: "7d" as const };

test("share a file end to end: upload with progress, open the page, download identical bytes, revoke", async () => {
  const id = addFile("Holiday photo.png", PNG);
  const progress: number[] = [];
  const stages = new Set<string>();
  const out = await share.create({ fileIds: [id], options: opts }, (p) => (stages.add(p.stage), p.percent !== undefined && p.stage === "uploading" && progress.push(p.percent)), never);
  assert.ok(out.ok, JSON.stringify(out));
  assert.deepEqual([...stages], ["preparing", "uploading", "finalizing"]);
  assert.ok(progress.length > 0 && progress.at(-1)! >= 90);
  assert.match(out.url, new RegExp(`^${base}/s/[A-Za-z0-9_-]{22}$`));

  // A visitor with no account opens the link.
  const page = await fetch(out.url);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Holiday photo\.png/);
  assert.match(html, /<img src="\/s\/[^"]+\/preview"/);

  // The image preview and the download both resolve through short-lived storage URLs to the exact bytes.
  const preview = await fetch(`${out.url}/preview`);
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get("content-type"), "image/png");
  assert.equal(sha(Buffer.from(await preview.arrayBuffer())), sha(PNG));
  const dl = await fetch(`${out.url}/download`);
  assert.equal(dl.status, 200);
  assert.match(dl.headers.get("content-disposition")!, /attachment/);
  assert.equal(sha(Buffer.from(await dl.arrayBuffer())), sha(PNG));

  const list = await share.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].downloadCount, 1);
  assert.equal(list[0].url, out.url);

  // The owner's own preview.
  const pv = await share.preview(out.share.id);
  assert.equal(pv.kind, "image");

  await share.revoke(out.share.id);
  assert.equal((await fetch(out.url)).status, 410);
  assert.equal((await fetch(`${out.url}/download`)).status, 410);
});

test("several files become one ZIP; text becomes a page; passwords and limits apply", async () => {
  const a = addFile("report.pdf", PDF);
  const b = addFile("report.pdf", Buffer.concat([Buffer.from("%PDF-"), randomBytes(2000)]));
  const c = addFile("notes.txt", Buffer.from("plain notes"));
  const out = await share.create({ fileIds: [a, b, c], name: "Q3 bundle", options: { ...opts, password: "open sesame", maxDownloads: 1 } }, () => {}, never);
  assert.ok(out.ok, JSON.stringify(out));
  assert.equal(out.share.name, "Q3 bundle.zip");
  assert.equal(out.share.hasPassword, true);

  // Locked until the password is given.
  const gate = await fetch(out.url);
  assert.match(await gate.text(), /This link is protected/);
  const bad = await fetch(`${out.url}/unlock`, { method: "POST", body: "password=wrong", headers: { "content-type": "application/x-www-form-urlencoded" }, redirect: "manual" });
  assert.equal(bad.status, 401);
  const good = await fetch(`${out.url}/unlock`, { method: "POST", body: "password=open%20sesame", headers: { "content-type": "application/x-www-form-urlencoded" }, redirect: "manual" });
  assert.equal(good.status, 303);
  const cookie = good.headers.get("set-cookie")!.split(";")[0];
  const zipRes = await fetch(`${out.url}/download`, { headers: { cookie } });
  assert.equal(zipRes.status, 200);
  const entries = unzipSync(new Uint8Array(await zipRes.arrayBuffer()));
  assert.deepEqual(Object.keys(entries).sort(), ["notes.txt", "report (2).pdf", "report.pdf"]);
  assert.equal(sha(Buffer.from(entries["report.pdf"])), sha(PDF));
  // The one allowed download is used up.
  const second = await fetch(`${out.url}/download`, { headers: { cookie } });
  assert.equal(second.status, 410);

  const text = await share.create({ text: "Meeting at 3pm\nRoom <4>", name: "Meeting", options: { allowDownload: true, expires: "24h" } }, () => {}, never);
  assert.ok(text.ok);
  const html = await (await fetch(text.url)).text();
  assert.match(html, /Meeting at 3pm\nRoom &lt;4&gt;/);
  assert.match(html, /Copy text/);
});

test("changing settings, extending, a fresh link, deleting", async () => {
  const id = addFile("memo.pdf", PDF);
  const out = await share.create({ fileIds: [id], options: { allowDownload: true, expires: "1h" } }, () => {}, never);
  assert.ok(out.ok);
  const upd = await share.update(out.share.id, { allowDownload: false, extendBy: "7d", title: "Board memo" });
  assert.equal(upd.allowDownload, false);
  assert.equal(upd.title, "Board memo");
  assert.ok(upd.expiresAt! > Date.now() + 6 * 86_400_000);
  assert.equal((await fetch(`${out.url}/download`)).status, 404);
  const fresh = await share.newLink(out.share.id);
  assert.notEqual(fresh.url, out.url);
  assert.equal((await fetch(out.url)).status, 404);
  assert.equal((await fetch(fresh.url!)).status, 200);
  await share.remove(out.share.id);
  assert.equal((await fetch(fresh.url!)).status, 410);
  assert.equal(urlMap.has(out.share.id), false);
});

test("problems are reported plainly", async () => {
  const exe = addFile("setup.exe", Buffer.concat([Buffer.from("MZ"), randomBytes(500)]));
  const r1 = await share.create({ fileIds: [exe], options: opts }, () => {}, never);
  assert.ok(!r1.ok);
  assert.match(r1.error, /can't be shared/);
  const fake = addFile("photo.png", Buffer.concat([Buffer.from("MZ"), randomBytes(500)]));
  const r2 = await share.create({ fileIds: [fake], options: opts }, () => {}, never);
  assert.ok(!r2.ok);
  assert.match(r2.error, /Executable/);
  const r3 = await share.create({ fileIds: ["gone"], options: opts }, () => {}, never);
  assert.ok(!r3.ok && /no longer available/.test(r3.error));
  const ac = new AbortController();
  ac.abort();
  const r4 = await share.create({ fileIds: [addFile("x.pdf", PDF)], options: opts }, () => {}, ac.signal);
  assert.ok(!r4.ok && r4.error === "Cancelled.");
  // Offline
  const offline = new ShareClient({ ...({} as any), api: async () => { throw new TypeError("fetch failed"); }, urls: { get: () => undefined, set() {}, delete() {} }, file: () => undefined, tempDir: () => work, openExternal: async () => {} });
  await assert.rejects(() => offline.list(), /Can't reach NotchAI/);
});

// ---------- mail ----------

const jwt = (email: string) => `x.${Buffer.from(JSON.stringify({ email })).toString("base64url")}.y`;
let gmailBodies: Buffer[] = [];
setMailFetch((async (input: any, init: any = {}) => {
  const url = String(input);
  const reply = (s: number, d: unknown) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json" } });
  if (url.includes("googleapis.com/token")) {
    const body = Object.fromEntries(init.body as URLSearchParams);
    return body.grant_type === "refresh_token" ? reply(200, { access_token: "ga" }) : reply(200, { access_token: "ga", refresh_token: "gr", id_token: jwt("harsh@gmail.com") });
  }
  if (url.includes("gmail.googleapis.com")) {
    gmailBodies.push(Buffer.from(init.body));
    return reply(200, { id: "gm-77" });
  }
  return reply(404, {});
}) as typeof fetch);

const opened: string[] = [];
const mail = new MailClient({
  api,
  file: (id) => files.get(id),
  openExternal: async (url) => {
    opened.push(url);
    // The "browser": the user approves on Google's page and Google redirects back to our callback.
    const u = new URL(url);
    queueMicrotask(async () => {
      await fetch(`${base}/oauth/callback/google?code=ok&state=${u.searchParams.get("state")}`);
    });
  },
  complete: async (task, text, instruction) =>
    task === "email-compose" ? `Subject: Invoice for your review\n\nHi,\n\nPlease find the attached invoice.\n\nBest regards,` : `Subject: ${text.split("\n")[0].replace("Subject: ", "")}\n\nREWRITTEN (${instruction.slice(0, 20)}): ${text.split("\n\n").slice(1).join("\n\n")}`,
});

test("NotchMail: connect through the provider page, send with attachments, never twice, history", async () => {
  let info = await mail.info();
  assert.deepEqual(info.providers, { google: true, microsoft: true });
  assert.equal(info.accounts.length, 0);

  const events: string[] = [];
  await mail.connect("google", (e) => events.push(e.status), never);
  assert.deepEqual(events, ["pending", "done"]);
  assert.equal(new URL(opened[0]).hostname, "accounts.google.com");
  info = await mail.info();
  assert.equal(info.accounts[0].email, "harsh@gmail.com");
  assert.equal(info.accounts[0].isDefault, true);

  const inv = addFile("Invoice-March_2024.pdf", PDF);
  const cv = addFile("resume.pdf", Buffer.concat([Buffer.from("%PDF-"), randomBytes(1000)]));
  const req = { accountId: info.accounts[0].id, to: ["bob@example.com"], cc: [], bcc: [], subject: "Invoice", text: "Hi Bob", format: "text" as const, fileIds: [inv, cv], requestId: "click-0001-abcdef" };
  const stages: string[] = [];
  const out = await mail.send(req, (p) => stages.push(p.stage), never);
  assert.ok(out.ok, JSON.stringify(out));
  assert.equal(out.providerMessageId, "gm-77");
  assert.match(out.note, /can't be confirmed/);
  assert.ok(stages.includes("attachments") && stages.includes("sending"));
  assert.equal(gmailBodies.length, 1);
  const mime = gmailBodies[0].toString("utf8");
  assert.match(mime, /filename="Invoice-March_2024\.pdf"/);
  assert.ok(mime.includes(PDF.toString("base64").slice(0, 200).replace(/(.{76})/g, "$1\r\n").split("\r\n")[0]), "attachment bytes are in the message");

  // The same click again does not send again.
  const again = await mail.send(req, () => {}, never);
  assert.ok(again.ok && again.duplicate);
  assert.equal(gmailBodies.length, 1);

  const hist = await mail.history();
  assert.equal(hist.length, 1);
  assert.deepEqual(hist[0].attachments.map((a) => a.name), ["Invoice-March_2024.pdf", "resume.pdf"]);

  // Too many bytes for the provider → a clear code the UI can answer with "send a link instead".
  const big = addFile("big.zip", Buffer.concat([Buffer.from("PK"), Buffer.alloc(9 * 1024 * 1024, 1)]));
  const bigs = [big, addFile("big2.zip", Buffer.concat([Buffer.from("PK"), Buffer.alloc(9 * 1024 * 1024, 1)])), addFile("big3.zip", Buffer.concat([Buffer.from("PK"), Buffer.alloc(9 * 1024 * 1024, 1)]))];
  const tooBig = await mail.send({ ...req, requestId: "click-0002-abcdef", fileIds: bigs }, () => {}, never);
  assert.ok(!tooBig.ok);
  assert.equal(tooBig.code, "attachment_too_large");
  assert.equal(gmailBodies.length, 1);

  // Invalid recipient is caught by the server too.
  const bad = await mail.send({ ...req, requestId: "click-0003-abcdef", to: ["nope"], fileIds: [] }, () => {}, never);
  assert.ok(!bad.ok && bad.code === "invalid_recipient");

  await mail.disconnect(info.accounts[0].id);
  assert.equal((await mail.info()).accounts.length, 0);
});

test("NotchMail AI assistant drafts and rewrites, but never sends", async () => {
  const drafted = await mail.assist({ action: "compose", draft: { subject: "", body: "" }, files: [{ name: "Invoice.pdf" }] }, never);
  assert.equal(drafted.subject, "Invoice for your review");
  assert.match(drafted.body, /attached invoice/);
  const shorter = await mail.assist({ action: "shorter", draft: { subject: "Hello", body: "A long message here" }, files: [] }, never);
  assert.equal(shorter.subject, "Hello");
  assert.match(shorter.body, /REWRITTEN/);
  await assert.rejects(() => mail.assist({ action: "grammar", draft: { subject: "x", body: "  " }, files: [] }, never), /Write a message first/);
  assert.equal(gmailBodies.length, 1, "assisting never sends anything");
});
