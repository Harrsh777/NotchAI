import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync } from "node:fs";
import { readFile, rm, stat, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { config, isLambda } from "./config.js";

/**
 * File contents live in object storage, never in the database and never behind a permanent URL.
 * Everything the clients get is a short-lived signed URL minted after the API has checked access.
 *  - S3Store: a private bucket (public access blocked, encrypted at rest, TLS only).
 *  - LocalStore: files on disk, for local development and tests. Same interface, HMAC-signed URLs.
 */

export interface SignedUpload {
  url: string;
  method: "PUT";
  headers: Record<string, string>;
}

export interface GetOptions {
  /** Name shown in the browser's save dialog / used for inline display. */
  filename: string;
  inline: boolean;
  /** Content type to serve. Callers pass a safe, allow-listed type (never user-supplied HTML/SVG). */
  mime: string;
  seconds: number;
}

export interface ObjectStore {
  readonly kind: "s3" | "local";
  presignPut(key: string, o: { mime: string; size: number; seconds: number }): Promise<SignedUpload>;
  presignGet(key: string, o: GetOptions): Promise<string>;
  head(key: string): Promise<{ size: number } | null>;
  /** First `bytes` bytes (type sniffing). */
  readHead(key: string, bytes: number): Promise<Buffer>;
  get(key: string, maxBytes: number): Promise<Buffer>;
  put(key: string, body: Buffer, mime: string): Promise<void>;
  delete(key: string): Promise<void>;
}

const contentDisposition = (name: string, inline: boolean) => {
  const safe = name.replace(/[\r\n"\\]/g, "_").replace(/[^\x20-\x7e]/g, "_") || "file";
  return `${inline ? "inline" : "attachment"}; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
};

// ---------- S3 ----------

export class S3Store implements ObjectStore {
  readonly kind = "s3" as const;
  private s3: S3Client;
  constructor(private bucket: string, region: string) {
    this.s3 = new S3Client({ region });
  }

  async presignPut(key: string, o: { mime: string; size: number; seconds: number }): Promise<SignedUpload> {
    // Content-Type and Content-Length are part of the signature: the upload must be exactly what was declared.
    const url = await getSignedUrl(this.s3, new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: o.mime, ContentLength: o.size }), { expiresIn: o.seconds });
    return { url, method: "PUT", headers: { "content-type": o.mime, "content-length": String(o.size) } };
  }

  presignGet(key: string, o: GetOptions) {
    return getSignedUrl(
      this.s3,
      new GetObjectCommand({ Bucket: this.bucket, Key: key, ResponseContentType: o.mime, ResponseContentDisposition: contentDisposition(o.filename, o.inline), ResponseCacheControl: "private, no-store" }),
      { expiresIn: o.seconds },
    );
  }

  async head(key: string) {
    try {
      const r = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { size: Number(r.ContentLength ?? 0) };
    } catch (err) {
      if ((err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404 || (err as Error).name === "NotFound") return null;
      throw err;
    }
  }

  async readHead(key: string, bytes: number) {
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: `bytes=0-${Math.max(0, bytes - 1)}` }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }

  async get(key: string, maxBytes: number) {
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (Number(r.ContentLength ?? 0) > maxBytes) throw new Error("Object too large to read");
    return Buffer.from(await r.Body!.transformToByteArray());
  }

  async put(key: string, body: Buffer, mime: string) {
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: mime, ServerSideEncryption: "AES256" }));
  }

  async delete(key: string) {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

// ---------- local (development) ----------

export class LocalStore implements ObjectStore {
  readonly kind = "local" as const;
  private secret = Buffer.from(process.env.NOTCH_DEV_SIGNING_KEY ?? randomBytes(32).toString("hex"));
  constructor(private dir: string, private origin: () => string) {
    mkdirSync(dir, { recursive: true });
  }

  /** Maps a key to a file inside the store directory (keys are generated by us, but never trust that blindly). */
  path(key: string) {
    const full = resolve(this.dir, key);
    if (!full.startsWith(resolve(this.dir) + sep)) throw new Error("Bad key");
    return full;
  }

  private sign(parts: Record<string, string>) {
    const msg = Object.keys(parts).sort().map((k) => `${k}=${parts[k]}`).join("&");
    return createHmac("sha256", this.secret).update(msg).digest("base64url");
  }

  private url(method: "GET" | "PUT", key: string, seconds: number, extra: Record<string, string> = {}) {
    const parts = { k: key, m: method, e: String(Date.now() + seconds * 1000), ...extra };
    const q = new URLSearchParams({ ...parts, s: this.sign(parts) });
    return `${this.origin()}/_dev/obj?${q}`;
  }

  /** Verifies a signed dev URL; returns the parameters when valid. */
  verify(q: URLSearchParams, method: string) {
    const parts: Record<string, string> = {};
    q.forEach((v, k) => k !== "s" && (parts[k] = v));
    const given = Buffer.from(q.get("s") ?? "");
    const want = Buffer.from(this.sign(parts));
    if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
    if (parts.m !== method || Number(parts.e) < Date.now()) return null;
    return parts;
  }

  async presignPut(key: string, o: { mime: string; size: number; seconds: number }): Promise<SignedUpload> {
    return { url: this.url("PUT", key, o.seconds, { n: String(o.size) }), method: "PUT", headers: { "content-type": o.mime } };
  }
  async presignGet(key: string, o: GetOptions) {
    return this.url("GET", key, o.seconds, { t: o.mime, d: o.inline ? "i" : "a", f: o.filename });
  }
  async head(key: string) {
    try {
      return { size: (await stat(this.path(key))).size };
    } catch {
      return null;
    }
  }
  async readHead(key: string, bytes: number) {
    const chunks: Buffer[] = [];
    for await (const c of createReadStream(this.path(key), { start: 0, end: Math.max(0, bytes - 1) })) chunks.push(c as Buffer);
    return Buffer.concat(chunks);
  }
  async get(key: string, maxBytes: number) {
    const s = await stat(this.path(key));
    if (s.size > maxBytes) throw new Error("Object too large to read");
    return readFile(this.path(key));
  }
  async put(key: string, body: Buffer) {
    const p = this.path(key);
    mkdirSync(dirname(p), { recursive: true });
    await writeFile(p, body);
  }
  async delete(key: string) {
    await rm(this.path(key), { force: true });
  }

  /** The dev HTTP route behind the signed URLs (see index.ts). Streams to / from disk. */
  async serve(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://localhost");
    const parts = this.verify(url.searchParams, req.method ?? "GET");
    if (!parts) return void res.writeHead(403).end();
    const file = this.path(parts.k);
    if (req.method === "PUT") {
      const expected = Number(parts.n);
      let size = 0;
      req.on("data", (c: Buffer) => (size += c.length));
      mkdirSync(dirname(file), { recursive: true });
      try {
        await pipeline(req, createWriteStream(file));
      } catch {
        await rm(file, { force: true });
        return void res.writeHead(500).end();
      }
      if (Number.isFinite(expected) && size !== expected) {
        await rm(file, { force: true });
        return void res.writeHead(400).end();
      }
      return void res.writeHead(200).end();
    }
    if (!existsSync(file)) return void res.writeHead(404).end();
    const total = (await stat(file)).size;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    let start = 0;
    let end = total - 1;
    if (range && (range[1] || range[2])) {
      if (range[1]) {
        start = Number(range[1]);
        if (range[2]) end = Math.min(end, Number(range[2]));
      } else {
        start = Math.max(0, total - Number(range[2]));
      }
    }
    const partial = !!range && start <= end && start < total;
    res.writeHead(partial ? 206 : 200, {
      "content-type": parts.t || "application/octet-stream",
      "content-disposition": contentDisposition(parts.f || "file", parts.d === "i"),
      "content-length": String(partial ? end - start + 1 : total),
      "accept-ranges": "bytes",
      ...(partial ? { "content-range": `bytes ${start}-${end}/${total}` } : {}),
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    });
    createReadStream(file, partial ? { start, end } : undefined).pipe(res);
  }
}

// ---------- selection ----------

let store: ObjectStore | null = null;
let origin = () => config.share.publicUrl || `http://${config.host}:${config.port}`;

export function storageConfigured() {
  return !!store || !!config.share.bucket || !isLambda;
}

/** The store in use: S3 when SHARE_BUCKET is set; otherwise a local folder (never on Lambda). */
export function objectStore(): ObjectStore {
  if (store) return store;
  if (config.share.bucket) return (store = new S3Store(config.share.bucket, config.share.region));
  if (isLambda) throw new Error("SHARE_BUCKET is not configured");
  return (store = new LocalStore(process.env.NOTCH_LOCAL_STORE ?? join(process.cwd(), ".data", "objects"), () => origin()));
}

export function setObjectStore(s: ObjectStore | null) {
  store = s;
}

export function localStore(): LocalStore | null {
  return store?.kind === "local" ? (store as LocalStore) : !config.share.bucket && !isLambda ? (objectStore() as LocalStore) : null;
}
