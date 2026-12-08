import { existsSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { DropError } from "./job-types";
import { unpacked } from "./paths";
import type { TaskName, TaskPayload, TaskResult } from "./worker-tasks";

/**
 * Runs a task from worker-tasks.ts on a worker thread so the main process (and therefore every window's IPC)
 * stays responsive. The bundled worker is out/main/drop-worker.js; under unit tests (no bundle) tasks run inline.
 */

export interface TaskOptions {
  signal: AbortSignal;
  onProgress?(stage: string, percent?: number): void;
  timeoutMs?: number;
}

/** Packaged builds unpack out/main (see electron-builder asarUnpack) so the worker and native addons load from disk. */
function workerFile() {
  const p = join(__dirname, "drop-worker.js");
  const up = unpacked(p);
  if (up !== p && existsSync(up)) return up;
  return existsSync(p) ? p : null;
}

export async function runTask<N extends TaskName>(task: N, payload: TaskPayload<N>, o: TaskOptions): Promise<TaskResult<N>> {
  if (o.signal.aborted) throw new DropError("Cancelled.", "cancelled");
  const file = workerFile();
  if (!file) {
    const { TASKS } = await import("./worker-tasks");
    const fn = TASKS[task] as unknown as (p: TaskPayload<N>, pr: (s: string, p?: number) => void) => Promise<TaskResult<N>>;
    return fn(payload, (s, p) => o.onProgress?.(s, p));
  }
  return new Promise((resolve, reject) => {
    const w = new Worker(file, { workerData: { task, payload }, resourceLimits: { maxOldGenerationSizeMb: 3072 } });
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      o.signal.removeEventListener("abort", onAbort);
      fn();
      void w.terminate();
    };
    const onAbort = () => done(() => reject(new DropError("Cancelled.", "cancelled")));
    o.signal.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => done(() => reject(new DropError("This took too long and was stopped.", "limit"))), o.timeoutMs ?? 15 * 60_000);
    w.on("message", (m: { type: string; stage?: string; percent?: number; value?: unknown; message?: string; code?: string }) => {
      if (m.type === "progress") o.onProgress?.(m.stage ?? "", m.percent);
      else if (m.type === "result") done(() => resolve(m.value as TaskResult<N>));
      else if (m.type === "error") done(() => reject(new DropError(m.message ?? "Processing failed.", (m.code as DropError["code"]) ?? "invalid")));
    });
    w.on("error", (err) => done(() => reject(new DropError(/heap|memory/i.test(err.message) ? "The file is too large to process in memory." : err.message, "limit"))));
    w.on("exit", (code) => done(() => reject(new DropError(`Processing stopped unexpectedly (code ${code}).`, "tool"))));
  });
}
