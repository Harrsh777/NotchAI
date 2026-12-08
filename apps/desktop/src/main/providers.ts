import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { ApiError as GeminiApiError, GoogleGenAI } from "@google/genai";
import type { ChatTurn, ProviderId, ProviderModel } from "../shared/types";

/**
 * Direct, bring-your-own-key chat providers. Requests go from this PC straight to the provider;
 * nothing passes through the NotchAI server.
 */

export interface StreamOptions {
  provider: Exclude<ProviderId, "notchai">;
  apiKey: string | null;
  model: string;
  baseUrl: string;
  system: string;
  turns: ChatTurn[];
  signal: AbortSignal;
  onDelta(text: string): void;
}

export class ProviderError extends Error {}

/** Providers want strictly alternating turns starting with the user. */
function normalizeTurns(turns: ChatTurn[]): ChatTurn[] {
  const out: ChatTurn[] = [];
  for (const t of turns) {
    const text = t.text.trim();
    if (!text && !t.image) continue;
    const last = out[out.length - 1];
    if (last && last.role === t.role) {
      last.text = [last.text, text].filter(Boolean).join("\n\n");
      if (t.image) last.image = t.image;
    } else out.push({ role: t.role, text, ...(t.image ? { image: t.image } : {}) });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

function splitDataUrl(url: string) {
  const m = /^data:(image\/(?:png|jpeg|gif|webp));base64,(.+)$/.exec(url);
  return m ? { mediaType: m[1] as "image/png" | "image/jpeg" | "image/gif" | "image/webp", data: m[2] } : null;
}

// ---------- Anthropic ----------

// Server-side refusal fallback ("default" routing) is supported on these models.
const ANTHROPIC_FALLBACK_MODELS = new Set(["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"]);
// `effort` errors on pre-4.6 Sonnet/Haiku; current models all accept it.
const supportsEffort = (m: string) => !/claude-(sonnet|haiku)-4-5|claude-3/.test(m);

async function streamAnthropic(o: StreamOptions) {
  const client = new Anthropic({ apiKey: o.apiKey ?? undefined, maxRetries: 1 });
  const stream = client.beta.messages.stream(
    {
      model: o.model,
      max_tokens: 8000,
      system: o.system,
      messages: normalizeTurns(o.turns).map((t) => {
        const img = t.image ? splitDataUrl(t.image) : null;
        if (!img) return { role: t.role, content: t.text };
        return {
          role: t.role,
          content: [
            { type: "image" as const, source: { type: "base64" as const, media_type: img.mediaType, data: img.data } },
            ...(t.text ? [{ type: "text" as const, text: t.text }] : []),
          ],
        };
      }),
      // Short notch answers: low effort keeps latency down. Thinking stays adaptive (the default).
      ...(supportsEffort(o.model) ? { output_config: { effort: "low" as const } } : {}),
      // If the model declines on safety grounds, let the API retry on a fallback model in the same call.
      ...(ANTHROPIC_FALLBACK_MODELS.has(o.model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    },
    { signal: o.signal },
  );
  for await (const ev of stream) {
    if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") o.onDelta(ev.delta.text);
  }
  const final = await stream.finalMessage();
  if (final.stop_reason === "refusal") throw new ProviderError("Claude declined to answer that request.");
  if (final.stop_reason === "max_tokens") o.onDelta("…");
}

// ---------- OpenAI & OpenAI-compatible ----------

function openaiClient(o: Pick<StreamOptions, "provider" | "apiKey" | "baseUrl">) {
  return new OpenAI({
    apiKey: o.apiKey || "not-needed", // local servers like Ollama ignore the key
    baseURL: o.provider === "custom" ? o.baseUrl : undefined,
    maxRetries: 1,
  });
}

async function streamOpenAI(o: StreamOptions) {
  const stream = await openaiClient(o).chat.completions.create(
    {
      model: o.model,
      stream: true,
      messages: [
        { role: "system", content: o.system },
        ...normalizeTurns(o.turns).map((t): OpenAI.Chat.ChatCompletionMessageParam =>
          t.role === "user" && t.image
            ? { role: "user", content: [{ type: "image_url", image_url: { url: t.image } }, ...(t.text ? [{ type: "text" as const, text: t.text }] : [])] }
            : { role: t.role, content: t.text },
        ),
      ],
    },
    { signal: o.signal },
  );
  for await (const chunk of stream) {
    const d = chunk.choices[0]?.delta?.content;
    if (d) o.onDelta(d);
  }
}

// ---------- Gemini ----------

async function streamGemini(o: StreamOptions) {
  const ai = new GoogleGenAI({ apiKey: o.apiKey ?? undefined });
  const res = await ai.models.generateContentStream({
    model: o.model,
    contents: normalizeTurns(o.turns).map((t) => {
      const img = t.image ? splitDataUrl(t.image) : null;
      return {
        role: t.role === "assistant" ? "model" : "user",
        parts: [...(img ? [{ inlineData: { mimeType: img.mediaType, data: img.data } }] : []), ...(t.text ? [{ text: t.text }] : [])],
      };
    }),
    config: { systemInstruction: o.system, abortSignal: o.signal },
  });
  for await (const chunk of res) {
    const t = chunk.text;
    if (t) o.onDelta(t);
  }
}

export async function streamWithProvider(o: StreamOptions) {
  try {
    if (o.provider === "anthropic") return await streamAnthropic(o);
    if (o.provider === "gemini") return await streamGemini(o);
    return await streamOpenAI(o);
  } catch (err) {
    if (o.signal.aborted) throw err;
    throw new ProviderError(friendlyError(o.provider, err, o.model));
  }
}

// ---------- model lists (also validates the key) ----------

const OPENAI_NON_CHAT = /embedding|whisper|tts|dall-e|davinci|babbage|moderation|audio|realtime|transcribe|image|search|computer|codex/i;

export async function listModels(provider: Exclude<ProviderId, "notchai">, apiKey: string | null, baseUrl: string): Promise<ProviderModel[]> {
  try {
    if (provider === "anthropic") {
      const client = new Anthropic({ apiKey: apiKey ?? undefined, maxRetries: 1 });
      const out: ProviderModel[] = [];
      for await (const m of client.models.list({ limit: 100 })) out.push({ id: m.id, label: m.display_name });
      return out;
    }
    if (provider === "gemini") {
      const ai = new GoogleGenAI({ apiKey: apiKey ?? undefined });
      const out: ProviderModel[] = [];
      const pager = await ai.models.list({ config: { pageSize: 100 } });
      for await (const m of pager) {
        const id = (m.name ?? "").replace(/^models\//, "");
        if (!id || !m.supportedActions?.includes("generateContent") || /embedding|tts|image|aqa/i.test(id)) continue;
        out.push({ id, label: m.displayName || id });
      }
      return out;
    }
    const client = openaiClient({ provider, apiKey, baseUrl });
    const models: { id: string; created: number }[] = [];
    for await (const m of client.models.list()) models.push({ id: m.id, created: m.created ?? 0 });
    return models
      .filter((m) => provider === "custom" || !OPENAI_NON_CHAT.test(m.id))
      .sort((a, b) => b.created - a.created)
      .map((m) => ({ id: m.id, label: m.id }));
  } catch (err) {
    throw new ProviderError(friendlyError(provider, err));
  }
}

/** Pick a sensible default after a key is connected; the user can change it. */
export function suggestModel(provider: ProviderId, models: ProviderModel[]): string | undefined {
  const ids = models.map((m) => m.id);
  if (provider === "anthropic") return ids.includes("claude-opus-5-5") ? "claude-opus-5-5" : ids[0];
  if (provider === "gemini") return ids.find((id) => /flash/.test(id) && !/lite|preview|exp/.test(id)) ?? ids[0];
  return ids[0];
}

// ---------- errors ----------

const NAMES: Record<Exclude<ProviderId, "notchai">, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  gemini: "Google Gemini",
  custom: "The AI server",
};

function friendlyError(provider: Exclude<ProviderId, "notchai">, err: unknown, model?: string): string {
  const name = NAMES[provider];
  if (err instanceof ProviderError) return err.message;

  if (err instanceof Anthropic.AuthenticationError || err instanceof OpenAI.AuthenticationError) return `${name} rejected your API key. Update it in Settings → AI model.`;
  if (err instanceof Anthropic.PermissionDeniedError || err instanceof OpenAI.PermissionDeniedError) return `Your ${name} key doesn't have access to ${model ?? "this model"}.`;
  if (err instanceof Anthropic.NotFoundError || err instanceof OpenAI.NotFoundError) return `${name} couldn't find the model "${model ?? ""}". Pick another in Settings → AI model.`;
  if (err instanceof Anthropic.RateLimitError || err instanceof OpenAI.RateLimitError) return `${name} is rate-limiting your key. Wait a moment, or check your plan's limits.`;
  if (err instanceof Anthropic.APIConnectionError || err instanceof OpenAI.APIConnectionError)
    return provider === "custom" ? "Can't reach the AI server at the base URL in Settings. Is it running?" : `Can't reach ${name}. Check your internet connection.`;
  if (err instanceof Anthropic.APIError || err instanceof OpenAI.APIError) return `${name} returned an error (${err.status ?? "unknown"}). Please try again.`;

  if (err instanceof GeminiApiError) {
    if (err.status === 400 && /api key/i.test(err.message)) return `${name} rejected your API key. Update it in Settings → AI model.`;
    if (err.status === 401 || err.status === 403) return `Your ${name} key doesn't have access to ${model ?? "this model"}.`;
    if (err.status === 404) return `${name} couldn't find the model "${model ?? ""}". Pick another in Settings → AI model.`;
    if (err.status === 429) return `${name} is rate-limiting your key. Wait a moment, or check your quota.`;
    return `${name} returned an error (${err.status}). Please try again.`;
  }
  return `Couldn't get an answer from ${name}. Please try again.`;
}
