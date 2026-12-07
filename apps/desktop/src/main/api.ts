import type { WebContents } from "electron";
import { store } from "./store";
import { apiFetch, AuthRequiredError } from "./auth";
import type { AssistantMode, ChatEvent, ChatTurn, HealthInfo, ProviderId, ProviderModel, ProviderResult, TranscribeSession } from "../shared/types";
import { PROVIDERS } from "../shared/types";
import { getKey, setKey } from "./secrets";
import { listModels, streamWithProvider, suggestModel } from "./providers";
import { systemPrompt } from "./prompts";

/**
 * Client for the NotchAI cloud API. Lives in the main process so account tokens never reach renderer
 * JavaScript, and so there are no CORS concerns. Every call is made as the signed-in user (see auth.ts).
 * Chat replies are relayed to the renderer as IPC events.
 */

const active = new Map<string, AbortController>();

async function errorText(res: Response) {
  try {
    const j = (await res.json()) as { error?: string };
    return j.error ?? `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

export async function health(): Promise<HealthInfo> {
  try {
    const res = await apiFetch("/v1/status", { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return { ok: false, error: res.status === 401 ? "Sign in to use NotchAI." : await errorText(res) };
    return (await res.json()) as HealthInfo;
  } catch (err) {
    if (err instanceof AuthRequiredError) return { ok: false, error: "Sign in to use NotchAI." };
    return { ok: false, error: "Can't reach NotchAI right now. Check your internet connection." };
  }
}

export async function transcribeSession(purpose: "dictation" | "prompter"): Promise<TranscribeSession> {
  const languageCode = store().getSettings().language;
  let res: Response;
  try {
    res = await apiFetch("/v1/transcribe/session", { method: "POST", body: JSON.stringify({ languageCode, purpose }), signal: AbortSignal.timeout(8000) });
  } catch (err) {
    if (err instanceof AuthRequiredError) throw err;
    throw new Error("Can't reach NotchAI right now. Check your internet connection.");
  }
  if (!res.ok) throw new Error(await errorText(res));
  return (await res.json()) as TranscribeSession;
}

export async function startChat(sender: WebContents, id: string, mode: AssistantMode, messages: ChatTurn[]) {
  const emit = (ev: ChatEvent) => {
    if (!sender.isDestroyed()) sender.send("chat:event", ev);
  };
  const abort = new AbortController();
  active.set(id, abort);
  const ai = store().getSettings().ai;
  if (ai.provider !== "notchai") {
    await startDirectChat(emit, id, abort, ai.provider, mode, messages);
    return;
  }
  try {
    const res = await apiFetch("/v1/chat", { method: "POST", body: JSON.stringify({ mode, messages }), signal: abort.signal });
    if (!res.ok || !res.body) {
      emit({ id, type: "error", message: await errorText(res) });
      return;
    }
    // Minimal SSE parser: events are separated by a blank line.
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    let finished = false;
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
        if (name === "delta") emit({ id, type: "delta", text: payload.text });
        else if (name === "meta") emit({ id, type: "meta", modelId: payload.modelId });
        else if (name === "error") {
          finished = true;
          emit({ id, type: "error", message: payload.message });
        } else if (name === "done") {
          finished = true;
          emit({ id, type: "done" });
        }
      }
    }
    if (!finished) emit({ id, type: "error", message: "The connection ended early. Please try again." });
  } catch (err) {
    if (abort.signal.aborted) emit({ id, type: "done" });
    else if (err instanceof AuthRequiredError) emit({ id, type: "error", message: err.message });
    else emit({ id, type: "error", message: "Can't reach NotchAI right now. Check your internet connection." });
  } finally {
    active.delete(id);
  }
}

export function cancelChat(id: string) {
  active.get(id)?.abort();
}

// ---------- bring-your-own-key providers ----------

async function startDirectChat(
  emit: (ev: ChatEvent) => void,
  id: string,
  abort: AbortController,
  provider: Exclude<ProviderId, "notchai">,
  mode: AssistantMode,
  messages: ChatTurn[],
) {
  const { ai } = store().getSettings();
  const info = PROVIDERS.find((p) => p.id === provider)!;
  try {
    const apiKey = await getKey(provider);
    if (!apiKey && !info.keyOptional) {
      emit({ id, type: "error", message: `Add your ${info.name} API key in Settings → AI model.` });
      return;
    }
    const model = ai.models[provider];
    if (!model) {
      emit({ id, type: "error", message: `Choose a ${info.name} model in Settings → AI model.` });
      return;
    }
    emit({ id, type: "meta", modelId: model });
    await streamWithProvider({
      provider,
      apiKey,
      model,
      baseUrl: ai.customBaseUrl,
      system: systemPrompt(mode),
      turns: messages,
      signal: abort.signal,
      onDelta: (text) => emit({ id, type: "delta", text }),
    });
    emit({ id, type: "done" });
  } catch (err) {
    if (abort.signal.aborted) emit({ id, type: "done" });
    else emit({ id, type: "error", message: (err as Error).message });
  } finally {
    active.delete(id);
  }
}

/** Validate a key by listing the provider's models; the key is stored only if the provider accepts it. */
export async function connectProvider(provider: Exclude<ProviderId, "notchai">, key: string): Promise<ProviderResult> {
  const trimmed = key.trim();
  const info = PROVIDERS.find((p) => p.id === provider);
  if (!info) return { ok: false, error: "Unknown provider" };
  if (!trimmed && !info.keyOptional) return { ok: false, error: "Paste an API key first." };
  try {
    const models = await listModels(provider, trimmed || null, store().getSettings().ai.customBaseUrl);
    if (trimmed) await setKey(provider, trimmed);
    adoptModel(provider, models);
    return { ok: true, models };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

export async function providerModels(provider: Exclude<ProviderId, "notchai">): Promise<ProviderResult> {
  try {
    const models = await listModels(provider, await getKey(provider), store().getSettings().ai.customBaseUrl);
    adoptModel(provider, models);
    return { ok: true, models };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/** Keep the user's model if the provider still offers it, otherwise pick a sensible default. */
function adoptModel(provider: ProviderId, models: ProviderModel[]) {
  const current = store().getSettings().ai.models[provider];
  if (current && models.some((m) => m.id === current)) return;
  const pick = suggestModel(provider, models);
  if (pick) store().updateSettings({ ai: { models: { [provider]: pick } } });
}
