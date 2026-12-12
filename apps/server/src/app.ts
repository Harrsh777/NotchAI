import { config } from "./config.js";
import { streamChat, type ChatTurn } from "./bedrock.js";
import { presignTranscribe, SUPPORTED_LANGUAGES } from "./transcribe.js";
import { isMode, systemPrompt } from "./modes.js";
import { isTask, taskMaxTokens, taskPrompt } from "./doctasks.js";
import { authenticate, checkLimits } from "./security.js";
import { audit, listAudit } from "./audit.js";
import * as auth from "./auth.js";
import * as sync from "./sync.js";
import * as billing from "./billing.js";
import * as share from "./share.js";
import * as vault from "./vault.js";
import * as mail from "./mail.js";
import * as admin from "./admin.js";
import { handlePublic } from "./sharepub.js";
import { HttpError, json, parseBody, SECURITY_HEADERS, type Request, type Sink } from "./http.js";

export { MAX_BODY_BYTES, type Request, type Sink } from "./http.js";

/**
 * Transport-neutral request handling, shared by the local Node server (index.ts) and AWS Lambda (lambda.ts).
 * Logs request metadata only. Prompt and answer content is never logged.
 */

const MAX_TURNS = 40;
const MAX_TURN_CHARS = 12_000;
const MAX_TOTAL_CHARS = 120_000;

function parseTurns(raw: unknown): ChatTurn[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new HttpError(400, "messages must be a non-empty array");
  let total = 0;
  let images = 0;
  return raw.slice(-MAX_TURNS).map((m: any) => {
    if ((m?.role !== "user" && m?.role !== "assistant") || typeof m?.text !== "string") {
      throw new HttpError(400, "each message needs role (user|assistant) and text");
    }
    const text = m.text.slice(0, MAX_TURN_CHARS);
    total += text.length;
    if (total > MAX_TOTAL_CHARS) throw new HttpError(413, "Conversation too long");
    if (m.image === undefined) return { role: m.role, text };
    if (m.role !== "user" || typeof m.image !== "string" || !/^data:image\/(png|jpeg|webp);base64,/.test(m.image)) {
      throw new HttpError(400, "image must be a base64 PNG, JPEG or WebP data URL on a user message");
    }
    if (++images > 1) throw new HttpError(400, "Only one image per request");
    return { role: m.role, text, image: m.image };
  });
}

async function chat(req: Request, sink: Sink, sub: string) {
  const body = parseBody(req.body);
  const turns = parseTurns(body.messages);
  const mode = isMode(body.mode) ? body.mode : "general";
  const limited = await checkLimits("chat", sub, billing.planMultiplier(await billing.planFor(sub)));
  if (limited) {
    await audit({ event: "rate_limited", ip: req.ip, ua: req.userAgent, sub, ok: false, detail: { kind: "chat" } });
    return json(sink, 429, { error: limited });
  }

  sink.start(200, { "content-type": "text/event-stream", "x-accel-buffering": "no", ...SECURITY_HEADERS });
  const event = (name: string, data: unknown) => sink.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
  const started = Date.now();
  try {
    const result = await streamChat(
      systemPrompt(mode),
      turns,
      { onModel: (modelId) => event("meta", { modelId }), onDelta: (text) => event("delta", { text }) },
      req.signal,
    );
    event("done", result);
    await audit({ event: "chat", ip: req.ip, ua: req.userAgent, sub, detail: { mode, model: result.modelId, in: result.inputTokens, out: result.outputTokens, ms: Date.now() - started } });
  } catch (err) {
    if (!req.signal.aborted) {
      console.error(JSON.stringify({ route: "chat", error: (err as Error).name, message: (err as Error).message }));
      event("error", { message: "The AI service is unavailable right now. Please try again." });
      await audit({ event: "chat", ip: req.ip, ua: req.userAgent, sub, ok: false, detail: { error: (err as Error).name } });
    }
  } finally {
    sink.end();
  }
}

// NotchDrop document tasks: one document chunk (already split by the app) plus a task id.
const MAX_TASK_CHARS = 100_000;

async function task(req: Request, sink: Sink, sub: string) {
  const body = parseBody(req.body);
  if (!isTask(body.task)) throw new HttpError(400, "Unknown task");
  if (typeof body.text !== "string" || !body.text.trim()) throw new HttpError(400, "text is required");
  if (body.text.length > MAX_TASK_CHARS) throw new HttpError(413, "This part of the document is too long. Update NotchAI and try again.");
  const instruction = typeof body.instruction === "string" ? body.instruction.slice(0, 12_000) : undefined;
  let image: string | undefined;
  if (body.image !== undefined) {
    if (typeof body.image !== "string" || !/^data:image\/(png|jpeg|webp);base64,/.test(body.image)) throw new HttpError(400, "image must be a base64 PNG, JPEG or WebP data URL");
    image = body.image;
  }
  const limited = await checkLimits("task", sub, billing.planMultiplier(await billing.planFor(sub)));
  if (limited) {
    await audit({ event: "rate_limited", ip: req.ip, ua: req.userAgent, sub, ok: false, detail: { kind: "task" } });
    return json(sink, 429, { error: limited });
  }
  sink.start(200, { "content-type": "text/event-stream", "x-accel-buffering": "no", ...SECURITY_HEADERS });
  const event = (name: string, data: unknown) => sink.write(`event: ${name}
data: ${JSON.stringify(data)}

`);
  const started = Date.now();
  try {
    const result = await streamChat(
      taskPrompt(body.task, instruction),
      [{ role: "user", text: `<document>
${body.text}
</document>`, ...(image ? { image } : {}) }],
      { onModel: (modelId) => event("meta", { modelId }), onDelta: (text) => event("delta", { text }) },
      req.signal,
      { maxTokens: taskMaxTokens(body.task, config.bedrock.taskMaxTokens), temperature: body.task === "translate" || body.task === "qa" ? 0.2 : 0.4 },
    );
    event("done", result);
    await audit({ event: "task", ip: req.ip, ua: req.userAgent, sub, detail: { task: body.task, model: result.modelId, in: result.inputTokens ?? 0, out: result.outputTokens ?? 0, ms: Date.now() - started, image: !!image } });
  } catch (err) {
    if (!req.signal.aborted) {
      console.error(JSON.stringify({ route: "task", error: (err as Error).name, message: (err as Error).message }));
      event("error", { message: "The AI service is unavailable right now. Please try again." });
      await audit({ event: "task", ip: req.ip, ua: req.userAgent, sub, ok: false, detail: { task: body.task, error: (err as Error).name } });
    }
  } finally {
    sink.end();
  }
}

async function transcribeSession(req: Request, sink: Sink, sub: string) {
  const body = parseBody(req.body);
  const limited = await checkLimits("voice", sub, billing.planMultiplier(await billing.planFor(sub)));
  if (limited) {
    await audit({ event: "rate_limited", ip: req.ip, ua: req.userAgent, sub, ok: false, detail: { kind: "voice" } });
    return json(sink, 429, { error: limited });
  }
  const lang = (SUPPORTED_LANGUAGES as readonly string[]).includes(body.languageCode) ? body.languageCode : "en-US";
  const purpose = body.purpose === "prompter" || body.purpose === "file" ? body.purpose : "dictation";
  const speakers = purpose === "file" && body.speakers === true;
  json(sink, 200, await presignTranscribe(lang, purpose, speakers));
  await audit({ event: "voice_session", ip: req.ip, ua: req.userAgent, sub, detail: { lang, purpose, speakers } });
}

export async function handle(req: Request, sink: Sink) {
  try {
    const { method, path } = req;
    if (method === "GET" && (path === "/health" || path === "/")) {
      return json(sink, 200, { ok: true, auth: !!config.cognito.userPoolId || config.devAuth });
    }

    // ----- public: account creation and sign-in (rate-limited by IP and email) -----
    if (method === "POST" && path.startsWith("/v1/auth/")) {
      if (path === "/v1/auth/signup") return await auth.signup(req, sink);
      if (path === "/v1/auth/confirm") return await auth.confirm(req, sink);
      if (path === "/v1/auth/resend") return await auth.resend(req, sink);
      if (path === "/v1/auth/login") return await auth.login(req, sink);
      if (path === "/v1/auth/forgot") return await auth.forgot(req, sink);
      if (path === "/v1/auth/reset") return await auth.reset(req, sink);
      if (path === "/v1/auth/token") return await auth.exchangeToken(req, sink);
      if (path === "/v1/auth/refresh") return await auth.refresh(req, sink);
    }

    // ----- public: admin dashboard sign-in (only an admin account ever receives a token) -----
    if (method === "POST" && path === "/v1/admin/login") return await admin.login(req, sink);

    // ----- public: Razorpay webhooks (authenticated by HMAC signature, not by a user token) -----
    if (method === "POST" && path === "/v1/billing/webhook") return await billing.webhook(req, sink);
    if (method === "POST" && path === "/v1/billing/verify") return await billing.verify(req, sink);

    // ----- public: NotchShare pages (the link's token is the capability) and the OAuth return for NotchMail -----
    if (path.startsWith("/s/") && (await handlePublic(req, sink))) return;
    if (method === "GET" && path.startsWith("/oauth/callback/")) return await mail.oauthCallback(req, sink, path.slice("/oauth/callback/".length).replace(/\/+$/, ""));

    // ----- everything else needs a valid Cognito access token -----
    const who = await authenticate(req.headers.authorization);
    if (!who) {
      await audit({ event: "unauthorized", ip: req.ip, ua: req.userAgent, ok: false, detail: { path } });
      return json(sink, 401, { error: "Please sign in." });
    }
    const token = req.headers.authorization!.slice(7).trim();

    if (method === "POST" && path === "/v1/auth/logout") return await auth.logout(req, sink, who.sub);
    if (method === "GET" && path === "/v1/me") return json(sink, 200, await auth.me(token, who.sub));
    if (method === "GET" && path === "/v1/status") return json(sink, 200, { ok: true, models: config.bedrock.models, transcribe: true, languages: SUPPORTED_LANGUAGES });
    if (method === "GET" && path === "/v1/audit") return json(sink, 200, { events: await listAudit(who.sub) });
    if (method === "POST" && path === "/v1/chat") return await chat(req, sink, who.sub);
    if (method === "POST" && path === "/v1/task") return await task(req, sink, who.sub);
    if (method === "POST" && path === "/v1/transcribe/session") return await transcribeSession(req, sink, who.sub);
    if (method === "GET" && path === "/v1/billing") return await billing.status(req, sink, who.sub);
    if (method === "POST" && path === "/v1/billing/subscribe") return await billing.subscribe(req, sink, who.sub);
    if (method === "POST" && path === "/v1/billing/cancel") return await billing.cancel(req, sink, who.sub);
    if (method === "GET" && path === "/v1/sync") return await sync.pull(req, sink, who.sub);
    if (method === "POST" && path === "/v1/sync") return await sync.push(req, sink, who.sub);
    if (method === "DELETE" && path === "/v1/sync") return await sync.deleteData(req, sink, who.sub);
    if (method === "DELETE" && path === "/v1/account") return await sync.deleteAccount(req, sink, who.sub, token);
    if (await admin.route(req, sink, who.sub)) return;
    if (await share.route(req, sink, who.sub)) return;
    if (await vault.route(req, sink, who.sub)) return;
    if (await mail.route(req, sink, who.sub)) return;
    json(sink, 404, { error: "Not found" });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) console.error(JSON.stringify({ route: req.path, error: (err as Error).name, message: (err as Error).message }));
    try {
      json(sink, status, { error: status === 500 ? "Something went wrong. Please try again." : (err as Error).message });
    } catch {
      sink.end(); // headers already sent
    }
  }
}
