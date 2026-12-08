import type { AiUsage } from "../../shared/drop";
import type { ChatTurn, ProviderId } from "../../shared/types";
import { estimateTokens } from "./ai-ops";
import { DropError, type AiClient, type AiRequest } from "./job-types";
import { taskPrompt, type Task } from "./task-prompts";

/**
 * AI for NotchDrop. Two transports, same behaviour:
 *  - NotchAI (default): POST /v1/task on the NotchAI API → Amazon Bedrock. AWS credentials never exist on the PC.
 *  - Bring-your-own-key: straight from this PC to the user's provider (Anthropic, OpenAI, Gemini, OpenAI-compatible).
 * Both get per-request timeouts, retries for transient failures (only while nothing has streamed yet, so answers
 * are never spliced together) and usage accounting.
 */

export const REQUEST_TIMEOUT_MS = 180_000;
const RETRY_DELAYS = [1200, 3500];

export type Fetcher = (path: string, init: RequestInit) => Promise<Response>;

export interface DirectStreamer {
  (o: { provider: Exclude<ProviderId, "notchai">; system: string; turns: ChatTurn[]; signal: AbortSignal; onDelta(text: string): void }): Promise<void>;
}

class TransientError extends Error {}

/** Some models wrap a whole Markdown answer in a ```markdown fence; the UI renders Markdown itself. */
export function unwrapFence(text: string) {
  const m = /^\s*```(?:markdown|md|text)?[ \t]*\r?\n([\s\S]*?)\r?\n```\s*$/i.exec(text);
  return m ? m[1] : text;
}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(new DropError("Cancelled.", "cancelled"));
      },
      { once: true },
    );
  });
}

function timeoutSignal(parent: AbortSignal, ms: number) {
  return AbortSignal.any([parent, AbortSignal.timeout(ms)]);
}

async function errorText(res: Response) {
  try {
    const j = (await res.json()) as { error?: string };
    return j.error ?? `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

/** Calls `attempt` with retries for transient failures. `produced()` reports whether any text was streamed. */
async function withRetries<T>(signal: AbortSignal, attempt: () => Promise<T>, produced: () => boolean): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await attempt();
    } catch (err) {
      if (signal.aborted) throw new DropError("Cancelled.", "cancelled");
      const transient = err instanceof TransientError || (err instanceof Error && (err.name === "TimeoutError" || /fetch failed|ECONNRESET|ETIMEDOUT|network/i.test(err.message)));
      if (!transient || produced() || i >= RETRY_DELAYS.length) {
        if (err instanceof DropError) throw err;
        if (err instanceof Error && err.name === "TimeoutError") throw new DropError("The AI took too long to answer. Please try again.", "cloud");
        throw new DropError(err instanceof Error ? err.message : String(err), "cloud");
      }
      await sleep(RETRY_DELAYS[i], signal);
    }
  }
}

/** NotchAI cloud: SSE stream of meta/delta/done/error events. */
export function serverAiClient(fetcher: Fetcher, onUsage?: (u: AiUsage, provider: string) => void): AiClient {
  const provider = "NotchAI (Amazon Bedrock)";
  return {
    provider,
    async complete(req: AiRequest, o) {
      let text = "";
      const usage = await withRetries(
        o.signal,
        async () => {
          text = "";
          const signal = timeoutSignal(o.signal, REQUEST_TIMEOUT_MS);
          let res: Response;
          try {
            res = await fetcher("/v1/task", { method: "POST", body: JSON.stringify({ task: req.task, text: req.text, instruction: req.instruction, image: req.image }), signal });
          } catch (err) {
            if ((err as Error)?.name === "AuthRequiredError" || /sign in/i.test((err as Error)?.message ?? "")) throw new DropError((err as Error).message, "cloud");
            throw err;
          }
          if (res.status === 429 || res.status >= 500) throw new TransientError(await errorText(res));
          if (!res.ok || !res.body) throw new DropError(await errorText(res), "cloud");
          const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
          let buf = "";
          let result: { inputTokens?: number; outputTokens?: number } | null = null;
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += value;
            let sep: number;
            while ((sep = buf.indexOf("\n\n")) >= 0) {
              const raw = buf.slice(0, sep);
              buf = buf.slice(sep + 2);
              const name = /^event: (.+)$/m.exec(raw)?.[1];
              const data = /^data: (.+)$/m.exec(raw)?.[1];
              if (!name || !data) continue;
              const payload = JSON.parse(data);
              if (name === "delta") {
                text += payload.text;
                o.onDelta?.(payload.text);
              } else if (name === "error") {
                if (!text) throw new TransientError(payload.message);
                throw new DropError(payload.message, "cloud");
              } else if (name === "done") result = payload;
            }
          }
          if (!result) {
            if (!text) throw new TransientError("The connection ended early.");
            throw new DropError("The connection ended early. Please try again.", "cloud");
          }
          const u: AiUsage = result.inputTokens
            ? { requests: 1, inputTokens: result.inputTokens ?? 0, outputTokens: result.outputTokens ?? 0 }
            : { requests: 1, inputTokens: estimateTokens(req.text), outputTokens: estimateTokens(text), estimated: true };
          return u;
        },
        () => text.length > 0 && !!o.onDelta,
      );
      if (!text.trim()) throw new DropError("The AI returned an empty answer. Please try again.", "cloud");
      onUsage?.(usage, provider);
      return { text: unwrapFence(text), usage };
    },
  };
}

/** Bring-your-own-key: the same task prompts, sent directly to the user's provider. */
export function directAiClient(providerId: Exclude<ProviderId, "notchai">, name: string, stream: DirectStreamer, onUsage?: (u: AiUsage, provider: string) => void): AiClient {
  return {
    provider: name,
    async complete(req, o) {
      let text = "";
      await withRetries(
        o.signal,
        async () => {
          text = "";
          const signal = timeoutSignal(o.signal, REQUEST_TIMEOUT_MS);
          try {
            await stream({
              provider: providerId,
              system: taskPrompt(req.task as Task, req.instruction),
              turns: [{ role: "user", text: `<document>\n${req.text}\n</document>`, ...(req.image ? { image: req.image } : {}) }],
              signal,
              onDelta: (d) => {
                text += d;
                o.onDelta?.(d);
              },
            });
          } catch (err) {
            const msg = (err as Error)?.message ?? "";
            if (/rate-limiting|returned an error \(5\d\d\)|Can't reach/i.test(msg)) throw new TransientError(msg);
            throw err;
          }
        },
        () => text.length > 0 && !!o.onDelta,
      );
      if (!text.trim()) throw new DropError("The AI returned an empty answer. Please try again.", "cloud");
      const usage: AiUsage = { requests: 1, inputTokens: estimateTokens(req.text), outputTokens: estimateTokens(text), estimated: true };
      onUsage?.(usage, name);
      return { text: unwrapFence(text), usage };
    },
  };
}
