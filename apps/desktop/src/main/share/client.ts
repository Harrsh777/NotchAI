import { randomUUID } from "node:crypto";
import { mkdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ShareCreateRequest, ShareItem, ShareOptions, ShareOutcome, SharePreview, ShareProgress } from "../../shared/share";
import { sha256File, TransferError, uploadFile, uniqueNames, zipFiles } from "./transfer";

/**
 * NotchShare client. Talks to the NotchAI API (`api`), uploads straight to storage with the one-use signed URL the
 * API hands out, and remembers each link's URL locally: the server keeps only a hash of the token, so this PC is
 * where "Copy link" gets its answer.
 */

export interface UrlStore {
  get(id: string): string | undefined;
  set(id: string, url: string): void;
  delete(id: string): void;
  clear(): void;
}

export interface ShareDeps {
  api(path: string, init?: RequestInit): Promise<Response>;
  urls: UrlStore;
  /** A dropped file by its opaque id. */
  file(id: string): { path: string; name: string; size: number } | undefined;
  tempDir(): string;
  /** Opens a URL in the user's browser. */
  openExternal(url: string): Promise<void>;
}

/** The server said no, with a message fit for the user. */
export class ShareError extends Error {
  constructor(message: string, public status = 0, public signIn = false) {
    super(message);
  }
}

const OFFLINE = "Can't reach NotchAI right now. Check your internet connection.";
const MAX_FILE_FALLBACK = 500 * 1024 * 1024;

export class ShareClient {
  constructor(private d: ShareDeps) {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await this.d.api(path, { ...init, signal: init.signal ?? AbortSignal.timeout(30_000) });
    } catch (err) {
      if ((err as Error).name === "AuthRequiredError") throw new ShareError("Sign in to NotchAI to share files.", 401, true);
      throw new ShareError(OFFLINE);
    }
    const body = (await res.json().catch(() => ({}))) as { error?: string } & Record<string, unknown>;
    if (!res.ok) throw new ShareError(body.error ?? `Something went wrong (HTTP ${res.status}).`, res.status, res.status === 401);
    return body as T;
  }

  private withUrl(s: Omit<ShareItem, "url">): ShareItem {
    return { ...s, url: this.d.urls.get(s.id) ?? null };
  }

  async list(): Promise<ShareItem[]> {
    const r = await this.call<{ shares: Omit<ShareItem, "url">[] }>("/v1/share");
    return r.shares.map((s) => this.withUrl(s));
  }

  /** Uploads and publishes. Reports progress; honours `signal`. */
  async create(req: ShareCreateRequest, onProgress: (p: ShareProgress) => void, signal: AbortSignal): Promise<ShareOutcome> {
    const work = join(this.d.tempDir(), `share-${randomUUID()}`);
    try {
      const settings = { allowDownload: req.options.allowDownload, expires: req.options.expires, password: req.options.password || undefined, maxDownloads: req.options.maxDownloads || undefined, title: req.options.title?.trim() || undefined };
      onProgress({ stage: "preparing", text: "Preparing…" });

      if (req.text !== undefined) {
        const r = await this.call<{ share: Omit<ShareItem, "url">; url: string }>("/v1/share", { method: "POST", body: JSON.stringify({ kind: "text", name: req.name || "Shared text", text: req.text, settings }), signal });
        return this.finish(r.share, r.url);
      }

      const files = (req.fileIds ?? []).map((id) => this.d.file(id)).filter((f): f is NonNullable<typeof f> => !!f);
      if (!files.length) return { ok: false, error: "Those files are no longer available. Drop them again." };
      let path = files[0].path;
      let name = files[0].name;
      let size = files[0].size;
      if (files.length > 1) {
        // Several files travel as one ZIP.
        await mkdir(work, { recursive: true });
        const bundle = join(work, "bundle.zip");
        const total = files.reduce((n, f) => n + f.size, 0);
        if (total > MAX_FILE_FALLBACK * 4) return { ok: false, error: "That's too much to share at once." };
        size = await zipFiles(files, bundle, (done, all) => onProgress({ stage: "preparing", text: `Bundling ${files.length} files…`, percent: Math.round((done / Math.max(1, all)) * 100) }), signal);
        path = bundle;
        name = `${(req.name || `${files.length} files`).replace(/\.zip$/i, "").replace(/[\\/:*?"<>|]/g, "_")}.zip`;
      } else {
        size = (await stat(path)).size;
      }

      onProgress({ stage: "preparing", text: "Checking the file…" });
      const checksum = await sha256File(path, signal);
      const created = await this.call<{ share: { id: string }; upload: { url: string; headers: Record<string, string> } }>("/v1/share", { method: "POST", body: JSON.stringify({ kind: "file", name, size, checksum, settings }), signal });

      onProgress({ stage: "uploading", text: "Uploading securely…", percent: 0 });
      let status = 0;
      for (let attempt = 0; ; attempt++) {
        try {
          status = await uploadFile(created.upload, path, size, (sent) => onProgress({ stage: "uploading", text: "Uploading securely…", percent: Math.min(99, Math.round((sent / size) * 100)) }), signal);
          break;
        } catch (err) {
          if (!(err instanceof TransferError && err.retryable) || attempt >= 1 || signal.aborted) throw err;
          onProgress({ stage: "uploading", text: "Connection dropped. Retrying…" });
        }
      }
      if (status < 200 || status >= 300) throw new ShareError(status === 403 ? "The upload link expired. Try again." : `The upload was refused (HTTP ${status}).`);

      onProgress({ stage: "finalizing", text: "Creating your link…" });
      const done = await this.call<{ share: Omit<ShareItem, "url">; url: string }>(`/v1/share/${created.share.id}/complete`, { method: "POST", signal });
      return this.finish(done.share, done.url);
    } catch (err) {
      if (signal.aborted) return { ok: false, error: "Cancelled." };
      if (err instanceof ShareError) return { ok: false, error: err.message, signIn: err.signIn };
      if (err instanceof TransferError) return { ok: false, error: err.message };
      return { ok: false, error: (err as Error).message || "Couldn't create the link." };
    } finally {
      void rm(work, { recursive: true, force: true }).catch(() => {});
    }
  }

  private finish(share: Omit<ShareItem, "url">, url: string): ShareOutcome {
    this.d.urls.set(share.id, url);
    return { ok: true, share: { ...share, url }, url };
  }

  async update(id: string, patch: Partial<Pick<ShareOptions, "allowDownload" | "title" | "maxDownloads">> & { password?: string | null; expires?: ShareOptions["expires"]; extendBy?: Exclude<ShareOptions["expires"], "never">; maxDownloads?: number | null }): Promise<ShareItem> {
    const r = await this.call<{ share: Omit<ShareItem, "url"> }>(`/v1/share/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });
    return this.withUrl(r.share);
  }

  async revoke(id: string): Promise<ShareItem> {
    const r = await this.call<{ share: Omit<ShareItem, "url"> }>(`/v1/share/${encodeURIComponent(id)}/revoke`, { method: "POST" });
    return this.withUrl(r.share);
  }

  async remove(id: string): Promise<void> {
    await this.call(`/v1/share/${encodeURIComponent(id)}`, { method: "DELETE" });
    this.d.urls.delete(id);
  }

  /** Deletes every file and link this account has in sharing (the "delete everything" button). */
  async removeAll(): Promise<void> {
    await this.call("/v1/share", { method: "DELETE" });
    this.d.urls.clear();
  }

  /** A new link for a share this PC no longer has the URL of. The old URL stops working. */
  async newLink(id: string): Promise<ShareItem> {
    const r = await this.call<{ share: Omit<ShareItem, "url">; url: string }>(`/v1/share/${encodeURIComponent(id)}/rotate`, { method: "POST" });
    this.d.urls.set(id, r.url);
    return { ...r.share, url: r.url };
  }

  /** A short-lived URL to save the stored file back to this PC. */
  async downloadInfo(id: string): Promise<{ url: string; name: string; size: number }> {
    return this.call(`/v1/share/${encodeURIComponent(id)}/download`);
  }

  /** Shows the shared content: images and text in the app, everything else in the browser. */
  async preview(id: string): Promise<SharePreview> {
    const r = await this.call<{ kind: string | null; url?: string | null; text?: string }>(`/v1/share/${encodeURIComponent(id)}/preview`);
    if (r.kind === "text") return { kind: "text", text: r.text ?? "" };
    if (!r.kind || !r.url) return { kind: "none", reason: "There's no preview for this type of file." };
    if (r.kind === "image") {
      const res = await fetch(r.url, { signal: AbortSignal.timeout(30_000) }).catch(() => null);
      const len = Number(res?.headers.get("content-length") ?? 0);
      if (res?.ok && len <= 12 * 1024 * 1024) {
        const buf = Buffer.from(await res.arrayBuffer());
        return { kind: "image", dataUrl: `data:${res.headers.get("content-type")?.split(";")[0] ?? "image/png"};base64,${buf.toString("base64")}` };
      }
    }
    await this.d.openExternal(r.url);
    return { kind: "opened" };
  }
}

export { uniqueNames };
