import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

Object.assign(process.env, { NOTCH_DEV_AUTH: "1", DATA_TABLE: "", AUDIT_TABLE: "", RATE_LIMIT_TABLE: "", SHARE_TABLE: "", MAIL_TABLE: "", SHARE_BUCKET: "" });

const { config } = await import("../src/config.js");
// The suite makes far more owner calls per minute than a person would.
config.limits.shareapi = [100000, 1000000];
config.limits.sharecreate = [100000, 1000000];
config.limits.sharereport = [100000, 1000000];
const { makeHarness } = await import("./helpers.js");
const { resetMemoryTables, shareTable } = await import("../src/kv.js");
const { sweep } = await import("../src/cleanup.js");
const { hashToken } = await import("../src/share.js");
const h = await makeHarness();
after(() => h.close());
beforeEach(() => resetMemoryTables());

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 7)]);
const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(300, 65)]);
const tokenOf = (url: string) => url.split("/s/")[1];
const pathOf = (url: string) => new URL(url).pathname;

/** The whole desktop flow: announce → upload to the signed URL → complete. */
async function share(file: { name: string; data: Buffer }, settings: Record<string, unknown> = {}, auth = "dev") {
  const created = await h.call("POST", "/v1/share", { auth, body: { kind: "file", name: file.name, size: file.data.length, checksum: createHash("sha256").update(file.data).digest("hex"), settings } });
  assert.equal(created.status, 200, created.text);
  assert.equal(await h.upload(created.json.upload, file.data), 200);
  const done = await h.call("POST", `/v1/share/${created.json.share.id}/complete`, { auth });
  assert.equal(done.status, 200, done.text);
  return { id: done.json.share.id as string, url: done.json.url as string, summary: done.json.share };
}

test("a file becomes a public link with a random token, and the page shows it", async () => {
  const s = await share({ name: "Invoice March.pdf", data: PDF }, { expires: "24h" });
  assert.match(s.url, /^https:\/\/share\.test\/s\/[A-Za-z0-9_-]{11}$/);
  assert.equal(s.summary.status, "active");
  assert.equal(s.summary.preview, "pdf");
  // The owner's view and the public link never reveal storage keys.
  assert.doesNotMatch(JSON.stringify(s.summary), /share\/[A-Za-z0-9_-]{20,}/);

  const page = await h.call("GET", pathOf(s.url), { auth: null });
  assert.equal(page.status, 200);
  assert.match(page.text, /Invoice March\.pdf/);
  assert.match(page.text, /Download/);
  assert.match(page.text, /<iframe/); // embedded PDF preview
  assert.match(page.headers["content-security-policy"], /frame-ancestors 'none'/);
  assert.equal(page.headers["cache-control"], "no-store");
  assert.doesNotMatch(page.text, /amazonaws\.com\/share|X-Amz|127\.0\.0\.1:\d+\/_dev/); // no storage URL in the page
});

test("only the hash of the token is stored", async () => {
  const s = await share({ name: "a.png", data: PNG });
  const token = tokenOf(s.url);
  assert.ok(await shareTable().get(`T#${hashToken(token)}`, "T"));
  assert.equal(await shareTable().get(`T#${token}`, "T"), null);
  const rows = JSON.stringify(await shareTable().query("U#dev-user"));
  assert.ok(!rows.includes(token), "raw token must not be stored");
});

test("download goes through a short-lived signed URL and is counted", async () => {
  const s = await share({ name: "photo.png", data: PNG });
  const res = await h.call("GET", `${pathOf(s.url)}/download`, { auth: null });
  assert.equal(res.status, 302);
  const got = await h.fetchRedirect(res);
  assert.equal(got.status, 200);
  assert.ok(got.bytes.equals(PNG), "downloaded bytes are identical");
  assert.match(String(got.headers.get("content-disposition")), /attachment; filename="photo\.png"/);
  const list = await h.call("GET", "/v1/share");
  assert.equal(list.json.shares[0].downloadCount, 1);
});

test("view-only links have no download", async () => {
  const s = await share({ name: "photo.png", data: PNG }, { allowDownload: false });
  const page = await h.call("GET", pathOf(s.url), { auth: null });
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.text, /href="[^"]*\/download"/);
  assert.match(page.text, /Downloads are turned off/);
  assert.equal((await h.call("GET", `${pathOf(s.url)}/download`, { auth: null })).status, 404);
  // The inline preview still works.
  assert.equal((await h.call("GET", `${pathOf(s.url)}/preview`, { auth: null })).status, 302);
});

test("password protection gates the page, preview and download", async () => {
  const s = await share({ name: "secret.pdf", data: PDF }, { password: "correct horse" });
  const p = pathOf(s.url);
  const gate = await h.call("GET", p, { auth: null });
  assert.match(gate.text, /This link is protected/);
  assert.doesNotMatch(gate.text, /secret\.pdf/);
  assert.equal((await h.call("GET", `${p}/preview`, { auth: null })).status, 404);
  assert.equal((await h.call("GET", `${p}/download`, { auth: null })).status, 404);

  const wrong = await h.call("POST", `${p}/unlock`, { auth: null, raw: "password=nope", headers: { "content-type": "application/x-www-form-urlencoded" } });
  assert.equal(wrong.status, 401);
  assert.match(wrong.text, /isn't right/);

  const ok = await h.call("POST", `${p}/unlock`, { auth: null, raw: "password=correct%20horse" });
  assert.equal(ok.status, 303);
  const cookie = ok.headers["set-cookie"].split(";")[0];
  assert.match(ok.headers["set-cookie"], /HttpOnly/);
  const page = await h.call("GET", p, { auth: null, headers: { cookie } });
  assert.match(page.text, /secret\.pdf/);
  assert.equal((await h.call("GET", `${p}/download`, { auth: null, headers: { cookie } })).status, 302);
  // A forged cookie doesn't work.
  assert.match((await h.call("GET", p, { auth: null, headers: { cookie: cookie.replace(/=.*/, "=9999999999999.AAAA") } })).text, /protected/);
});

test("password guessing is rate limited", async () => {
  const s = await share({ name: "secret.pdf", data: PDF }, { password: "hunter2hunter2" });
  const p = pathOf(s.url);
  let last = 0;
  for (let i = 0; i < 9; i++) last = (await h.call("POST", `${p}/unlock`, { auth: null, raw: `password=guess${i}`, ip: "198.51.100.9" })).status;
  assert.equal(last, 429);
});

test("an expired link shows a proper error page and the sweeper retires it", async () => {
  const s = await share({ name: "photo.png", data: PNG }, { expires: "1h" });
  const link = (await shareTable().query("U#dev-user", "LINK#"))[0];
  await shareTable().update(link.pk, link.sk, { set: { expiresAt: Date.now() - 1000 } });
  const page = await h.call("GET", pathOf(s.url), { auth: null });
  assert.equal(page.status, 410);
  assert.match(page.text, /This link has expired/);
  assert.equal((await h.call("GET", `${pathOf(s.url)}/download`, { auth: null })).status, 410);

  // The worker marks it expired and keeps the file for a grace period.
  await shareTable().update(link.pk, link.sk, { set: { gsi1pk: "DUE", gsi1sk: "0".padStart(15, "0") + "#x" } });
  const r1 = await sweep();
  assert.equal(r1.expiredLinks, 1);
  const file = (await shareTable().query("U#dev-user", "FILE#"))[0];
  assert.equal(file.status, "expired");
  assert.ok(await h.store.head(file.storageKey), "object kept during the grace period");

  // After the grace period the object is deleted.
  const r2 = await sweep(Date.now() + 48 * 3_600_000);
  assert.equal(r2.objectsDeleted, 1);
  assert.equal(await h.store.head(file.storageKey), null);
  const list = await h.call("GET", "/v1/share");
  assert.equal(list.json.shares[0].status, "deleted");
});

test("extending an expired link brings it back", async () => {
  const s = await share({ name: "photo.png", data: PNG }, { expires: "1h" });
  const link = (await shareTable().query("U#dev-user", "LINK#"))[0];
  await shareTable().update(link.pk, link.sk, { set: { expiresAt: Date.now() - 1000 } });
  assert.equal((await h.call("GET", pathOf(s.url), { auth: null })).status, 410);
  const ext = await h.call("PATCH", `/v1/share/${s.id}`, { body: { extendBy: "7d" } });
  assert.equal(ext.status, 200, ext.text);
  assert.equal(ext.json.share.status, "active");
  assert.ok(ext.json.share.expiresAt > Date.now() + 6 * 86_400_000);
  assert.equal((await h.call("GET", pathOf(s.url), { auth: null })).status, 200);
});

test("revoking blocks everything at once, including preview and download URLs", async () => {
  const s = await share({ name: "photo.png", data: PNG });
  const p = pathOf(s.url);
  assert.equal((await h.call("GET", `${p}/preview`, { auth: null })).status, 302);
  const rev = await h.call("POST", `/v1/share/${s.id}/revoke`);
  assert.equal(rev.json.share.status, "revoked");
  for (const sub of ["", "/preview", "/download"]) {
    const r = await h.call("GET", p + sub, { auth: null });
    assert.equal(r.status, 410, sub);
    assert.match(r.text, /turned off/);
  }
  // A revoked link can't be extended; the owner has to create a new one.
  assert.equal((await h.call("PATCH", `/v1/share/${s.id}`, { body: { extendBy: "7d" } })).status, 409);
});

test("download limits are enforced atomically", async () => {
  const s = await share({ name: "photo.png", data: PNG }, { maxDownloads: 2 });
  const p = pathOf(s.url);
  const results = await Promise.all(Array.from({ length: 6 }, () => h.call("GET", `${p}/download`, { auth: null })));
  assert.equal(results.filter((r) => r.status === 302).length, 2, "exactly the limit gets through");
  const after = await h.call("GET", p, { auth: null });
  assert.equal(after.status, 410);
  assert.match(after.text, /Download limit reached/);
});

test("one user can't see or change another user's shares", async () => {
  const s = await share({ name: "photo.png", data: PNG });
  const other = "someone-else"; // dev auth only knows "dev"; use a second identity through a stubbed token
  void other;
  // Direct ownership check: ids are only ever resolved under the caller's own partition.
  const { revokeShare, deleteShare, updateShare, ownerPreview, rotateShare } = await import("../src/share.js");
  for (const op of [() => revokeShare("mallory", s.id), () => deleteShare("mallory", s.id), () => updateShare("mallory", s.id, { allowDownload: false }), () => ownerPreview("mallory", s.id), () => rotateShare("mallory", s.id, "https://x")]) {
    await assert.rejects(op, (e: any) => e.status === 404);
  }
  const { listShares } = await import("../src/share.js");
  assert.deepEqual(await listShares("mallory"), []);
  assert.equal((await h.call("GET", pathOf(s.url), { auth: null })).status, 200); // untouched
  assert.equal((await h.call("GET", "/v1/share", { auth: null })).status, 401);
});

test("deleting a share removes the object and the links stop working", async () => {
  const s = await share({ name: "photo.png", data: PNG });
  const file = (await shareTable().query("U#dev-user", "FILE#"))[0];
  assert.ok(await h.store.head(file.storageKey));
  assert.equal((await h.call("DELETE", `/v1/share/${s.id}`)).status, 200);
  assert.equal(await h.store.head(file.storageKey), null);
  const page = await h.call("GET", pathOf(s.url), { auth: null });
  assert.equal(page.status, 410);
  assert.match(page.text, /no longer available/);
  assert.equal((await shareTable().query("U#dev-user", "FILE#")).length, 0);
});

test("text shares render escaped, can be copied and downloaded", async () => {
  const text = `Hello <script>alert(1)</script> & "quotes"\nline two`;
  const r = await h.call("POST", "/v1/share", { body: { kind: "text", name: "Notes", text, settings: { expires: "24h" } } });
  assert.equal(r.status, 200, r.text);
  const p = pathOf(r.json.url);
  const page = await h.call("GET", p, { auth: null });
  assert.match(page.text, /Hello &lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &quot;quotes&quot;/);
  assert.doesNotMatch(page.text, /<script>alert/);
  assert.match(page.text, /Copy text/);
  const dl = await h.fetchRedirect(await h.call("GET", `${p}/download`, { auth: null }));
  assert.equal(dl.bytes.toString("utf8"), text);
  assert.match(String(dl.headers.get("content-type")), /text\/plain/);
});

test("rejects programs, mismatched contents and wrong sizes", async () => {
  assert.equal((await h.call("POST", "/v1/share", { body: { kind: "file", name: "setup.exe", size: 100, settings: {} } })).status, 400);
  // A "PNG" that is really a Windows program.
  const exe = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(100)]);
  const c1 = await h.call("POST", "/v1/share", { body: { kind: "file", name: "cute.png", size: exe.length, settings: {} } });
  await h.upload(c1.json.upload, exe);
  const done1 = await h.call("POST", `/v1/share/${c1.json.share.id}/complete`);
  assert.equal(done1.status, 400);
  assert.match(done1.json.error, /Executable/);
  // Wrong extension for the contents.
  const c2 = await h.call("POST", "/v1/share", { body: { kind: "file", name: "report.pdf", size: PNG.length, settings: {} } });
  await h.upload(c2.json.upload, PNG);
  assert.match((await h.call("POST", `/v1/share/${c2.json.share.id}/complete`)).json.error, /don't match/);
  // The announced size must match what arrived.
  const c3 = await h.call("POST", "/v1/share", { body: { kind: "file", name: "a.png", size: 5000, settings: {} } });
  await h.upload(c3.json.upload, PNG.subarray(0, 100)).catch(() => {});
  assert.equal((await h.call("POST", `/v1/share/${c3.json.share.id}/complete`)).status >= 400, true);
  assert.equal((await h.call("POST", "/v1/share", { body: { kind: "file", name: "a.png", size: 10 ** 12, settings: {} } })).status, 413);
  assert.equal((await h.call("POST", "/v1/share", { body: { kind: "file", name: "a.png", size: 100, settings: { expires: "forever" } } })).status, 400);
  assert.equal((await h.call("POST", "/v1/share", { body: { kind: "file", name: "a.png", size: 100, settings: { password: "ab" } } })).status, 400);
  assert.equal((await shareTable().query("U#dev-user", "LINK#")).filter((l) => l.status === "active").length, 0);
});

test("HTML and SVG are never served inline from our domain", async () => {
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`);
  const s = await share({ name: "logo.svg", data: svg });
  const p = pathOf(s.url);
  assert.equal((await h.call("GET", `${p}/preview`, { auth: null })).status, 404);
  const dl = await h.fetchRedirect(await h.call("GET", `${p}/download`, { auth: null }));
  assert.match(String(dl.headers.get("content-disposition")), /^attachment/);
  assert.equal(dl.headers.get("content-type"), "application/octet-stream");
});

test("unknown tokens are throttled hard (enumeration guard)", async () => {
  let last = 0;
  for (let i = 0; i < 25; i++) last = (await h.call("GET", `/s/${"A".repeat(21)}${i % 10}`, { auth: null, ip: "198.51.100.77" })).status;
  assert.equal(last, 429);
  assert.equal((await h.call("GET", "/s/short", { auth: null, ip: "198.51.100.78" })).status, 404);
});

test("abandoned uploads are cleaned up", async () => {
  const c = await h.call("POST", "/v1/share", { body: { kind: "file", name: "a.png", size: PNG.length, settings: {} } });
  await h.upload(c.json.upload, PNG);
  const file = (await shareTable().query("U#dev-user", "FILE#"))[0];
  assert.ok(await h.store.head(file.storageKey));
  const r = await sweep(Date.now() + 25 * 3_600_000);
  assert.equal(r.abandoned, 1);
  assert.equal(await h.store.head(file.storageKey), null);
  assert.equal((await shareTable().query("U#dev-user")).length, 0);
});

test("rotating a link retires the old URL", async () => {
  const s = await share({ name: "photo.png", data: PNG });
  const r = await h.call("POST", `/v1/share/${s.id}/rotate`);
  assert.equal(r.status, 200);
  assert.notEqual(r.json.url, s.url);
  assert.equal((await h.call("GET", pathOf(s.url), { auth: null })).status, 404);
  assert.equal((await h.call("GET", pathOf(r.json.url), { auth: null })).status, 200);
});

test("settings can be changed after creation", async () => {
  const s = await share({ name: "photo.png", data: PNG });
  const r = await h.call("PATCH", `/v1/share/${s.id}`, { body: { allowDownload: false, password: "swordfish", maxDownloads: 3, title: "Holiday" } });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual([r.json.share.allowDownload, r.json.share.hasPassword, r.json.share.maxDownloads, r.json.share.title], [false, true, 3, "Holiday"]);
  const cleared = await h.call("PATCH", `/v1/share/${s.id}`, { body: { password: null, maxDownloads: null, expires: "never" } });
  assert.deepEqual([cleared.json.share.hasPassword, cleared.json.share.maxDownloads, cleared.json.share.expiresAt], [false, null, null]);
});

test("owner preview returns a short-lived URL for media and the text for notes", async () => {
  const img = await share({ name: "photo.png", data: PNG });
  const p = await h.call("GET", `/v1/share/${img.id}/preview`);
  assert.equal(p.json.kind, "image");
  assert.equal((await fetch(p.json.url)).status, 200);
  const t = await h.call("POST", "/v1/share", { body: { kind: "text", name: "n", text: "hello", settings: {} } });
  assert.equal((await h.call("GET", `/v1/share/${t.json.share.id}/preview`)).json.text, "hello");
});

// ---------- abuse controls ----------

const form = (fields: Record<string, string>) => ({ body: new URLSearchParams(fields).toString(), headers: { "content-type": "application/x-www-form-urlencoded" } });

test("the public page offers a report link, and three different reporters switch the link off", async () => {
  const s = await share({ name: "photo.png", data: PNG });
  const page = await h.call("GET", pathOf(s.url), { auth: null });
  assert.match(page.text, /Report this file/);

  const form1 = await h.call("GET", `${pathOf(s.url)}/report`, { auth: null });
  assert.equal(form1.status, 200);
  assert.match(form1.text, /name="reason"/);

  for (const ip of ["1.1.1.1", "2.2.2.2"]) {
    const r = await h.call("POST", `${pathOf(s.url)}/report`, { auth: null, ip, ...form({ reason: "spam" }) });
    assert.equal(r.status, 200);
    assert.match(r.text, /got your report/);
  }
  assert.equal((await h.call("GET", pathOf(s.url), { auth: null })).status, 200); // two votes: still up
  await h.call("POST", `${pathOf(s.url)}/report`, { auth: null, ip: "3.3.3.3", ...form({ reason: "spam" }) });
  const down = await h.call("GET", pathOf(s.url), { auth: null });
  assert.equal(down.status, 451);
  assert.match(down.text, /reported/);
  // The owner sees it as held and can't lift it themselves.
  const mine = await h.call("GET", "/v1/share", { auth: "dev" });
  assert.equal(mine.json.shares[0].status, "held");
});

test("one connection can't take a link down alone, and serious reports weigh double", async () => {
  const s = await share({ name: "photo.png", data: PNG });
  for (let i = 0; i < 3; i++) await h.call("POST", `${pathOf(s.url)}/report`, { auth: null, ip: "9.9.9.9", ...form({ reason: "spam" }) });
  assert.equal((await h.call("GET", pathOf(s.url), { auth: null })).status, 200);
  await h.call("POST", `${pathOf(s.url)}/report`, { auth: null, ip: "4.4.4.4", ...form({ reason: "malware" }) });
  await h.call("POST", `${pathOf(s.url)}/report`, { auth: null, ip: "5.5.5.5", ...form({ reason: "malware" }) });
  assert.equal((await h.call("GET", pathOf(s.url), { auth: null })).status, 451); // 3 voters + 2 serious
});

test("the takedown switch: a banned account can't create links and its links go dark", async () => {
  const s = await share({ name: "photo.png", data: PNG });
  await shareTable().put({ pk: "U#dev-user", sk: "SHAREBAN", at: Date.now() });
  assert.equal((await h.call("GET", pathOf(s.url), { auth: null })).status, 451);
  const again = await h.call("POST", "/v1/share", { auth: "dev", body: { kind: "file", name: "b.png", size: 10, settings: {} } });
  assert.equal(again.status, 403);
  await shareTable().delete("U#dev-user", "SHAREBAN");
  assert.equal((await h.call("GET", pathOf(s.url), { auth: null })).status, 200);
});

test("the daily download allowance stops runaway bandwidth, without using up the link's own count", async () => {
  const s = await share({ name: "photo.png", data: PNG }, { maxDownloads: 10 });
  const was = config.share.dailyEgressBytes;
  config.share.dailyEgressBytes = PNG.length * 2; // room for two downloads
  try {
    for (let i = 0; i < 2; i++) assert.equal((await h.call("GET", `${pathOf(s.url)}/download`, { auth: null, ip: "7.7.7.7" })).status, 302);
    const blocked = await h.call("GET", `${pathOf(s.url)}/download`, { auth: null, ip: "7.7.7.7" });
    assert.equal(blocked.status, 429);
    assert.match(blocked.text, /daily download allowance/);
    const mine = await h.call("GET", "/v1/share", { auth: "dev" });
    assert.equal(mine.json.shares[0].downloadCount, 2);
  } finally {
    config.share.dailyEgressBytes = was;
  }
});

test("creating links is rate limited per account", async () => {
  const { checkLimits } = await import("../src/security.js");
  const was = config.limits.sharecreate;
  config.limits.sharecreate = [2, 1000];
  try {
    assert.equal(await checkLimits("sharecreate", "fresh-user"), null);
    assert.equal(await checkLimits("sharecreate", "fresh-user"), null);
    assert.match((await checkLimits("sharecreate", "fresh-user")) ?? "", /Too many/);
  } finally {
    config.limits.sharecreate = was;
  }
});

test("'delete everything' removes every share", async () => {
  await share({ name: "a.png", data: PNG });
  await share({ name: "b.png", data: PNG });
  const del = await h.call("DELETE", "/v1/share", { auth: "dev" });
  assert.equal(del.status, 200);
  assert.equal((await h.call("GET", "/v1/share", { auth: "dev" })).json.shares.length, 0);
});
