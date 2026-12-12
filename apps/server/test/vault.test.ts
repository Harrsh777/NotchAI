import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

Object.assign(process.env, { NOTCH_DEV_AUTH: "1", DATA_TABLE: "", AUDIT_TABLE: "", RATE_LIMIT_TABLE: "", SHARE_TABLE: "", MAIL_TABLE: "", SHARE_BUCKET: "", MAIL_TOKEN_KEY: randomBytes(32).toString("base64") });

const { config } = await import("../src/config.js");
config.limits.vaultapi = [100000, 1000000];
const { makeHarness } = await import("./helpers.js");
const { resetMemoryTables, shareTable } = await import("../src/kv.js");
const vault = await import("../src/vault.js");
const h = await makeHarness();
after(() => h.close());
beforeEach(() => {
  resetMemoryTables();
  config.limits.vaultkey = [1_000_000, 1_000_000];
  config.vault.freeQuotaBytes = 100 * 1024 * 1024;
});

const HEADER = { v: 1, id: randomUUID(), kdf: { alg: "scrypt", n: 2 ** 18, r: 8, p: 1, salt: "c2FsdA==" }, pin: "d3JhcA==", recovery: "d3JhcDI=" };
const call = (method: string, path: string, body?: unknown) => h.call(method, path, { auth: "dev", body });

async function makeVault() {
  assert.equal((await call("POST", "/v1/vault/pepper")).status, 200);
  const r = await call("PUT", "/v1/vault/header", { header: HEADER, version: 0 });
  assert.equal(r.status, 200, r.text);
}
async function putBlob(name: string, data: Buffer, expectVer?: number) {
  const s = await call("POST", "/v1/vault/blob", { name, size: data.length, expectVer });
  if (s.status !== 200) return { status: s.status, text: s.text };
  assert.equal(await h.upload(s.json.upload, data), 200);
  const c = await call("POST", `/v1/vault/blob/${name}/complete`);
  return { status: c.status, ver: c.json?.ver, text: c.text };
}
async function readBlob(name: string) {
  const g = await call("GET", `/v1/vault/blob/${name}`);
  if (g.status !== 200) return null;
  const r = await fetch(g.json.url);
  return Buffer.from(await r.arrayBuffer());
}

test("requires sign-in", async () => {
  assert.equal((await h.call("GET", "/v1/vault", { auth: null })).status, 401);
});

test("empty account: no vault, quota by plan", async () => {
  const r = await call("GET", "/v1/vault");
  assert.equal(r.status, 200);
  assert.equal(r.json.exists, false);
  assert.equal(r.json.header, null);
  assert.equal(r.json.quotaBytes, 100 * 1024 * 1024);
  assert.equal(r.json.plan, "free");
  assert.equal(vault.quotaFor("pro"), 1024 * 1024 * 1024);
});

test("pepper: stable per account, different between accounts, never stored in the clear, and rate limited", async () => {
  const a = (await call("POST", "/v1/vault/pepper")).json.pepper as string;
  const a2 = (await call("POST", "/v1/vault/pepper")).json.pepper as string;
  assert.equal(a, a2);
  assert.equal(Buffer.from(a, "base64").length, 32);
  const other = await vault.getPepper("someone-else");
  assert.notEqual(other, a);
  const row = await shareTable().get("VAULT#dev-user", "PEPPER");
  assert.ok(row && !JSON.stringify(row).includes(a), "the pepper must only be in the database sealed");
  assert.match(String(row!.sealed), /^(l1|k1):/);
  config.limits.vaultkey = [1, 40]; // the real limit is 6 a minute; any small number shows the brake works
  const slow = await call("POST", "/v1/vault/pepper");
  assert.equal(slow.status, 429);
  assert.match(slow.json.error, /Too many unlock attempts/);
  assert.ok(!JSON.stringify(slow.json).includes(a), "a refused request reveals nothing");
});

test("header: needs the pepper first, validated, created once, updated with a version check", async () => {
  assert.equal((await call("PUT", "/v1/vault/header", { header: HEADER, version: 0 })).status, 409);
  await call("POST", "/v1/vault/pepper");
  assert.equal((await call("PUT", "/v1/vault/header", { header: { ...HEADER, kdf: { ...HEADER.kdf, n: 2 } }, version: 0 })).status, 400);
  assert.equal((await call("PUT", "/v1/vault/header", { header: { nope: 1 }, version: 0 })).status, 400);
  assert.equal((await call("PUT", "/v1/vault/header", { header: HEADER, version: 0 })).json.version, 1);
  assert.equal((await call("PUT", "/v1/vault/header", { header: HEADER, version: 0 })).status, 409);
  const st = (await call("GET", "/v1/vault")).json;
  assert.equal(st.exists, true);
  assert.deepEqual(st.header, HEADER);
  assert.equal((await call("PUT", "/v1/vault/header", { header: { ...HEADER, pin: "bmV3" }, version: 1 })).json.version, 2);
  assert.equal((await call("PUT", "/v1/vault/header", { header: HEADER, version: 1 })).status, 409, "stale device can't overwrite");
});

test("blobs: upload, verify, download exactly what was sent; the server holds opaque bytes", async () => {
  await makeVault();
  const id = randomUUID();
  const data = randomBytes(5000);
  const r = await putBlob(id, data);
  assert.equal(r.status, 200);
  assert.ok((await readBlob(id))!.equals(data));
  assert.equal((await call("GET", "/v1/vault")).json.usedBytes, 5000);
  assert.equal((await call("GET", `/v1/vault/blob/${randomUUID()}`)).status, 404);
});

test("blobs: replacing keeps one copy and frees the old object; delete frees space", async () => {
  await makeVault();
  const id = randomUUID();
  await putBlob(id, randomBytes(1000));
  const two = randomBytes(2000);
  assert.equal((await putBlob(id, two)).ver, 2);
  assert.ok((await readBlob(id))!.equals(two));
  assert.equal((await call("GET", "/v1/vault")).json.usedBytes, 2000);
  assert.equal((await call("DELETE", `/v1/vault/blob/${id}`)).status, 200);
  assert.equal((await call("GET", "/v1/vault")).json.usedBytes, 0);
  assert.equal(await readBlob(id), null);
});

test("quota: Free plan is capped, and replacing an item only counts the difference", async () => {
  await makeVault();
  config.vault.freeQuotaBytes = 10_000;
  const a = randomUUID();
  assert.equal((await putBlob(a, randomBytes(6000))).status, 200);
  assert.equal((await putBlob(randomUUID(), randomBytes(5000))).status, 413);
  assert.equal((await putBlob(a, randomBytes(9000))).status, 200, "replacing a 6000 B item with 9000 B fits");
  assert.equal((await putBlob(randomUUID(), randomBytes(2000))).status, 413);
});

test("uploads that arrive wrong, or never complete, never become part of the vault", async () => {
  await makeVault();
  const id = randomUUID();
  await putBlob(id, randomBytes(100));
  const s = await call("POST", "/v1/vault/blob", { name: id, size: 500 });
  assert.equal(await h.upload(s.json.upload, randomBytes(500)), 200);
  // never completed: the old content is still what's served
  assert.equal((await readBlob(id))!.length, 100);
  const bad = await call("POST", "/v1/vault/blob", { name: id, size: 800 });
  assert.equal((await call("POST", `/v1/vault/blob/${id}/complete`)).status, 400, "nothing was uploaded to the second URL");
  assert.ok(bad.json.upload);
  assert.equal((await readBlob(id))!.length, 100);
});

test("index is versioned: a second device can't overwrite what it hasn't seen", async () => {
  await makeVault();
  assert.equal((await putBlob("index", randomBytes(100), 0)).ver, 1);
  const second = await putBlob("index", randomBytes(100), 0);
  assert.equal(second.status, 409);
  assert.equal((await putBlob("index", randomBytes(120), 1)).ver, 2);
  // two uploads racing from the same version: only the first completes
  const a = await call("POST", "/v1/vault/blob", { name: "index", size: 50, expectVer: 2 });
  const b = await call("POST", "/v1/vault/blob", { name: "index", size: 60, expectVer: 2 });
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal(await h.upload(b.json.upload, randomBytes(60)), 200);
  assert.equal((await call("POST", "/v1/vault/blob/index/complete")).status, 200);
  assert.equal((await readBlob("index"))!.length, 60);
});

test("names are validated and nobody reaches another account's data", async () => {
  await makeVault();
  const id = randomUUID();
  await putBlob(id, randomBytes(64));
  for (const bad of ["../x", "a/b", "INDEX", "123", `${id}/../index`]) assert.equal((await call("POST", "/v1/vault/blob", { name: bad, size: 10 })).status, 400, bad);
  await assert.rejects(vault.getBlob("someone-else", id), /Not found/);
  assert.equal((await call("DELETE", "/v1/vault/blob/index")).status, 400);
});

test("delete vault removes header, pepper, index and every blob (and the stored objects)", async () => {
  await makeVault();
  const id = randomUUID();
  await putBlob(id, randomBytes(64));
  await putBlob("index", randomBytes(64), 0);
  const keys = (await shareTable().query("VAULT#dev-user", "BLOB#")).map((b) => b.key as string);
  assert.equal(keys.length, 2);
  assert.equal((await call("DELETE", "/v1/vault")).status, 200);
  assert.equal((await call("GET", "/v1/vault")).json.exists, false);
  assert.equal((await shareTable().query("VAULT#dev-user")).length, 0);
  for (const k of keys) assert.equal(await h.store.head(k), null);
});
