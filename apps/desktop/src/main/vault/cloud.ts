import { stat } from "node:fs/promises";
import type { Reader } from "./crypto";
import { ConflictError, UnavailableError, type Backend, type Header, type VaultInfo } from "./store";
import { uploadFile } from "../share/transfer";

/**
 * The vault in the NotchAI cloud. The server only ever receives ciphertext: blobs go straight to private storage with
 * short-lived signed URLs (like NotchShare), and the server keeps the wrapped key header and a per-account pepper.
 */

export type Api = (path: string, init?: RequestInit) => Promise<Response>;

const OFFLINE = "Can't reach NotchAI right now. Check your internet connection.";
const BLOCK = 512 * 1024;

interface Signed {
  url: string;
  headers: Record<string, string>;
}

export class CloudBackend implements Backend {
  constructor(private api: Api) {}

  private async raw(path: string, init: RequestInit = {}): Promise<{ status: number; body: any }> {
    let res: Response;
    try {
      res = await this.api(path, { ...init, signal: init.signal ?? AbortSignal.timeout(30_000) });
    } catch (err) {
      if ((err as Error).name === "AuthRequiredError") throw new UnavailableError("Sign in to NotchAI to use your vault.", true);
      throw new UnavailableError(OFFLINE);
    }
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  }

  private async call<T>(path: string, init: RequestInit = {}, accept: number[] = []): Promise<T & { _status?: number }> {
    const { status, body } = await this.raw(path, init);
    if (status >= 200 && status < 300) return body;
    if (accept.includes(status)) return { ...body, _status: status };
    const msg = (body as { error?: string }).error;
    if (status === 401) throw new UnavailableError("Sign in to NotchAI to use your vault.", true);
    if (status === 429) throw new UnavailableError(msg ?? "Too many attempts. Wait a few minutes.", false, 5 * 60_000);
    if (status === 503) throw new UnavailableError(msg ?? "The vault isn't available right now.");
    if (status >= 500) throw new UnavailableError("NotchAI had a problem. Try again in a moment.");
    throw Object.assign(new Error(msg ?? `Something went wrong (HTTP ${status}).`), { status });
  }

  async readHeader() {
    const r = await this.call<{ exists: boolean; header: Header | null; version: number; usedBytes: number; quotaBytes: number; plan: string }>("/v1/vault");
    const info: VaultInfo = { usedBytes: r.usedBytes, quotaBytes: r.quotaBytes, plan: r.plan };
    return r.exists && r.header ? { header: r.header, version: r.version, info } : { header: null, version: 0 as const, info };
  }

  async writeHeader(h: Header, version: number) {
    try {
      return (await this.call<{ version: number }>("/v1/vault/header", { method: "PUT", body: JSON.stringify({ header: h, version }) })).version;
    } catch (e) {
      if ((e as { status?: number }).status === 409) throw new ConflictError();
      throw e;
    }
  }

  async pepper() {
    const b = Buffer.from((await this.call<{ pepper: string }>("/v1/vault/pepper", { method: "POST" })).pepper, "base64");
    if (b.length !== 32) throw new UnavailableError("The vault key from the server was malformed.");
    return b;
  }

  private async download(url: string, headers?: Record<string, string>): Promise<Response> {
    let lastErr: unknown;
    for (let i = 0; i < 3; i++) {
      try {
        return await fetch(url, { headers, signal: AbortSignal.timeout(120_000) });
      } catch (e) {
        lastErr = e;
      }
    }
    throw new UnavailableError(OFFLINE + (lastErr ? "" : ""));
  }

  private async signedGet(name: string): Promise<{ url: string; size: number; ver: number } | null> {
    const r = await this.call<{ url: string; size: number; ver: number }>(`/v1/vault/blob/${name}`, {}, [404]);
    return r._status === 404 ? null : r;
  }

  async readIndex() {
    const g = await this.signedGet("index");
    if (!g) return null;
    const res = await this.download(g.url);
    if (!res.ok) throw new UnavailableError("Couldn't load your vault. Try again.");
    return { buf: Buffer.from(await res.arrayBuffer()), ver: g.ver };
  }

  /** Announce → upload to the signed URL → verify. */
  private async upload(name: string, size: number, send: (u: Signed) => Promise<number>, expectVer?: number): Promise<{ ver: number }> {
    let start: { upload: Signed } & { _status?: number };
    try {
      start = await this.call("/v1/vault/blob", { method: "POST", body: JSON.stringify({ name, size, expectVer }) });
    } catch (e) {
      if (name === "index" && (e as { status?: number }).status === 409) throw new ConflictError();
      throw e;
    }
    let code: number;
    try {
      code = await send(start.upload);
    } catch (e) {
      if (e instanceof UnavailableError) throw e;
      throw new UnavailableError("The upload was interrupted. Check your connection and try again.");
    }
    if (code < 200 || code >= 300) throw new UnavailableError("The upload didn't go through. Try again.");
    try {
      return await this.call<{ ver: number }>(`/v1/vault/blob/${name}/complete`, { method: "POST" });
    } catch (e) {
      if (name === "index" && (e as { status?: number }).status === 409) throw new ConflictError();
      throw e;
    }
  }

  private put = (buf: Buffer) => async (u: Signed) => (await fetch(u.url, { method: "PUT", headers: u.headers, body: new Uint8Array(buf), signal: AbortSignal.timeout(10 * 60_000) })).status;

  async writeIndex(buf: Buffer, ver: number) {
    return (await this.upload("index", buf.length, this.put(buf), ver)).ver;
  }
  async putBlob(id: string, buf: Buffer) {
    await this.upload(id, buf.length, this.put(buf));
  }
  async putBlobFile(id: string, path: string, size: number) {
    if ((await stat(path)).size !== size) throw new Error("The encrypted file changed while uploading.");
    await this.upload(id, size, (u) => uploadFile(u, path, size));
  }

  async readBlob(id: string) {
    const g = await this.signedGet(id);
    if (!g) throw new Error("That item is missing from your vault.");
    const res = await this.download(g.url);
    if (!res.ok) throw new UnavailableError("Couldn't load that item. Try again.");
    return Buffer.from(await res.arrayBuffer());
  }

  async reader(id: string): Promise<Reader> {
    let g = await this.signedGet(id);
    if (!g) throw new Error("That item is missing from your vault.");
    const size = g.size;
    const cache = new Map<number, Buffer>();
    const block = async (i: number): Promise<Buffer> => {
      const hit = cache.get(i);
      if (hit) return hit;
      const from = i * BLOCK;
      const to = Math.min(size, from + BLOCK) - 1;
      let res = await this.download(g!.url, { range: `bytes=${from}-${to}` });
      if (res.status === 403) {
        g = await this.signedGet(id); // the signed URL expired: get a new one
        if (!g) throw new Error("That item is missing from your vault.");
        res = await this.download(g.url, { range: `bytes=${from}-${to}` });
      }
      if (!res.ok) throw new UnavailableError("Couldn't load that item. Try again.");
      let buf = Buffer.from(await res.arrayBuffer());
      if (res.status === 200 && buf.length > to - from + 1) buf = buf.subarray(from, to + 1); // storage ignored the range
      cache.set(i, buf);
      if (cache.size > 6) cache.delete(cache.keys().next().value as number);
      return buf;
    };
    return {
      size,
      async read(pos: number, len: number) {
        const parts: Buffer[] = [];
        const end = Math.min(size, pos + len);
        for (let i = Math.floor(pos / BLOCK); i * BLOCK < end; i++) {
          const b = await block(i);
          parts.push(b.subarray(Math.max(0, pos - i * BLOCK), Math.min(b.length, end - i * BLOCK)));
        }
        return Buffer.concat(parts);
      },
      close() {
        cache.clear();
      },
    };
  }

  async removeBlob(id: string) {
    await this.call(`/v1/vault/blob/${id}`, { method: "DELETE" });
  }
  async destroy() {
    await this.call("/v1/vault", { method: "DELETE" });
  }
}
