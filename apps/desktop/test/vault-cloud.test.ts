import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { CloudBackend } from "../src/main/vault/cloud";
import { FileLocalStore } from "../src/main/vault/local";
import { UnavailableError, Vault } from "../src/main/vault/store";

/**
 * The real vault client against the real server code (apps/server) running locally with its dev auth and a local
 * object store. Skipped when the server can't be started.
 */

const PORT = 20000 + Math.floor(Math.random() * 20000);
const BASE = `http://127.0.0.1:${PORT}`;
const PIN = "4829371";
let server: ChildProcess | null = null;
let work = "";

const api = (token = "dev") => (path: string, init: RequestInit = {}) =>
  fetch(`${BASE}${path}`, { ...init, headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...(init.headers as Record<string, string>) } });

const cheap = { kdf: { n: 16384, r: 8, p: 1 } } as const;
const device = (name: string, who = "dev") => new Vault(new CloudBackend(api(who)), new FileLocalStore(join(work, name)), { ...cheap, tempDir: work });
async function collect(g: AsyncGenerator<Buffer>) {
  const out: Buffer[] = [];
  for await (const c of g) out.push(c);
  return Buffer.concat(out);
}

before(async () => {
  work = await mkdtemp(join(tmpdir(), "nvc-"));
  server = spawn("npx", ["tsx", "../server/src/index.ts"], {
    cwd: process.cwd(),
    shell: true,
    env: { ...process.env, NOTCH_DEV_AUTH: "1", NOTCH_SERVER_PORT: String(PORT), MAIL_TOKEN_KEY: randomBytes(32).toString("base64"), NOTCH_LOCAL_STORE: join(work, "objects"), DATA_TABLE: "", SHARE_TABLE: "", RATE_LIMIT_TABLE: "", AUDIT_TABLE: "", MAIL_TABLE: "", SHARE_BUCKET: "" },
    stdio: "ignore",
  });
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(`${BASE}/v1/status`)).status) return;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  throw new Error("server didn't start");
});
after(async () => {
  if (server?.pid) spawn("taskkill", ["/pid", String(server.pid), "/T", "/F"], { shell: true, stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 500));
  await rm(work, { recursive: true, force: true }).catch(() => {});
});

test("cloud vault end to end: create, upload, download, ranges, second device, quota, delete", async () => {
  const a = device("a", "dev:one");
  assert.equal(await a.load(), false);
  const made = await a.create(PIN);
  assert.ok(made.ok && made.recovery);

  const photo = randomBytes(300_000);
  await writeFile(join(work, "photo.bin.png"), photo);
  const f = await a.addFile(join(work, "photo.bin.png"), "holiday.png");
  await a.saveText("login", "Bank", "me@x.com", { site: "bank.example", username: "me@x.com", password: "Sup3r-Cloud-PW", notes: "" });
  assert.equal(a.list().length, 2);
  assert.ok(a.usage().usedBytes > 300_000, "usage is reported by the server");
  assert.equal(a.usage().quotaBytes, 100 * 1024 * 1024);

  // nothing the server stores reveals the content
  const objects = (await import("node:fs/promises")).readdir(join(work, "objects"), { recursive: true });
  for (const name of await objects) {
    const p = join(work, "objects", String(name));
    const b = await readFile(p).catch(() => null);
    if (!b) continue;
    for (const needle of ["Sup3r-Cloud-PW", "bank.example", "holiday.png", "me@x.com"]) assert.ok(!b.includes(needle), `${needle} leaked into ${name}`);
    assert.ok(!b.includes(photo.subarray(1000, 1064)), "photo bytes leaked");
  }

  // ranged, decrypting reads over HTTP
  const mid = await collect((await a.open(f.id, 100_000, 100_099)).chunks);
  assert.ok(mid.equals(photo.subarray(100_000, 100_100)));
  const all = await collect((await a.open(f.id)).chunks);
  assert.ok(all.equals(photo));
  await a.exportTo(f.id, join(work, "export.bin"));
  assert.ok((await readFile(join(work, "export.bin"))).equals(photo));

  // a second device, never seen this vault: wrong PIN refused, right PIN opens everything
  a.lock();
  const b = device("b", "dev:one");
  assert.equal(await b.load(), true);
  assert.ok(!(await b.unlockWithPin("1357913")).ok);
  assert.ok((await b.unlockWithPin(PIN)).ok);
  assert.equal(b.list().length, 2);
  const login = b.list().find((i) => i.kind === "login")!;
  assert.equal(((await b.readText(login.id)).data as { password: string }).password, "Sup3r-Cloud-PW");

  // edits from both devices merge
  assert.ok((await a.unlockWithPin(PIN)).ok);
  await a.saveText("note", "from A", undefined, { text: "a" });
  await b.saveText("note", "from B", undefined, { text: "b" });
  await a.refresh();
  assert.deepEqual(a.list().map((i) => i.name).sort(), ["Bank", "from A", "from B", "holiday.png"]);

  // PIN change on A applies to B
  assert.ok((await a.changePin(PIN, "5550123")).ok);
  b.lock();
  assert.ok(!(await b.unlockWithPin(PIN)).ok);
  assert.ok((await b.unlockWithPin("5550123")).ok);

  // delete frees the space; destroy erases it all on the server
  const before = a.usage().usedBytes;
  await a.remove(f.id);
  assert.ok(a.usage().usedBytes < before - 300_000);
  assert.ok(await a.destroy("5550123"));
  const fresh = device("c", "dev:one");
  assert.equal(await fresh.load(), false);
});

test("recovery key restores access on a new device, and the pepper brake stops a PIN guesser", async () => {
  const a = device("r1", "dev:two");
  const made = await a.create(PIN);
  assert.ok(made.ok);
  const rec = made.ok ? made.recovery! : "";
  const b = device("r2", "dev:two");
  await b.load();
  assert.ok((await b.recover(rec, "9081726")).ok);
  a.lock();
  assert.ok(!(await a.unlockWithPin(PIN)).ok, "the old PIN is dead everywhere");
  assert.ok((await a.unlockWithPin("9081726")).ok);

  // A guesser with a valid session (and the stolen header) gets the pepper only a handful of times a minute.
  let refused = 0;
  const attacker = new CloudBackend(api("dev:two"));
  for (let i = 0; i < 20; i++) {
    try {
      await attacker.pepper();
    } catch (e) {
      if (e instanceof UnavailableError) refused++;
    }
  }
  assert.ok(refused >= 8, `server refused ${refused} of 20 fast pepper requests`);
  await a.destroy("9081726").catch(() => {});
});

test("signed out / server away give friendly errors, never a crash", async () => {
  const out = new Vault(new CloudBackend((p, i) => fetch(`${BASE}${p}`, { ...i, headers: { "content-type": "application/json" } })), new FileLocalStore(join(work, "x")), cheap);
  await assert.rejects(out.load(), (e: Error) => e instanceof UnavailableError && e.signIn);
  const gone = new Vault(new CloudBackend(() => Promise.reject(new Error("fetch failed"))), new FileLocalStore(join(work, "y")), cheap);
  await assert.rejects(gone.load(), (e: Error) => e instanceof UnavailableError && /internet/.test(e.message));
});
