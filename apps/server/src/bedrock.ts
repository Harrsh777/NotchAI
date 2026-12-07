import {
  BedrockRuntimeClient,
  ConverseStreamCommand,
  type Message,
} from "@aws-sdk/client-bedrock-runtime";
import { config } from "./config.js";

const client = new BedrockRuntimeClient({ region: config.bedrock.region });

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

export interface StreamHandlers {
  onModel(modelId: string): void;
  onDelta(text: string): void;
}

export interface StreamResult {
  modelId: string;
  inputTokens?: number;
  outputTokens?: number;
  stopReason?: string;
}

/** Bedrock requires strictly alternating turns that start with a user turn. */
function toBedrockMessages(turns: ChatTurn[]): Message[] {
  const out: Message[] = [];
  for (const t of turns) {
    const text = t.text.trim();
    if (!text) continue;
    const last = out[out.length - 1];
    if (last && last.role === t.role) {
      last.content!.push({ text });
    } else {
      out.push({ role: t.role, content: [{ text }] });
    }
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

/**
 * Streams a reply, walking the configured model chain. We only fall back if a model fails
 * *before* producing any text, so the user never sees a half answer from one model glued to another.
 */
export async function streamChat(
  system: string,
  turns: ChatTurn[],
  handlers: StreamHandlers,
  signal: AbortSignal,
): Promise<StreamResult> {
  const messages = toBedrockMessages(turns);
  if (!messages.length) throw new Error("No user message provided");

  let lastError: unknown;
  for (const modelId of config.bedrock.models) {
    let produced = false;
    try {
      const res = await client.send(
        new ConverseStreamCommand({
          modelId,
          system: [{ text: system }],
          messages,
          inferenceConfig: { maxTokens: config.bedrock.maxTokens, temperature: 0.5 },
        }),
        { abortSignal: signal },
      );
      handlers.onModel(modelId);
      const result: StreamResult = { modelId };
      for await (const ev of res.stream ?? []) {
        const delta = ev.contentBlockDelta?.delta?.text;
        if (delta) {
          produced = true;
          handlers.onDelta(delta);
        }
        if (ev.messageStop) result.stopReason = ev.messageStop.stopReason;
        if (ev.metadata?.usage) {
          result.inputTokens = ev.metadata.usage.inputTokens;
          result.outputTokens = ev.metadata.usage.outputTokens;
        }
        const streamErr =
          ev.internalServerException ?? ev.modelStreamErrorException ?? ev.throttlingException ?? ev.validationException;
        if (streamErr) throw streamErr;
      }
      return result;
    } catch (err) {
      if (signal.aborted) throw err;
      lastError = err;
      if (produced) throw err; // don't splice two models' answers together
      console.warn(`[bedrock] ${modelId} failed (${(err as Error).name}); trying next model`);
    }
  }
  throw lastError ?? new Error("No Bedrock model configured");
}
