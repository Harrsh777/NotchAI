import { parentPort, workerData } from "node:worker_threads";
import { TASKS, type TaskName } from "./worker-tasks";

/**
 * Background worker for CPU-heavy parsing (PDF text/rendering, ZIP inflation, Office XML). One worker per job:
 * cancelling a job terminates its worker, which stops the work immediately and frees its memory.
 */

const port = parentPort!;
const { task, payload } = workerData as { task: TaskName; payload: unknown };

const progress = (stage: string, percent?: number) => port.postMessage({ type: "progress", stage, percent });

(async () => {
  try {
    const fn = TASKS[task] as (p: unknown, progress: (stage: string, percent?: number) => void) => Promise<unknown>;
    if (!fn) throw new Error(`Unknown worker task: ${task}`);
    const value = await fn(payload, progress);
    port.postMessage({ type: "result", value });
  } catch (err) {
    const e = err as Error & { code?: string };
    port.postMessage({ type: "error", message: e?.message ?? String(err), code: e?.code, name: e?.name });
  }
})();
