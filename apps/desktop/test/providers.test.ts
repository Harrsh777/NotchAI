import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { listModels, streamWithProvider, suggestModel } from "../src/main/providers.ts";

// A tiny OpenAI-compatible server (like Ollama / LM Studio) to test the "custom" provider end to end, offline.
let server: Server;
let baseUrl = "";
let lastBody: any = null;

before(async () => {
  server = createServer(async (req, res) => {
    if (req.headers.authorization === "Bearer bad-key") {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "invalid key", type: "invalid_request_error" } }));
      return;
    }
    if (req.method === "GET" && req.url?.endsWith("/models")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ object: "list", data: [{ id: "llama-old", object: "model", created: 1, owned_by: "x" }, { id: "llama-new", object: "model", created: 2, owned_by: "x" }] }));
      return;
    }
    if (req.method === "POST" && req.url?.endsWith("/chat/completions")) {
      let raw = "";
      for await (const c of req) raw += c;
      lastBody = JSON.parse(raw);
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const piece of ["Hello", " from", " Luma"]) {
        res.write(`data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: { content: piece }, finish_reason: null }] })}\n\n`);
      }
      res.end("data: [DONE]\n\n");
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});
after(() => server.close());

test("custom provider: lists models newest first and suggests one", async () => {
  const models = await listModels("custom", null, baseUrl);
  assert.deepEqual(models.map((m) => m.id), ["llama-new", "llama-old"]);
  assert.equal(suggestModel("custom", models), "llama-new");
});

test("custom provider: streams deltas, sends system prompt and merged alternating turns", async () => {
  const deltas: string[] = [];
  await streamWithProvider({
    provider: "custom",
    apiKey: null,
    model: "llama-new",
    baseUrl,
    system: "SYS",
    turns: [
      { role: "assistant", text: "dangling" },
      { role: "user", text: "a" },
      { role: "user", text: "b" },
    ],
    signal: new AbortController().signal,
    onDelta: (t) => deltas.push(t),
  });
  assert.equal(deltas.join(""), "Hello from Luma");
  assert.deepEqual(lastBody.messages, [
    { role: "system", content: "SYS" },
    { role: "user", content: "a\n\nb" },
  ]);
});

test("custom provider: bad key gives a friendly message", async () => {
  await assert.rejects(listModels("custom", "bad-key", baseUrl), /rejected your API key/);
});

test("unreachable custom server gives a friendly message", async () => {
  await assert.rejects(listModels("custom", null, "http://127.0.0.1:9/v1"), /Can't reach the AI server/);
});

test("suggests claude-opus-5-5 for Anthropic when available", () => {
  assert.equal(suggestModel("anthropic", [{ id: "claude-haiku-5-5", label: "" }, { id: "claude-opus-5-5", label: "" }]), "claude-opus-5-5");
});

// Live checks against the real APIs with an obviously fake key (no user data is sent). Skipped offline.
const live = process.env.NOTCH_LIVE_TESTS === "1";
for (const provider of ["anthropic", "openai", "gemini"] as const) {
  test(`${provider}: invalid key is rejected with a friendly message`, { skip: !live }, async () => {
    await assert.rejects(listModels(provider, "invalid-test-key-0000", ""), /rejected your API key|doesn't have access/);
  });
}
