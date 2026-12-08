import {
  BedrockRuntimeClient,
  ConverseStreamCommand,
  type ContentBlock,
  type Message,
} from "@aws-sdk/client-bedrock-runtime";
import { config } from "./config.js";

const client = new BedrockRuntimeClient({ region: config.bedrock.region });

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
  /** Base64-encoded image data with media type (e.g., "data:image/png;base64,...") */
  image?: string;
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

function imageBlock(dataUrl: string): ContentBlock | null {
  const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(dataUrl);
  return m ? { image: { format: m[1] as "png" | "jpeg" | "webp", source: { bytes: Buffer.from(m[2], "base64") } } } : null;
}

/** Bedrock requires strictly alternating turns that start with a user turn. */
function toBedrockMessages(turns: ChatTurn[]): Message[] {
  const out: Message[] = [];
  for (const t of turns) {
    const text = t.text.trim();
    const img = t.image ? imageBlock(t.image) : null;
    const blocks: ContentBlock[] = [...(img ? [img] : []), ...(text ? [{ text }] : [])];
    if (!blocks.length) continue;
    const last = out[out.length - 1];
    if (last && last.role === t.role) last.content!.push(...blocks);
    else out.push({ role: t.role, content: blocks });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

/**
 * Streams a reply, walking the configured model chain. We only fall back if a model fails
 * *before* producing any text, so the user never sees a half answer from one model glued to another.
 */
export interface StreamOptions {
  maxTokens?: number;
  temperature?: number;
}

const TRANSIENT = new Set(["ThrottlingException", "ServiceUnavailableException", "InternalServerException", "ModelNotReadyException", "TimeoutError"]);
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

export async function streamChat(
  system: string,
  turns: ChatTurn[],
  handlers: StreamHandlers,
  signal: AbortSignal,
  options: StreamOptions = {},
): Promise<StreamResult> {
  const messages = toBedrockMessages(turns);
  if (!messages.length) throw new Error("No user message provided");

  const { models, visionModel } = config.bedrock;
  const chain = visionModel && turns.some((t) => t.image) ? [visionModel, ...models.filter((m) => m !== visionModel)] : models;
  let lastError: unknown;
  for (const modelId of chain) {
   for (let attempt = 0; attempt < 2; attempt++) {
    let produced = false;
    try {
      const res = await client.send(
        new ConverseStreamCommand({
          modelId,
          system: [{ text: system }],
          messages,
          inferenceConfig: { maxTokens: options.maxTokens ?? config.bedrock.maxTokens, temperature: options.temperature ?? 0.5 },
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
      // A throttled/busy model gets one more try after a short pause before we fall back.
      if (attempt === 0 && TRANSIENT.has((err as Error).name)) {
        await sleep(800 + Math.random() * 700, signal);
        continue;
      }
      console.warn(`[bedrock] ${modelId} failed (${(err as Error).name}); trying next model`);
      break;
    }
   }
  }
  throw lastError ?? new Error("No Bedrock model configured");
}
