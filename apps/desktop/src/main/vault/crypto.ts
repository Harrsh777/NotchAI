import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, scrypt } from "node:crypto";
import { open, rename, rm, type FileHandle } from "node:fs/promises";

/**
 * Cryptographic core of the vault. No Electron imports, so it is unit-tested directly.
 *
 *  - Keys: a random 256-bit Vault Key (VK) encrypts everything. VK itself is only ever stored wrapped
 *    (AES-256-GCM) under a key-encryption key derived from the PIN (scrypt + a device-bound secret),
 *    from the recovery key, or from a Windows Hello signature.
 *  - Content: a chunked AES-256-GCM stream ("NVF1"). Every file gets its own key (HKDF of VK + a random salt);
 *    each 64 KiB chunk is authenticated with its position and a "final" flag in the AAD, so chunks can't be
 *    reordered, dropped or truncated, and any byte range can be decrypted without reading the whole file (video seeking).
 */

export const CHUNK = 64 * 1024;
const TAG = 16;
const MAGIC = Buffer.from("NVF1");
const SALT = 16;
const HDR = MAGIC.length + SALT;

export interface KdfParams {
  alg: "scrypt";
  /** CPU/memory cost (a power of two). Memory used is 128 · n · r bytes. */
  n: number;
  r: number;
  p: number;
  salt: string;
}

/** 256 MiB and about 0.7 s per guess on a laptop. (Argon2 would be the usual choice, but Electron's BoringSSL doesn't ship it; scrypt is memory-hard too.) */
export const DEFAULT_KDF = { n: 2 ** 18, r: 8, p: 1 } as const;

// ---------- keys ----------

export const randomKey = () => randomBytes(32);

export function hkdf(ikm: Buffer, info: string, salt: Buffer = Buffer.alloc(0)): Buffer {
  return Buffer.from(hkdfSync("sha256", ikm, salt, info, 32));
}

/** The PIN stretched with scrypt (memory-hard, runs off the main thread). */
export function stretch(pin: string, kdf: KdfParams): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(Buffer.from(pin, "utf8"), Buffer.from(kdf.salt, "base64"), 32, { N: kdf.n, r: kdf.r, p: kdf.p, maxmem: 128 * kdf.n * kdf.r * 2 + 1_048_576 }, (err, out) => (err ? reject(err) : resolve(Buffer.from(out)))),
  );
}

/** KEK from the PIN: scrypt output mixed with the device secret, so the files alone are useless off this PC. */
export async function pinKek(pin: string, kdf: KdfParams, deviceSecret: Buffer): Promise<Buffer> {
  const stretched = await stretch(pin, kdf);
  try {
    return hkdf(Buffer.concat([stretched, deviceSecret]), "notchai-vault/pin");
  } finally {
    stretched.fill(0);
  }
}

export const recoveryKek = (raw: Buffer) => hkdf(raw, "notchai-vault/recovery");
export const helloKek = (signature: Buffer) => hkdf(signature, "notchai-vault/hello");

// ---------- wrapping a key ----------

export function wrap(kek: Buffer, plain: Buffer, aad: string): Buffer {
  const nonce = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", kek, nonce);
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([nonce, ct, c.getAuthTag()]);
}

/** Throws when the key is wrong or the data was altered. */
export function unwrap(kek: Buffer, blob: Buffer, aad: string): Buffer {
  if (blob.length < 12 + TAG) throw new Error("bad wrap");
  const d = createDecipheriv("aes-256-gcm", kek, blob.subarray(0, 12));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(blob.subarray(blob.length - TAG));
  return Buffer.concat([d.update(blob.subarray(12, blob.length - TAG)), d.final()]);
}

// ---------- recovery key text ----------

const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function newRecovery(): { raw: Buffer; text: string } {
  const raw = randomBytes(20);
  let bits = 0;
  let acc = 0;
  let out = "";
  for (const b of raw) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(acc >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return { raw, text: out.match(/.{4}/g)!.join("-") };
}

/** Accepts any spacing/case and the usual look-alikes (O→0, I/L→1). Null when it isn't a well-formed key. */
export function parseRecovery(text: string): Buffer | null {
  const clean = text.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (clean.length !== 32) return null;
  let bits = 0;
  let acc = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const v = B32.indexOf(ch);
    if (v < 0) return null;
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bytes.push((acc >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

// ---------- the chunked content format ----------

const fileKey = (vk: Buffer, salt: Buffer) => hkdf(vk, "notchai-vault/file", salt);
const nonceFor = (i: number) => {
  const n = Buffer.alloc(12);
  n.writeBigUInt64BE(BigInt(i), 4);
  return n;
};

function sealChunk(key: Buffer, i: number, final: boolean, plain: Buffer): Buffer {
  const c = createCipheriv("aes-256-gcm", key, nonceFor(i));
  c.setAAD(Buffer.from([final ? 1 : 0]));
  return Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
}

function openChunk(key: Buffer, i: number, final: boolean, enc: Buffer): Buffer {
  if (enc.length < TAG) throw new Error("The vault file is damaged.");
  const d = createDecipheriv("aes-256-gcm", key, nonceFor(i));
  d.setAAD(Buffer.from([final ? 1 : 0]));
  d.setAuthTag(enc.subarray(enc.length - TAG));
  try {
    return Buffer.concat([d.update(enc.subarray(0, enc.length - TAG)), d.final()]);
  } catch {
    throw new Error("The vault file is damaged or has been changed.");
  }
}

/** Size of the original content for an encrypted file of `fileSize` bytes. */
export function plainSize(fileSize: number): number {
  const body = fileSize - HDR;
  if (body < TAG) throw new Error("The vault file is damaged.");
  return body - Math.ceil(body / (CHUNK + TAG)) * TAG;
}

export function encryptBuffer(vk: Buffer, data: Buffer): Buffer {
  const salt = randomBytes(SALT);
  const key = fileKey(vk, salt);
  const parts: Buffer[] = [MAGIC, salt];
  const n = Math.max(1, Math.ceil(data.length / CHUNK));
  for (let i = 0; i < n; i++) parts.push(sealChunk(key, i, i === n - 1, data.subarray(i * CHUNK, (i + 1) * CHUNK)));
  key.fill(0);
  return Buffer.concat(parts);
}

export function decryptBuffer(vk: Buffer, enc: Buffer): Buffer {
  if (enc.length < HDR + TAG || !enc.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("The vault file is damaged.");
  const key = fileKey(vk, enc.subarray(MAGIC.length, HDR));
  try {
    const n = Math.ceil((enc.length - HDR) / (CHUNK + TAG));
    const out: Buffer[] = [];
    for (let i = 0; i < n; i++) {
      const at = HDR + i * (CHUNK + TAG);
      out.push(openChunk(key, i, i === n - 1, enc.subarray(at, Math.min(at + CHUNK + TAG, enc.length))));
    }
    return Buffer.concat(out);
  } finally {
    key.fill(0);
  }
}

async function readFull(fh: FileHandle, len: number, pos: number): Promise<Buffer> {
  const buf = Buffer.alloc(len);
  let got = 0;
  while (got < len) {
    const { bytesRead } = await fh.read(buf, got, len - got, pos + got);
    if (!bytesRead) break;
    got += bytesRead;
  }
  return got === len ? buf : buf.subarray(0, got);
}

/** Encrypts a file from disk to `dest` without holding it in memory (written to a temp name, then renamed). Resolves to the plain size. */
export async function encryptFile(vk: Buffer, src: string, dest: string): Promise<number> {
  const salt = randomBytes(SALT);
  const key = fileKey(vk, salt);
  const tmp = `${dest}.${process.pid}.tmp`;
  const rf = await open(src, "r");
  let wf: FileHandle | null = null;
  try {
    wf = await open(tmp, "w");
    await wf.write(Buffer.concat([MAGIC, salt]));
    let pos = 0;
    let cur = await readFull(rf, CHUNK, pos);
    pos += cur.length;
    let i = 0;
    let total = 0;
    for (;;) {
      const next = cur.length === CHUNK ? await readFull(rf, CHUNK, pos) : null;
      pos += next?.length ?? 0;
      const final = !next || next.length === 0;
      await wf.write(sealChunk(key, i, final, cur));
      total += cur.length;
      i++;
      if (final) break;
      cur = next!;
    }
    await wf.close();
    wf = null;
    await rename(tmp, dest);
    return total;
  } catch (e) {
    await wf?.close().catch(() => {});
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  } finally {
    key.fill(0);
    await rf.close().catch(() => {});
  }
}

/** Random access to an encrypted blob, wherever it lives (a file, or a cloud object read in ranges). */
export interface Reader {
  size: number;
  read(pos: number, len: number): Promise<Buffer>;
  close(): Promise<void> | void;
}

export async function fileReader(path: string): Promise<Reader> {
  const fh = await open(path, "r");
  const { size } = await fh.stat();
  return { size, read: (pos, len) => readFull(fh, len, pos), close: () => fh.close().catch(() => {}) };
}

/** Decrypts bytes `start..end` (inclusive) of the original content, one chunk at a time. Closes the reader when done. */
export async function* decryptRange(vk: Buffer, reader: Reader, start = 0, end = Infinity): AsyncGenerator<Buffer> {
  try {
    const fileSize = reader.size;
    const total = plainSize(fileSize);
    const head = await reader.read(0, HDR);
    if (head.length < HDR || !head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("The vault file is damaged.");
    const key = fileKey(vk, head.subarray(MAGIC.length));
    try {
      const last = Math.min(end, total - 1);
      if (total === 0 || start > last) return;
      const n = Math.ceil((fileSize - HDR) / (CHUNK + TAG));
      for (let i = Math.floor(start / CHUNK); i <= Math.floor(last / CHUNK); i++) {
        const at = HDR + i * (CHUNK + TAG);
        const plain = openChunk(key, i, i === n - 1, await reader.read(at, Math.min(CHUNK + TAG, fileSize - at)));
        const from = Math.max(0, start - i * CHUNK);
        const to = Math.min(plain.length, last - i * CHUNK + 1);
        yield plain.subarray(from, to);
      }
    } finally {
      key.fill(0);
    }
  } finally {
    await reader.close();
  }
}
