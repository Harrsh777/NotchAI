import { randomBytes, randomUUID } from "node:crypto";
import { open, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import {
  DEFAULT_KDF, decryptBuffer, decryptRange, encryptBuffer, encryptFile, helloKek, newRecovery, parseRecovery, pinKek, plainSize, randomKey, recoveryKek, unwrap, wrap, type KdfParams, type Reader,
} from "./crypto";
import { lockoutMs, mimeFor, validatePin, type CardData, type LoginData, type NoteData, type UnlockResult, type VaultData, type VaultItemMeta, type VaultKind } from "../../shared/vault";

/**
 * The vault. Everything it stores is encrypted here, on this PC, before it goes anywhere; where the encrypted bytes
 * live is a `Backend` (the NotchAI cloud in the app, a folder in tests). No Electron imports, so it is unit-tested directly.
 *
 *  - Header (stored with the backend): the Vault Key wrapped by the PIN-derived key and by the recovery key. Useless alone.
 *  - Local state (this PC only): wrong-PIN counter, and the Windows Hello wrap for face unlock.
 *  - Index and items: encrypted blobs. Names, kinds and sizes are inside the encrypted index.
 */

export interface Header {
  v: 1;
  id: string;
  kdf: KdfParams;
  pin: string;
  recovery: string;
  created: number;
}

export interface VaultInfo {
  usedBytes: number;
  quotaBytes: number;
  plan: string;
}

/** The index changed on another device while this one was editing. */
export class ConflictError extends Error {
  constructor() {
    super("The vault changed on another device.");
  }
}
/** The backend couldn't be reached (offline, signed out, server down). The message is fit for the user. */
export class UnavailableError extends Error {
  constructor(message: string, public signIn = false, public wait = 0) {
    super(message);
  }
}

export interface Backend {
  readHeader(): Promise<{ header: Header; version: number; info: VaultInfo } | { header: null; version: 0; info: VaultInfo }>;
  /** Creates (version 0) or replaces (version n) the header; resolves to the new version. */
  writeHeader(h: Header, version: number): Promise<number>;
  /** The per-account secret mixed into the PIN key (server-held in the cloud, a device secret locally). Resolves to 32 bytes. */
  pepper(): Promise<Buffer>;
  readIndex(): Promise<{ buf: Buffer; ver: number } | null>;
  /** Throws ConflictError when `ver` is no longer the current version. Resolves to the new version. */
  writeIndex(buf: Buffer, ver: number): Promise<number>;
  /** Stores an already-encrypted file. */
  putBlobFile(id: string, path: string, size: number): Promise<void>;
  putBlob(id: string, buf: Buffer): Promise<void>;
  readBlob(id: string): Promise<Buffer>;
  reader(id: string): Promise<Reader>;
  removeBlob(id: string): Promise<void>;
  destroy(): Promise<void>;
}

/** What stays on this PC. */
export interface LocalState {
  failed: number;
  until: number;
  hello: { wrap: string; challenge: string } | null;
}
export interface LocalStore {
  read(vaultId: string): Promise<LocalState>;
  write(vaultId: string, s: LocalState): Promise<void>;
  clear(vaultId: string): Promise<void>;
}

export interface VaultOptions {
  now?: () => number;
  /** Tests use cheap parameters. */
  kdf?: Partial<Pick<KdfParams, "n" | "r" | "p">>;
  tempDir?: string;
}

const wrapAad = (id: string, what: string) => `notchai-vault/${id}/${what}`;
const MAX_FILE = 2 * 1024 ** 3;
const EMPTY: LocalState = { failed: 0, until: 0, hello: null };

export class Vault {
  private header: Header | null = null;
  private version = 0;
  private info: VaultInfo = { usedBytes: 0, quotaBytes: 0, plan: "free" };
  private local: LocalState = { ...EMPTY };
  private vk: Buffer | null = null;
  private items: VaultItemMeta[] = [];
  private indexVer = 0;
  private chain: Promise<unknown> = Promise.resolve();
  /** Open cloud objects, kept briefly so a video's many range requests share one signed URL and one block cache. */
  private readers = new Map<string, { r: Reader; at: number }>();

  constructor(
    private backend: Backend,
    private localStore: LocalStore,
    private opts: VaultOptions = {},
  ) {}

  private now = () => (this.opts.now ?? Date.now)();

  /** Operations that change things run one at a time. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => {});
    return run;
  }

  // ---------- state ----------

  /** (Re)reads the header and this PC's state. Throws UnavailableError when the backend can't be reached. */
  async load(): Promise<boolean> {
    const r = await this.backend.readHeader();
    this.info = r.info;
    this.header = r.header;
    this.version = r.version;
    this.local = r.header ? await this.localStore.read(r.header.id) : { ...EMPTY };
    return !!r.header;
  }

  exists = () => !!this.header;
  isUnlocked = () => !!this.vk;
  helloEnrolled = () => !!this.local.hello && !!this.header;
  failed = () => this.local.failed;
  /** Milliseconds until PIN entry is allowed again. */
  wait = () => Math.max(0, this.local.until - this.now());
  count = () => this.items.length;
  usage = () => this.info;

  /** Wipes the key from memory. The encrypted data stays where it is. */
  lock() {
    for (const { r } of this.readers.values()) void r.close();
    this.readers.clear();
    this.vk?.fill(0);
    this.vk = null;
    this.items = [];
    this.indexVer = 0;
  }

  private saveLocal() {
    return this.localStore.write(this.header!.id, this.local);
  }

  /** Reads and decrypts the index into memory. */
  private async pullIndex() {
    const r = await this.backend.readIndex();
    if (!r) {
      this.items = [];
      this.indexVer = 0;
      return;
    }
    const list = JSON.parse(decryptBuffer(this.vk!, r.buf).toString("utf8"));
    this.items = Array.isArray(list) ? list : [];
    this.indexVer = r.ver;
  }

  /** Changes the item list: re-reads the index first and retries when another device got there first. */
  private async commit(change: (items: VaultItemMeta[]) => VaultItemMeta[]) {
    for (let attempt = 0; attempt < 5; attempt++) {
      await this.pullIndex();
      const next = change(this.items.map((i) => ({ ...i })));
      try {
        this.indexVer = await this.backend.writeIndex(encryptBuffer(this.vk!, Buffer.from(JSON.stringify(next), "utf8")), this.indexVer);
        this.items = next;
        return;
      } catch (e) {
        if (!(e instanceof ConflictError)) throw e;
      }
    }
    throw new UnavailableError("Your vault is being changed on another device. Try again in a moment.");
  }

  /** Brings this device up to date with changes made elsewhere. */
  refresh(): Promise<void> {
    return this.serial(async () => {
      this.need();
      await this.pullIndex();
    });
  }

  private kdfParams(): KdfParams {
    return { alg: "scrypt", ...DEFAULT_KDF, ...this.opts.kdf, salt: randomBytes(16).toString("base64") };
  }

  // ---------- creating and unlocking ----------

  /** Makes a new vault protected by `pin` and opens it. The recovery key is returned once and never stored. */
  create(pin: string): Promise<UnlockResult> {
    return this.serial(async () => {
      const bad = validatePin(pin);
      if (bad) return { ok: false, error: "invalid", message: bad };
      if (await this.load()) return { ok: false, error: "invalid", message: "You already have a vault." };
      const vk = randomKey();
      const kdf = this.kdfParams();
      const rec = newRecovery();
      const id = randomUUID();
      const pepper = await this.backend.pepper();
      const kek = await pinKek(pin, kdf, pepper);
      const rk = recoveryKek(rec.raw);
      const h: Header = {
        v: 1,
        id,
        kdf,
        pin: wrap(kek, vk, wrapAad(id, "pin")).toString("base64"),
        recovery: wrap(rk, vk, wrapAad(id, "recovery")).toString("base64"),
        created: this.now(),
      };
      kek.fill(0);
      rk.fill(0);
      pepper.fill(0);
      this.version = await this.backend.writeHeader(h, 0);
      this.header = h;
      this.local = { ...EMPTY };
      this.vk = vk;
      this.items = [];
      this.indexVer = 0;
      await this.commit(() => []);
      return { ok: true, recovery: rec.text };
    });
  }

  unlockWithPin(pin: string): Promise<UnlockResult> {
    return this.serial(async () => {
      if (this.vk) return { ok: true };
      await this.load(); // a PIN changed on another device must apply here at once
      const h = this.header;
      if (!h) return { ok: false, error: "missing", message: "There is no vault yet." };
      const wait = this.wait();
      if (wait > 0) return { ok: false, error: "wait", message: "Too many wrong PINs.", wait };
      if (typeof pin !== "string" || !/^\d{7}$/.test(pin)) return { ok: false, error: "wrong", message: "Wrong PIN." };
      const pepper = await this.backend.pepper();
      const kek = await pinKek(pin, h.kdf, pepper);
      pepper.fill(0);
      let vk: Buffer;
      try {
        vk = unwrap(kek, Buffer.from(h.pin, "base64"), wrapAad(h.id, "pin"));
      } catch {
        this.local.failed++;
        this.local.until = this.now() + lockoutMs(this.local.failed);
        await this.saveLocal();
        const w = this.wait();
        return { ok: false, error: w ? "wait" : "wrong", message: w ? "Too many wrong PINs." : "Wrong PIN.", wait: w || undefined };
      } finally {
        kek.fill(0);
      }
      this.local.failed = 0;
      this.local.until = 0;
      await this.saveLocal();
      this.vk = vk;
      try {
        await this.pullIndex();
      } catch (e) {
        this.lock();
        throw e;
      }
      return { ok: true };
    });
  }

  /** `signature` is what Windows Hello signed for the stored challenge; it only exists after a successful face / fingerprint / Hello PIN check. */
  unlockWithHello(signature: Buffer): Promise<UnlockResult> {
    return this.serial(async () => {
      if (this.vk) return { ok: true };
      const h = this.header;
      if (!h || !this.local.hello) return { ok: false, error: "hello", message: "Face unlock isn't set up." };
      const kek = helloKek(signature);
      try {
        this.vk = unwrap(kek, Buffer.from(this.local.hello.wrap, "base64"), wrapAad(h.id, "hello"));
      } catch {
        return { ok: false, error: "hello", message: "Face unlock didn't match. Use your PIN." };
      } finally {
        kek.fill(0);
      }
      try {
        await this.pullIndex();
      } catch (e) {
        this.lock();
        throw e;
      }
      return { ok: true };
    });
  }

  helloChallenge = () => (this.local.hello ? Buffer.from(this.local.hello.challenge, "base64") : null);

  /** Needs the vault to be open. Wraps the Vault Key under a key only Windows Hello can reproduce, for this PC only. */
  enableHello(signature: Buffer, challenge: Buffer): Promise<boolean> {
    return this.serial(async () => {
      if (!this.vk || !this.header) return false;
      const kek = helloKek(signature);
      this.local.hello = { wrap: wrap(kek, this.vk, wrapAad(this.header.id, "hello")).toString("base64"), challenge: challenge.toString("base64") };
      kek.fill(0);
      await this.saveLocal();
      return true;
    });
  }

  disableHello(): Promise<void> {
    return this.serial(async () => {
      if (!this.header || !this.local.hello) return;
      this.local.hello = null;
      await this.saveLocal();
    });
  }

  /** Forgot the PIN: the recovery key opens the vault and a new PIN replaces the old one. */
  recover(code: string, newPin: string): Promise<UnlockResult> {
    return this.serial(async () => {
      await this.load();
      const h = this.header;
      if (!h) return { ok: false, error: "missing", message: "There is no vault yet." };
      const bad = validatePin(newPin);
      if (bad) return { ok: false, error: "invalid", message: bad };
      const raw = parseRecovery(String(code));
      if (!raw) return { ok: false, error: "wrong", message: "That recovery key isn't the right shape. It is 8 groups of 4 letters and numbers." };
      const rk = recoveryKek(raw);
      let vk: Buffer;
      try {
        vk = unwrap(rk, Buffer.from(h.recovery, "base64"), wrapAad(h.id, "recovery"));
      } catch {
        return { ok: false, error: "wrong", message: "That recovery key doesn't open this vault." };
      } finally {
        rk.fill(0);
        raw.fill(0);
      }
      await this.setPin(h, vk, newPin);
      this.vk = vk;
      await this.pullIndex();
      return { ok: true };
    });
  }

  private async setPin(h: Header, vk: Buffer, pin: string) {
    const next: Header = { ...h, kdf: this.kdfParams() };
    const pepper = await this.backend.pepper();
    const kek = await pinKek(pin, next.kdf, pepper);
    next.pin = wrap(kek, vk, wrapAad(h.id, "pin")).toString("base64");
    kek.fill(0);
    pepper.fill(0);
    this.version = await this.backend.writeHeader(next, this.version);
    this.header = next;
    this.local.failed = 0;
    this.local.until = 0;
    await this.saveLocal();
  }

  /** Needs the vault to be open and the current PIN (so a left-open vault can't have its PIN swapped). */
  changePin(oldPin: string, newPin: string): Promise<UnlockResult> {
    return this.serial(async () => {
      const h = this.header;
      if (!h || !this.vk) return { ok: false, error: "missing", message: "Unlock the vault first." };
      const bad = validatePin(newPin);
      if (bad) return { ok: false, error: "invalid", message: bad };
      if (!(await this.checkPin(h, oldPin))) return { ok: false, error: "wrong", message: "The current PIN is wrong." };
      await this.setPin(h, this.vk, newPin);
      return { ok: true };
    });
  }

  /** Verifies a PIN without opening anything; counts wrong tries like an unlock does. */
  private async checkPin(h: Header, pin: string): Promise<boolean> {
    if (this.wait() > 0 || typeof pin !== "string") return false;
    const pepper = await this.backend.pepper();
    const kek = await pinKek(pin, h.kdf, pepper);
    pepper.fill(0);
    try {
      unwrap(kek, Buffer.from(h.pin, "base64"), wrapAad(h.id, "pin"));
      return true;
    } catch {
      this.local.failed++;
      this.local.until = this.now() + lockoutMs(this.local.failed);
      await this.saveLocal();
      return false;
    } finally {
      kek.fill(0);
    }
  }

  /** A fresh recovery key replaces the old one (which stops working). Needs the PIN. */
  newRecoveryKey(pin: string): Promise<string | null> {
    return this.serial(async () => {
      const h = this.header;
      if (!h || !this.vk || !(await this.checkPin(h, pin))) return null;
      const rec = newRecovery();
      const rk = recoveryKek(rec.raw);
      const next: Header = { ...h, recovery: wrap(rk, this.vk, wrapAad(h.id, "recovery")).toString("base64") };
      rk.fill(0);
      this.version = await this.backend.writeHeader(next, this.version);
      this.header = next;
      return rec.text;
    });
  }

  /** Deletes everything, here and in the backend. Needs the PIN. */
  destroy(pin: string): Promise<boolean> {
    return this.serial(async () => {
      await this.load();
      const h = this.header;
      if (!h || !(await this.checkPin(h, pin))) return false;
      this.lock();
      await this.backend.destroy();
      await this.localStore.clear(h.id);
      this.header = null;
      this.local = { ...EMPTY };
      this.version = 0;
      return true;
    });
  }

  // ---------- items ----------

  private need(): Buffer {
    if (!this.vk) throw new Error("The vault is locked.");
    return this.vk;
  }

  list(): VaultItemMeta[] {
    this.need();
    return [...this.items].sort((a, b) => b.createdAt - a.createdAt);
  }

  private find(id: string) {
    this.need();
    const m = this.items.find((i) => i.id === id);
    if (!m) throw new Error("That item no longer exists.");
    return m;
  }

  /** Space used after a change (the cloud reports it; refreshed lazily). */
  private async touchInfo() {
    try {
      this.info = (await this.backend.readHeader()).info;
    } catch {
      /* the number is only a display; never fail an upload over it */
    }
  }

  addFile(src: string, name?: string): Promise<VaultItemMeta> {
    return this.serial(async () => {
      const vk = this.need();
      const st = await stat(src);
      if (!st.isFile()) throw new Error("That isn't a file.");
      if (st.size > MAX_FILE) throw new Error("That file is too large (2 GB maximum).");
      const id = randomUUID();
      const tmp = join(this.opts.tempDir ?? tmpdir(), `nv-${randomUUID()}.enc`);
      try {
        const size = await encryptFile(vk, src, tmp); // the temporary copy is ciphertext only
        await this.backend.putBlobFile(id, tmp, (await stat(tmp)).size);
        const nm = (name || basename(src)).slice(0, 200);
        const t = this.now();
        const meta: VaultItemMeta = { id, kind: "file", name: nm, mime: mimeFor(nm), size, createdAt: t, updatedAt: t };
        try {
          await this.commit((l) => [...l, meta]);
        } catch (e) {
          await this.backend.removeBlob(id).catch(() => {});
          throw e;
        }
        await this.touchInfo();
        return meta;
      } finally {
        await rm(tmp, { force: true });
      }
    });
  }

  addBytes(name: string, data: Buffer): Promise<VaultItemMeta> {
    return this.serial(async () => {
      const vk = this.need();
      const id = randomUUID();
      await this.backend.putBlob(id, encryptBuffer(vk, data));
      const t = this.now();
      const meta: VaultItemMeta = { id, kind: "file", name: name.slice(0, 200), mime: mimeFor(name), size: data.length, createdAt: t, updatedAt: t };
      try {
        await this.commit((l) => [...l, meta]);
      } catch (e) {
        await this.backend.removeBlob(id).catch(() => {});
        throw e;
      }
      await this.touchInfo();
      return meta;
    });
  }

  /** Creates or updates a note / card / password entry. */
  saveText(kind: Exclude<VaultKind, "file">, name: string, sub: string | undefined, data: VaultData, id?: string): Promise<VaultItemMeta> {
    return this.serial(async () => {
      const vk = this.need();
      const old = id ? this.find(id) : null;
      if (old && old.kind !== kind) throw new Error("Wrong kind of item.");
      const nid = old?.id ?? randomUUID();
      const body = Buffer.from(JSON.stringify(data), "utf8");
      await this.backend.putBlob(nid, encryptBuffer(vk, body));
      const t = this.now();
      const meta: VaultItemMeta = { id: nid, kind, name: name.slice(0, 120) || "Untitled", sub: sub?.slice(0, 80), size: body.length, createdAt: old?.createdAt ?? t, updatedAt: t };
      await this.commit((l) => (l.some((i) => i.id === nid) ? l.map((i) => (i.id === nid ? meta : i)) : [...l, meta]));
      await this.touchInfo();
      return meta;
    });
  }

  async readText(id: string): Promise<{ meta: VaultItemMeta; data: CardData | LoginData | NoteData }> {
    const vk = this.need();
    const meta = this.find(id);
    if (meta.kind === "file") throw new Error("That item is a file.");
    return { meta, data: JSON.parse(decryptBuffer(vk, await this.backend.readBlob(id)).toString("utf8")) };
  }

  /** The decrypted bytes `start..end` (inclusive), streamed chunk by chunk. */
  async open(id: string, start = 0, end = Infinity): Promise<{ meta: VaultItemMeta; size: number; chunks: AsyncGenerator<Buffer> }> {
    const vk = this.need();
    const meta = this.find(id);
    const reader = await this.sharedReader(id);
    return { meta, size: plainSize(reader.size), chunks: decryptRange(vk, reader, start, end) };
  }

  private async sharedReader(id: string): Promise<Reader> {
    const t = this.now();
    let hit = this.readers.get(id);
    if (!hit || t - hit.at > 240_000) {
      void hit?.r.close();
      hit = { r: await this.backend.reader(id), at: t };
      this.readers.set(id, hit);
      if (this.readers.size > 8) {
        const [oldest] = this.readers.keys();
        void this.readers.get(oldest)?.r.close();
        this.readers.delete(oldest);
      }
    }
    const r = hit.r;
    return { size: r.size, read: (pos, len) => r.read(pos, len), close: () => {} };
  }

  /** Writes the decrypted file to `dest` (chosen by the user). */
  async exportTo(id: string, dest: string): Promise<void> {
    const { chunks } = await this.open(id);
    const fh = await open(dest, "w");
    try {
      for await (const c of chunks) await fh.write(c);
    } finally {
      await fh.close();
    }
  }

  rename(id: string, name: string): Promise<void> {
    return this.serial(async () => {
      this.find(id);
      await this.commit((l) => l.map((i) => (i.id === id ? { ...i, name: name.slice(0, 200) || i.name, updatedAt: this.now() } : i)));
    });
  }

  remove(id: string): Promise<void> {
    return this.serial(async () => {
      this.find(id);
      void this.readers.get(id)?.r.close();
      this.readers.delete(id);
      await this.commit((l) => l.filter((i) => i.id !== id));
      await this.backend.removeBlob(id).catch(() => {});
      await this.touchInfo();
    });
  }
}

