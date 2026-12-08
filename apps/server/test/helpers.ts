import { createServer, type Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Drives the real request handler in-process, and a real HTTP server for the signed-URL storage endpoint. */

export interface Res {
  status: number;
  headers: Record<string, string>;
  text: string;
  json: any;
}

export async function makeHarness() {
  const { handle } = await import("../src/app.js");
  const storage = await import("../src/storage.js");
  const dir = mkdtempSync(join(tmpdir(), "notch-store-"));
  let origin = "http://127.0.0.1:0";
  const store = new storage.LocalStore(dir, () => origin);
  storage.setObjectStore(store);
  const server: Server = createServer((req, res) => void store.serve(req, res));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  async function call(method: string, path: string, o: { body?: unknown; raw?: string; auth?: string | null; headers?: Record<string, string>; ip?: string; query?: Record<string, string> } = {}): Promise<Res> {
    const out: Res = { status: 0, headers: {}, text: "", json: undefined };
    const headers: Record<string, string | undefined> = { host: "share.test", ...o.headers };
    if (o.auth !== null) headers.authorization = `Bearer ${o.auth ?? "dev"}`;
    await handle(
      {
        method,
        path,
        query: o.query ?? {},
        headers,
        body: o.raw ?? (o.body !== undefined ? JSON.stringify(o.body) : ""),
        ip: o.ip ?? "203.0.113.7",
        userAgent: "test",
        signal: new AbortController().signal,
      },
      {
        start(status, h) {
          out.status = status;
          out.headers = Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v]));
        },
        write(c) {
          out.text += c;
        },
        end() {},
      },
    );
    try {
      out.json = JSON.parse(out.text);
    } catch {
      /* html or empty */
    }
    return out;
  }

  /** Uploads bytes exactly like the desktop app: a PUT to the signed URL. */
  async function upload(u: { url: string; headers: Record<string, string> }, bytes: Buffer) {
    const r = await fetch(u.url, { method: "PUT", headers: u.headers, body: new Uint8Array(bytes) });
    return r.status;
  }

  /** Follows a storage redirect and returns the bytes. */
  async function fetchRedirect(res: Res) {
    assertRedirect(res);
    const r = await fetch(res.headers.location);
    return { status: r.status, bytes: Buffer.from(await r.arrayBuffer()), headers: r.headers };
  }

  function assertRedirect(res: Res) {
    if (res.status !== 302 || !res.headers.location) throw new Error(`expected a redirect, got ${res.status}: ${res.text.slice(0, 120)}`);
  }

  return { call, upload, fetchRedirect, store, close: () => server.close() };
}
