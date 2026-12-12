import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { CHUNK, decryptBuffer, decryptRange, encryptBuffer, encryptFile, fileReader, newRecovery, parseRecovery, plainSize } from "../src/main/vault/crypto";
import { Vault } from "../src/main/vault/store";
import { FileLocalStore, FolderBackend } from "../src/main/vault/local";
import { lockoutMs, validatePin } from "../src/shared/vault";

/** A vault in a folder with cheap KDF parameters. `secret` stands in for the server-held pepper. */
const mk = (dir: string, now: () => number = () => Date.now(), secret?: () => Promise<Buffer>) =>
  new Vault(new FolderBackend(dir, secret), new FileLocalStore(`${dir}-local`), { kdf: { n: 1024, r: 8, p: 1 }, now });
const PIN = "4829371";

async function tmp() {
  return mkdtemp(join(tmpdir(), "nvault-"));
}
async function collect(g: AsyncGenerator<Buffer>) {
  const out: Buffer[] = [];
  for await (const c of g) out.push(c);
  return Buffer.concat(out);
}

test("PIN rules", () => {
  assert.equal(validatePin("4829371"), null);
  assert.ok(validatePin("123456"));
  assert.ok(validatePin("12345678"));
  assert.ok(validatePin("abcdefg"));
  assert.ok(validatePin("1111111"));
  assert.ok(validatePin("1234567"));
  assert.ok(validatePin("7654321"));
  assert.equal(lockoutMs(4), 0);
  assert.equal(lockoutMs(5), 30_000);
  assert.equal(lockoutMs(99), 3_600_000);
});

test("recovery key round-trips and tolerates look-alikes", () => {
  const r = newRecovery();
  assert.match(r.text, /^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/);
  assert.ok(parseRecovery(r.text)!.equals(r.raw));
  assert.ok(parseRecovery(r.text.toLowerCase().replace(/-/g, " "))!.equals(r.raw));
  assert.equal(parseRecovery("nope"), null);
});

test("buffers: round trip, every size around a chunk boundary", () => {
  const vk = randomBytes(32);
  for (const n of [0, 1, 100, CHUNK - 1, CHUNK, CHUNK + 1, CHUNK * 3, CHUNK * 3 + 17]) {
    const data = randomBytes(n);
    const enc = encryptBuffer(vk, data);
    assert.equal(plainSize(enc.length), n, `size ${n}`);
    assert.ok(decryptBuffer(vk, enc).equals(data), `round trip ${n}`);
  }
});

test("ciphertext contains no plaintext and differs per encryption", () => {
  const vk = randomBytes(32);
  const data = Buffer.from("TOP-SECRET-PASSWORD-1234".repeat(50));
  const a = encryptBuffer(vk, data);
  const b = encryptBuffer(vk, data);
  assert.ok(!a.includes("TOP-SECRET"));
  assert.ok(!a.equals(b));
});

test("tampering, truncation, reordering and the wrong key are all detected", () => {
  const vk = randomBytes(32);
  const data = randomBytes(CHUNK * 3 + 5);
  const enc = encryptBuffer(vk, data);
  const flip = Buffer.from(enc);
  flip[100] ^= 1;
  assert.throws(() => decryptBuffer(vk, flip));
  assert.throws(() => decryptBuffer(vk, enc.subarray(0, enc.length - (CHUNK + 16)))); // dropped whole chunk
  assert.throws(() => decryptBuffer(vk, enc.subarray(0, enc.length - 3)));
  assert.throws(() => decryptBuffer(randomBytes(32), enc));
  // swap chunk 0 and 1
  const hdr = 20;
  const step = CHUNK + 16;
  const swapped = Buffer.concat([enc.subarray(0, hdr), enc.subarray(hdr + step, hdr + 2 * step), enc.subarray(hdr, hdr + step), enc.subarray(hdr + 2 * step)]);
  assert.throws(() => decryptBuffer(vk, swapped));
});

test("files: streamed encrypt, ranged decrypt (video seeking)", async () => {
  const dir = await tmp();
  try {
    const vk = randomBytes(32);
    const data = randomBytes(CHUNK * 5 + 1234);
    await writeFile(join(dir, "src.bin"), data);
    const size = await encryptFile(vk, join(dir, "src.bin"), join(dir, "out.nvf"));
    assert.equal(size, data.length);
    assert.ok(!(await readFile(join(dir, "out.nvf"))).includes(data.subarray(0, 64)));
    assert.ok((await collect(decryptRange(vk, await fileReader(join(dir, "out.nvf"))))).equals(data));
    for (const [s, e] of [[0, 0], [5, 99], [CHUNK - 3, CHUNK + 3], [CHUNK * 2, CHUNK * 4], [data.length - 10, data.length - 1], [data.length - 10, 10 ** 12]] as const) {
      const got = await collect(decryptRange(vk, await fileReader(join(dir, "out.nvf")), s, e));
      assert.ok(got.equals(data.subarray(s, Math.min(e, data.length - 1) + 1)), `range ${s}-${e}`);
    }
    assert.equal((await collect(decryptRange(vk, await fileReader(join(dir, "out.nvf")), data.length + 5))).length, 0);
    // exactly one chunk and empty file
    await writeFile(join(dir, "one.bin"), data.subarray(0, CHUNK));
    await encryptFile(vk, join(dir, "one.bin"), join(dir, "one.nvf"));
    assert.ok((await collect(decryptRange(vk, await fileReader(join(dir, "one.nvf"))))).equals(data.subarray(0, CHUNK)));
    await writeFile(join(dir, "zero.bin"), Buffer.alloc(0));
    assert.equal(await encryptFile(vk, join(dir, "zero.bin"), join(dir, "zero.nvf")), 0);
    assert.equal((await collect(decryptRange(vk, await fileReader(join(dir, "zero.nvf"))))).length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(`${dir}-local`, { recursive: true, force: true });
  }
});

test("vault: create, lock, wrong PIN, unlock, items survive and nothing readable is on disk", async () => {
  const dir = await tmp();
  try {
    const v = mk(dir);
    assert.equal(await v.load(), false);
    const made = await v.create(PIN);
    assert.ok(made.ok && made.recovery);
    await writeFile(join(dir, "pic.png"), Buffer.concat([Buffer.from("\x89PNG-MARKER-XYZ"), randomBytes(CHUNK + 50)]));
    const f = await v.addFile(join(dir, "pic.png"), "holiday-secret.png");
    assert.equal(f.mime, "image/png");
    await v.saveText("login", "Bank", "me@x.com", { site: "bank.example", username: "me@x.com", password: "hunter2-UNIQUE", notes: "" });
    await v.saveText("card", "Visa", "•••• 4242", { holder: "A B", number: "4242424242424242", expiry: "12/30", cvv: "123", pin: "", notes: "" });
    await v.saveText("note", "Wifi", undefined, { text: "wifi pass: purplemonkey" });
    assert.equal(v.list().length, 4);

    // nothing readable in any file
    const all: string[] = [];
    const walk = async (d: string) => {
      for (const e of await readdir(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) await walk(p);
        else if (!p.endsWith("pic.png")) all.push(p);
      }
    };
    await walk(dir);
    for (const p of all) {
      const b = await readFile(p);
      for (const needle of ["holiday-secret", "hunter2", "purplemonkey", "4242424242", "bank.example", "PNG-MARKER", "Bank"]) assert.ok(!b.includes(needle), `${needle} leaked in ${p}`);
    }

    v.lock();
    assert.throws(() => v.list());
    const v2 = mk(dir);
    assert.equal(await v2.load(), true);
    const bad = await v2.unlockWithPin("1357913");
    assert.ok(!bad.ok);
    assert.equal(v2.failed(), 1);
    assert.ok((await v2.unlockWithPin(PIN)).ok);
    assert.equal(v2.failed(), 0);
    assert.equal(v2.list().length, 4);
    const login = v2.list().find((i) => i.kind === "login")!;
    const t = await v2.readText(login.id);
    assert.equal((t.data as { password: string }).password, "hunter2-UNIQUE");
    const file = v2.list().find((i) => i.kind === "file")!;
    const o = await v2.open(file.id, 5, 20);
    assert.equal((await collect(o.chunks)).length, 16);
    await v2.exportTo(file.id, join(dir, "export.png"));
    assert.ok((await readFile(join(dir, "export.png"))).equals(await readFile(join(dir, "pic.png"))));
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(`${dir}-local`, { recursive: true, force: true });
  }
});

test("vault: the stored data is useless without the server-held pepper", async () => {
  const dir = await tmp();
  try {
    const v = mk(dir);
    await v.create(PIN);
    v.lock();
    const other = mk(dir, undefined, async () => Buffer.alloc(32, 9));
    await other.load();
    assert.ok(!(await other.unlockWithPin(PIN)).ok);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(`${dir}-local`, { recursive: true, force: true });
  }
});

test("vault: lockout after repeated wrong PINs, even for the right PIN", async () => {
  const dir = await tmp();
  try {
    let t = 1_000_000;
    const v = mk(dir, () => t);
    await v.create(PIN);
    v.lock();
    for (let i = 0; i < 4; i++) assert.equal((await v.unlockWithPin("1357913")).ok, false);
    const fifth = await v.unlockWithPin("1357913");
    assert.ok(!fifth.ok && fifth.error === "wait" && fifth.wait === 30_000);
    const blocked = await v.unlockWithPin(PIN);
    assert.ok(!blocked.ok && blocked.error === "wait");
    t += 31_000;
    assert.ok((await v.unlockWithPin(PIN)).ok);
    assert.equal(v.failed(), 0);
    // the counter survives a restart
    v.lock();
    for (let i = 0; i < 5; i++) await v.unlockWithPin("1357913");
    const again = mk(dir, () => t);
    await again.load();
    assert.ok(again.wait() > 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(`${dir}-local`, { recursive: true, force: true });
  }
});

test("vault: recovery key resets the PIN; old PIN stops working; change PIN needs the old one", async () => {
  const dir = await tmp();
  try {
    const v = mk(dir);
    const made = await v.create(PIN);
    assert.ok(made.ok);
    await v.saveText("note", "n", undefined, { text: "keep me" });
    v.lock();
    assert.ok(!(await v.recover("AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA", "9081726")).ok);
    assert.ok(!(await v.recover(made.ok ? made.recovery! : "", "1234567")).ok); // weak new PIN
    assert.ok((await v.recover(made.ok ? made.recovery! : "", "9081726")).ok);
    assert.equal(v.list().length, 1);
    v.lock();
    assert.ok(!(await v.unlockWithPin(PIN)).ok);
    assert.ok((await v.unlockWithPin("9081726")).ok);
    assert.ok(!(await v.changePin("0000000", "5550123")).ok);
    assert.ok((await v.changePin("9081726", "5550123")).ok);
    v.lock();
    assert.ok((await v.unlockWithPin("5550123")).ok);
    const fresh = await v.newRecoveryKey("5550123");
    assert.ok(fresh);
    v.lock();
    assert.ok(!(await v.recover(made.ok ? made.recovery! : "", "2468013")).ok); // old key revoked
    assert.ok((await v.recover(fresh!, "2468013")).ok);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(`${dir}-local`, { recursive: true, force: true });
  }
});

test("vault: Windows Hello signature unlocks; a different signature does not; disable removes it", async () => {
  const dir = await tmp();
  try {
    const v = mk(dir);
    await v.create(PIN);
    const sig = randomBytes(256);
    const challenge = randomBytes(32);
    assert.ok(await v.enableHello(sig, challenge));
    assert.ok(v.helloEnrolled());
    v.lock();
    assert.ok(!(await v.unlockWithHello(randomBytes(256))).ok);
    assert.ok((await v.unlockWithHello(sig)).ok);
    assert.ok(v.helloChallenge()!.equals(challenge));
    await v.disableHello();
    v.lock();
    assert.ok(!(await v.unlockWithHello(sig)).ok);
    assert.ok((await v.unlockWithPin(PIN)).ok);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(`${dir}-local`, { recursive: true, force: true });
  }
});

test("vault: remove and destroy delete the encrypted files; destroy needs the PIN", async () => {
  const dir = await tmp();
  try {
    const v = mk(dir);
    await v.create(PIN);
    const n = await v.saveText("note", "n", undefined, { text: "x" });
    await v.remove(n.id);
    assert.equal(v.list().length, 0);
    assert.equal((await readdir(join(dir, "blobs"))).length, 0);
    assert.equal(await v.destroy("1357913"), false);
    assert.equal(await v.destroy(PIN), true);
    assert.equal(v.exists(), false);
    assert.equal(await mk(dir).load(), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(`${dir}-local`, { recursive: true, force: true });
  }
});

test("the real (production) KDF parameters work and are slow enough to matter", async () => {
  const dir = await tmp();
  try {
    const v = new Vault(new FolderBackend(dir), new FileLocalStore(`${dir}-local`));
    const t0 = Date.now();
    assert.ok((await v.create(PIN)).ok);
    v.lock();
    assert.ok((await v.unlockWithPin(PIN)).ok);
    assert.ok(Date.now() - t0 > 300, "two derivations should take a while");
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(`${dir}-local`, { recursive: true, force: true });
  }
});

test("two devices: edits merge instead of overwriting, and a PIN change on one applies on the other", async () => {
  const dir = await tmp();
  try {
    const a = mk(dir);
    await a.create(PIN);
    const b = mk(dir);
    await b.load();
    assert.ok((await b.unlockWithPin(PIN)).ok);
    await a.saveText("note", "from A", undefined, { text: "1" });
    await b.saveText("note", "from B", undefined, { text: "2" }); // B never saw A's item; the index is merged, not replaced
    assert.deepEqual(b.list().map((i) => i.name).sort(), ["from A", "from B"]);
    await a.refresh();
    assert.deepEqual(a.list().map((i) => i.name).sort(), ["from A", "from B"]);
    // PIN changed on A; B (locked) must use the new one without a restart
    assert.ok((await a.changePin(PIN, "5550123")).ok);
    b.lock();
    assert.ok(!(await b.unlockWithPin(PIN)).ok);
    assert.ok((await b.unlockWithPin("5550123")).ok);
    assert.equal(b.list().length, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(`${dir}-local`, { recursive: true, force: true });
  }
});

test("face unlock is per device: another device's vault has no Hello wrap until it enrols", async () => {
  const dir = await tmp();
  try {
    const a = mk(dir);
    await a.create(PIN);
    const sig = randomBytes(256);
    assert.ok(await a.enableHello(sig, randomBytes(32)));
    const other = new Vault(new FolderBackend(dir), new FileLocalStore(`${dir}-local-other`), { kdf: { n: 1024, r: 8, p: 1 } });
    await other.load();
    assert.equal(other.helloEnrolled(), false);
    assert.ok(!(await other.unlockWithHello(sig)).ok);
    await rm(`${dir}-local-other`, { recursive: true, force: true });
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(`${dir}-local`, { recursive: true, force: true });
  }
});
