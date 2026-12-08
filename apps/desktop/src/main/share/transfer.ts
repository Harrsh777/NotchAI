import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import { basename, dirname, extname } from "node:path";
import { Zip, ZipPassThrough } from "fflate";

/** File transfer helpers that need no Electron: hashing, bundling several files into one ZIP, streaming upload. */

export class TransferError extends Error {
  constructor(message: string, public retryable = false) {
    super(message);
  }
}

export async function sha256File(path: string, signal?: AbortSignal): Promise<string> {
  const h = createHash("sha256");
  for await (const chunk of createReadStream(path, { highWaterMark: 1 << 20 })) {
    if (signal?.aborted) throw new TransferError("Cancelled.");
    h.update(chunk as Buffer);
  }
  return h.digest("hex");
}

/** Unique file names inside a bundle: a.pdf, a (2).pdf, a (3).pdf … */
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((raw) => {
    const name = raw.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_") || "file";
    const key = name.toLowerCase();
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n === 1) return name;
    const ext = extname(name);
    return `${name.slice(0, name.length - ext.length)} (${n})${ext}`;
  });
}

/** Streams several files into one ZIP without holding them in memory. Stored, not recompressed: sharing is about speed. */
export async function zipFiles(files: { path: string; name: string }[], out: string, onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<number> {
  await mkdir(dirname(out), { recursive: true });
  const total = (await Promise.all(files.map((f) => stat(f.path)))).reduce((n, s) => n + s.size, 0);
  const names = uniqueNames(files.map((f) => f.name));
  const sink = createWriteStream(out);
  let done = 0;
  let failed: Error | null = null;
  const zip = new Zip((err, chunk, final) => {
    if (err) failed = err;
    else sink.write(chunk);
    if (final) sink.end();
  });
  const closed = new Promise<void>((resolve, reject) => {
    sink.on("close", resolve);
    sink.on("error", reject);
  });
  try {
    for (let i = 0; i < files.length; i++) {
      const entry = new ZipPassThrough(names[i]);
      zip.add(entry);
      for await (const chunk of createReadStream(files[i].path, { highWaterMark: 1 << 20 })) {
        if (signal?.aborted) throw new TransferError("Cancelled.");
        if (failed) throw failed;
        entry.push(chunk as Buffer, false);
        done += (chunk as Buffer).length;
        onProgress?.(done, total);
        // Let the sink drain so memory stays flat for multi-gigabyte inputs.
        if (sink.writableLength > 32 << 20) await new Promise<void>((r) => sink.once("drain", () => r()));
      }
      entry.push(new Uint8Array(0), true);
    }
    zip.end();
    await closed;
  } catch (err) {
    sink.destroy();
    throw err;
  }
  if (failed) throw failed;
  return (await stat(out)).size;
}

/**
 * PUT a file to a signed URL, streaming from disk with progress. Exact content-length (it is part of the signature).
 * Resolves with the HTTP status; callers decide what that means.
 */
export function uploadFile(
  target: { url: string; headers: Record<string, string> },
  path: string,
  size: number,
  onProgress?: (sent: number) => void,
  signal?: AbortSignal,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const u = new URL(target.url);
    const lib = u.protocol === "https:" ? https : http;
    if (u.protocol !== "https:" && !/^(127\.0\.0\.1|localhost|\[::1\])$/.test(u.hostname)) {
      return reject(new TransferError("Refusing to upload over an unencrypted connection."));
    }
    const headers: Record<string, string> = { ...target.headers, "content-length": String(size) };
    const req = lib.request(u, { method: "PUT", headers }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode ?? 0));
    });
    const stream = createReadStream(path, { highWaterMark: 256 * 1024 });
    let sent = 0;
    let last = 0;
    stream.on("data", (c) => {
      sent += (c as Buffer).length;
      const now = Date.now();
      if (now - last > 120 || sent === size) {
        last = now;
        onProgress?.(sent);
      }
    });
    const abort = () => {
      stream.destroy();
      req.destroy(new TransferError("Cancelled."));
    };
    if (signal) {
      if (signal.aborted) return abort();
      signal.addEventListener("abort", abort, { once: true });
    }
    stream.on("error", (e) => {
      req.destroy();
      reject(new TransferError(`Couldn't read ${basename(path)}: ${e.message}`));
    });
    req.on("error", (e) => reject(e instanceof TransferError ? e : new TransferError("The upload was interrupted. Check your connection and try again.", true)));
    req.setTimeout(10 * 60_000, () => req.destroy(new TransferError("The upload timed out.", true)));
    stream.pipe(req);
  });
}
