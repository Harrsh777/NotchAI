import { randomUUID } from "node:crypto";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import type { DropJobRequest, JobOutput, JobProgress, JobResult } from "../../shared/drop";
import type { Settings } from "../../shared/types";
import { ACTIONS, actionAllowed, normalizeOptions } from "./catalog";
import { detectFile } from "./detect";
import { HANDLERS } from "./handlers";
import { DropError, type AiClient, type DocSession, type JobCtx, type SpeechClient } from "./job-types";
import { dropTempRoot, uniquePath } from "./paths";
import { getFile } from "./registry";
import { openSession } from "./session";
import { imageMeta } from "./processors/image";
import { mediaMeta } from "./processors/media";
import { runTask } from "./worker-client";

/**
 * Job runner: validation, consent enforcement, private temp folders, time limits, cancellation, duplicate
 * prevention, output validation and previews. Handlers only do the processing.
 */

export interface JobEnv {
  settings(): Settings;
  outDir(): string;
  ai(): AiClient;
  speech(): SpeechClient;
  progress(p: JobProgress): void;
  done(r: JobResult): void;
}

interface Running {
  key: string;
  abort: AbortController;
}

const running = new Map<string, Running>();
/** Every file NotchDrop produced in this session: the only paths Open / Show / Save As accept. */
const produced = new Set<string>();

export const isProduced = (p: string) => produced.has(resolve(p));

const LONG_ACTIONS = /^(audio|video)\./;

/** What the file extension of an output must look like inside. */
const EXPECT: Record<string, string[]> = {
  png: ["PNG"], jpg: ["JPEG"], jpeg: ["JPEG"], webp: ["WEBP"], pdf: ["PDF"], docx: ["DOCX"], xlsx: ["XLSX"], zip: ["ZIP"],
  mp3: ["MP3"], wav: ["WAV"], flac: ["FLAC"], m4a: ["M4A", "MP4"], ogg: ["OGG"], mp4: ["MP4"], mov: ["MOV", "MP4"], mkv: ["MKV"], webm: ["WEBM"], gif: ["GIF"],
};

async function validateOutput(path: string): Promise<JobOutput> {
  const st = await stat(path).catch(() => null);
  if (!st || !st.isFile()) throw new DropError("The output file wasn't created.", "tool");
  if (st.size === 0) throw new DropError("The output file came out empty.", "tool");
  const ext = extname(path).slice(1).toLowerCase();
  const name = path.split(/[\\/]/).pop()!;
  const det = await detectFile(path, name);
  const want = EXPECT[ext];
  if (want && !want.includes(det.format)) throw new DropError(`The ${ext.toUpperCase()} output didn't validate (looks like ${det.format}).`, "tool");
  if (!want && det.kind !== "document" && det.kind !== "spreadsheet") throw new DropError(`The output ${name} didn't validate.`, "tool");
  return { path, name, size: st.size, mime: det.mime };
}

async function preview(o: JobOutput): Promise<string | undefined> {
  const ext = extname(o.path).slice(1).toLowerCase();
  const signal = AbortSignal.timeout(15_000);
  try {
    if (["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) return (await imageMeta(o.path, ext.toUpperCase())).thumb;
    if (ext === "pdf") return (await runTask("pdf.info", { path: o.path }, { signal })).thumb;
    if (["mp4", "mov", "mkv", "webm"].includes(ext)) return (await mediaMeta(o.path, signal)).thumb;
  } catch {
    /* previews are optional */
  }
  return undefined;
}

async function dirSize(dir: string): Promise<number> {
  let total = 0;
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = join(dir, e.name);
    total += e.isDirectory() ? await dirSize(p) : ((await stat(p).catch(() => null))?.size ?? 0);
  }
  return total;
}

export function runJob(req: DropJobRequest & { consent?: boolean }, env: JobEnv): { jobId: string } | { error: string } {
  const def = ACTIONS[req.action];
  const handler = HANDLERS[req.action];
  if (!def || !handler) return { error: "That action isn't available." };
  const regs = (Array.isArray(req.fileIds) ? req.fileIds : []).map((id) => getFile(String(id)));
  if (!regs.length || regs.some((r) => !r)) return { error: "These files are no longer available. Drop them again." };
  const files = regs.map((r) => r!);
  if (files.some((f) => f.info.issue)) return { error: "One of these files can't be processed." };
  if (!actionAllowed(req.action, files.map((f) => f.info))) return { error: `“${def.label}” doesn't apply to ${files.length > 1 ? "these files" : "this file"}.` };
  const settings = env.settings();
  // Consent is asked in the UI; the main process refuses cloud work without it, so a UI bug can't leak a document.
  if (def.cloud && settings.drop.cloudConsent !== "always" && req.consent !== true) return { error: "Cloud processing needs your permission first." };
  const options = normalizeOptions(def, req.options ?? {});
  const key = JSON.stringify([req.action, req.fileIds, options]);
  for (const [id, r] of running) if (r.key === key) return { jobId: id };

  const jobId = randomUUID();
  const abort = new AbortController();
  running.set(jobId, { key, abort });
  const started = Date.now();
  const limit = setTimeout(() => abort.abort(new DropError("This took too long and was stopped.", "limit")), LONG_ACTIONS.test(req.action) ? 4 * 3600_000 : 45 * 60_000);
  const created: string[] = [];
  const work = join(dropTempRoot(), "jobs", jobId);
  const outDir = env.outDir();

  void (async () => {
    let result: JobResult;
    try {
      await mkdir(work, { recursive: true });
      await mkdir(outDir, { recursive: true });
      const ctx: JobCtx = {
        jobId,
        files,
        options,
        signal: abort.signal,
        work,
        outDir,
        outPath: async (name, dir) => {
          const p = await uniquePath(dir ?? outDir, name);
          created.push(p);
          return p;
        },
        progress: (stage, percent) => env.progress({ jobId, stage, percent: percent === undefined ? undefined : Math.max(0, Math.min(100, Math.round(percent))) }),
        ai: env.ai(),
        speech: env.speech(),
        settings,
        openSession: (s: DocSession) => openSession(s),
      };
      ctx.progress("Starting…");
      const r = await handler(ctx);
      if (abort.signal.aborted) throw new DropError("Cancelled.", "cancelled");
      ctx.progress("Checking the result…");
      const outputs: JobOutput[] = [];
      for (const f of r.files ?? []) outputs.push(await validateOutput(f));
      await Promise.all(outputs.slice(0, 8).map(async (o) => (o.preview = await preview(o))));
      for (const o of outputs) produced.add(resolve(o.path));
      if (typeof r.stats?.folder === "string") produced.add(resolve(r.stats.folder));
      if (!outputs.length && !r.text && !r.entries && !r.session && !r.stats?.folder) throw new DropError("Nothing was produced.", "tool");
      result = { jobId, ok: true, outputs, text: r.text, textFormat: r.textFormat, textName: r.textName, entries: r.entries, stats: r.stats, session: r.session, usage: r.usage, warnings: r.warnings, ms: Date.now() - started };
    } catch (err) {
      const cancelled = abort.signal.aborted && !(abort.signal.reason instanceof DropError && abort.signal.reason.code === "limit");
      const e = abort.signal.reason instanceof DropError ? abort.signal.reason : (err as Error);
      // Never leave half-written outputs behind. Every path in `created` was a fresh, unused name from ctx.outPath.
      for (const p of created) await rm(p, { recursive: true, force: true }).catch(() => {});
      result = { jobId, ok: false, cancelled, error: cancelled ? "Cancelled." : (e?.message ?? "Processing failed."), outputs: [], ms: Date.now() - started };
      if (!cancelled) console.error(JSON.stringify({ drop: req.action, error: (err as Error)?.name, message: (err as Error)?.message }));
    } finally {
      clearTimeout(limit);
      running.delete(jobId);
      await rm(work, { recursive: true, force: true }).catch(() => {});
    }
    env.done(result);
  })();
  return { jobId };
}

export function cancelJob(jobId: string) {
  running.get(jobId)?.abort.abort();
}

export function cancelAllJobs() {
  for (const r of running.values()) r.abort.abort();
}

/** Settings → Privacy: remove every temporary NotchDrop file (job folders, dropped text). Outputs are kept. */
export async function clearTemp(): Promise<number> {
  const root = dropTempRoot();
  const size = await dirSize(root);
  const active = new Set(running.keys());
  for (const e of await readdir(join(root, "jobs")).catch(() => [])) if (!active.has(e)) await rm(join(root, "jobs", e), { recursive: true, force: true }).catch(() => {});
  await rm(join(root, "dropped-text"), { recursive: true, force: true }).catch(() => {});
  return Math.max(0, size - (await dirSize(root)));
}
