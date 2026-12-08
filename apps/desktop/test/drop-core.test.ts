import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { buildIndex, chunkPages, retrieve, runLongTask, splitText, tagPages, translatePieces, WHOLE_DOC_CHARS } from "../src/main/drop/ai-ops";
import { serverAiClient, directAiClient } from "../src/main/drop/ai-client";
import { configureRoots } from "../src/main/drop/paths";
import { registerPaths, registerText } from "../src/main/drop/registry";
import { runJob, isProduced, clearTemp } from "../src/main/drop/jobs";
import { openSession, ask } from "../src/main/drop/session";
import type { AiClient, DocPage } from "../src/main/drop/job-types";
import type { JobResult } from "../src/shared/drop";
import { DEFAULT_SETTINGS } from "../src/shared/types";

const root = mkdtempSync(join(tmpdir(), "drop-core-"));
configureRoots(join(root, "temp"), join(root, "cache"));

function sse(events: [string, unknown][], status = 200) {
  const body = events.map(([n, d]) => `event: ${n}\ndata: ${JSON.stringify(d)}\n\n`).join("");
  return new Response(body, { status, headers: { "content-type": "text/event-stream" } });
}

const pages = (n: number, per = 800): DocPage[] =>
  Array.from({ length: n }, (_, i) => ({ n: i + 1, text: `Page ${i + 1} talks about topic${i + 1}. `.repeat(Math.ceil(per / 30)) }));

// ---------- ai-ops ----------

test("splitText keeps pieces under the limit and loses nothing", () => {
  const text = Array.from({ length: 200 }, (_, i) => `Sentence number ${i} is here.`).join(" ") + "\n\n" + "x".repeat(5000);
  const parts = splitText(text, 1000);
  assert.ok(parts.every((p) => p.length <= 1000));
  assert.equal(parts.join("").replace(/\s/g, "").length, text.replace(/\s/g, "").length);
});

test("chunkPages keeps page markers and stays under budget", () => {
  const chunks = chunkPages(pages(50), 5000);
  assert.ok(chunks.length > 5);
  assert.ok(chunks.every((c) => c.text.length <= 5000));
  assert.deepEqual(chunks.flatMap((c) => c.pages), Array.from({ length: 50 }, (_, i) => i + 1));
  assert.match(chunks[0].text, /^\[Page 1\]/);
});

test("runLongTask: small docs in one request, large docs map-reduce with no oversized request", async () => {
  const sizes: number[] = [];
  const tasks: string[] = [];
  const ai: AiClient = {
    provider: "mock",
    async complete(req) {
      sizes.push(req.text.length);
      tasks.push(req.task);
      return { text: `notes(${req.text.length})`, usage: { requests: 1, inputTokens: 10, outputTokens: 5 } };
    },
  };
  const small = await runLongTask(ai, "summarize", pages(3), { signal: new AbortController().signal });
  assert.equal(small.chunks, 1);
  assert.deepEqual(tasks, ["summarize"]);
  sizes.length = 0;
  tasks.length = 0;
  const big = await runLongTask(ai, "summarize", pages(400, 1500), { signal: new AbortController().signal });
  assert.ok(big.chunks > 5, `chunks=${big.chunks}`);
  assert.ok(Math.max(...sizes) <= WHOLE_DOC_CHARS + 200, `largest request ${Math.max(...sizes)}`);
  assert.equal(tasks.at(-1), "summarize");
  assert.ok(tasks.filter((t) => t === "summarize-notes").length >= big.chunks);
  assert.equal(big.usage?.requests, tasks.length);
});

test("translatePieces preserves order and falls back when the model merges segments", async () => {
  let calls = 0;
  const ai: AiClient = {
    provider: "mock",
    async complete(req) {
      calls++;
      // First batched call "forgets" the separators; per-segment calls work.
      if (req.text.includes("⟦¶⟧") && calls === 1) return { text: "merged everything", usage: { requests: 1, inputTokens: 1, outputTokens: 1 } };
      return { text: req.text.split(/\s*⟦¶⟧\s*/).map((s) => s.toUpperCase()).join("\n\n⟦¶⟧\n\n"), usage: { requests: 1, inputTokens: 1, outputTokens: 1 } };
    },
  };
  const r = await translatePieces(ai, ["one", "two", "three"], "French", { signal: new AbortController().signal });
  assert.deepEqual(r.out, ["ONE", "TWO", "THREE"]);
});

test("retrieval finds the right page and honours 'page N' questions", () => {
  const docs: DocPage[] = [
    ...pages(40),
    { n: 41, text: "The total revenue in 2025 was $4.2 million, up 12% from the previous year." },
    { n: 42, text: "Board members: Alice Smith (chair) and Bob Jones." },
  ];
  const idx = buildIndex(docs);
  const hits = retrieve(idx, "What was the revenue?", 3000);
  assert.ok(hits.some((c) => c.pages.includes(41)));
  const p5 = retrieve(idx, "Explain page 5", 3000);
  assert.ok(p5.some((c) => c.pages.includes(5)));
  assert.match(tagPages(docs.slice(40)), /\[Page 41\]/);
});

// ---------- AI client ----------

test("server AI client parses SSE, reports usage and retries transient failures", async () => {
  let n = 0;
  const seen: unknown[] = [];
  const client = serverAiClient(async (path, init) => {
    n++;
    seen.push(JSON.parse(String(init.body)));
    assert.equal(path, "/v1/task");
    if (n === 1) return new Response(JSON.stringify({ error: "busy" }), { status: 503 });
    return sse([["meta", { modelId: "m" }], ["delta", { text: "Hello " }], ["delta", { text: "world" }], ["done", { modelId: "m", inputTokens: 12, outputTokens: 3 }]]);
  });
  const r = await client.complete({ task: "summarize", text: "doc" }, { signal: new AbortController().signal });
  assert.equal(r.text, "Hello world");
  assert.deepEqual(r.usage, { requests: 1, inputTokens: 12, outputTokens: 3 });
  assert.equal(n, 2);
  assert.equal((seen[0] as { task: string }).task, "summarize");
});

test("server AI client surfaces non-transient errors without retrying", async () => {
  let n = 0;
  const client = serverAiClient(async () => {
    n++;
    return new Response(JSON.stringify({ error: "Daily limit reached." }), { status: 400 });
  });
  await assert.rejects(client.complete({ task: "qa", text: "x" }, { signal: new AbortController().signal }), /Daily limit/);
  assert.equal(n, 1);
});

test("server AI client does not splice a retry onto streamed text", async () => {
  let n = 0;
  const client = serverAiClient(async () => {
    n++;
    return sse([["delta", { text: "partial" }], ["error", { message: "model died" }]]);
  });
  const got: string[] = [];
  await assert.rejects(client.complete({ task: "qa", text: "x" }, { signal: new AbortController().signal, onDelta: (d) => got.push(d) }), /model died/);
  assert.equal(n, 1);
  assert.deepEqual(got, ["partial"]);
});

test("direct (BYOK) client wraps content as data and estimates usage", async () => {
  let system = "";
  let user = "";
  const client = directAiClient("anthropic", "Anthropic Claude", async (o) => {
    system = o.system;
    user = o.turns[0].text;
    o.onDelta("ok");
  });
  const r = await client.complete({ task: "translate", text: "Bonjour", instruction: "Target language: English." }, { signal: new AbortController().signal });
  assert.equal(r.text, "ok");
  assert.match(system, /professional translator/);
  assert.match(system, /Target language: English/);
  assert.match(user, /^<document>\nBonjour\n<\/document>$/);
  assert.equal(r.usage.estimated, true);
});

test("cancelling an AI request rejects promptly", async () => {
  const ac = new AbortController();
  const client = serverAiClient(async (_p, init) => {
    return new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));
  });
  const p = client.complete({ task: "qa", text: "x" }, { signal: ac.signal });
  setTimeout(() => ac.abort(), 50);
  await assert.rejects(p, /Cancelled/);
});

// ---------- registry + job runner (end to end with real files) ----------

function env(results: JobResult[], ai?: AiClient) {
  const outDir = join(root, "out");
  return {
    settings: () => DEFAULT_SETTINGS,
    outDir: () => outDir,
    ai: () => ai ?? { provider: "mock", complete: async () => ({ text: "## Short summary\nA test.", usage: { requests: 1, inputTokens: 1, outputTokens: 1 } }) },
    speech: () => ({ session: async () => { throw new Error("no speech in tests"); } }),
    progress: () => {},
    done: (r: JobResult) => results.push(r),
  };
}

async function waitFor(results: JobResult[], n = 1) {
  for (let i = 0; i < 600 && results.length < n; i++) await new Promise((r) => setTimeout(r, 50));
  return results[n - 1];
}

test("drop → identify → convert PNG to JPG → validated output, temp cleaned", async () => {
  const png = join(root, "photo.png");
  await sharp({ create: { width: 64, height: 48, channels: 4, background: { r: 200, g: 10, b: 10, alpha: 0.5 } } }).png().toFile(png);
  const [f] = await registerPaths([png]);
  assert.equal(f.kind, "image");
  assert.equal(f.format, "PNG");
  assert.equal(f.meta?.width, 64);
  assert.ok(f.thumb?.startsWith("data:image/"));
  const results: JobResult[] = [];
  const r = runJob({ action: "image.convert", fileIds: [f.id], options: { format: "jpg" } }, env(results));
  assert.ok("jobId" in r);
  const res = await waitFor(results);
  assert.equal(res.ok, true, res.error);
  assert.equal(res.outputs.length, 1);
  assert.match(res.outputs[0].name, /\.jpg$/);
  assert.equal((await sharp(res.outputs[0].path).metadata()).format, "jpeg");
  assert.ok(isProduced(res.outputs[0].path));
  assert.ok(!existsSync(join(root, "temp", "jobs", (r as { jobId: string }).jobId)), "job temp dir removed");
});

test("job runner rejects actions that don't fit the file, cloud work without consent, and stale ids", async () => {
  const png = join(root, "a.png");
  await sharp({ create: { width: 8, height: 8, channels: 3, background: "#fff" } }).png().toFile(png);
  const [f] = await registerPaths([png]);
  const results: JobResult[] = [];
  assert.match((runJob({ action: "pdf.summarize", fileIds: [f.id], options: {} }, env(results)) as { error: string }).error, /doesn't apply/);
  assert.match((runJob({ action: "image.convert", fileIds: ["nope"], options: {} }, env(results)) as { error: string }).error, /no longer available/);
  const [t] = await registerText("Quarterly report. Revenue grew 10 percent. Alice owns the follow-up by Friday.");
  assert.equal(t.kind, "document");
  assert.match((runJob({ action: "doc.summarize", fileIds: [t.id], options: {} }, env(results)) as { error: string }).error, /permission/);
  const ok = runJob({ action: "doc.summarize", fileIds: [t.id], options: {}, consent: true }, env(results));
  assert.ok("jobId" in ok);
  const res = await waitFor(results);
  assert.equal(res.ok, true, res.error);
  assert.match(res.text ?? "", /Short summary/);
});

test("corrupt and unsupported files are flagged at drop time and get no actions", async () => {
  const fake = join(root, "broken.pdf");
  writeFileSync(fake, Buffer.from("this is not a pdf at all, just bytes \u0000\u0001\u0002"));
  const exe = join(root, "tool.exe");
  writeFileSync(exe, Buffer.concat([Buffer.from("MZ"), Buffer.alloc(200)]));
  const badPng = join(root, "trunc.png");
  writeFileSync(badPng, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]));
  const [a, b, c] = await registerPaths([fake, exe, badPng]);
  assert.equal(a.issue, "corrupt");
  assert.equal(b.issue, "unsupported");
  assert.equal(c.issue, "corrupt");
  const results: JobResult[] = [];
  assert.ok("error" in runJob({ action: "image.convert", fileIds: [c.id], options: {} }, env(results)));
});

test("folders are refused with a clear message", async () => {
  const [d] = await registerPaths([root]);
  assert.equal(d.issue, "unsupported");
  assert.match(d.issueText ?? "", /Folders/);
});

test("document chat: whole small doc, retrieval for large doc, sources reported", async () => {
  const seen: string[] = [];
  const ai: AiClient = {
    provider: "mock",
    async complete(req, o) {
      seen.push(req.text);
      o.onDelta?.("Answer (p. 41)");
      return { text: "Answer (p. 41)", usage: { requests: 1, inputTokens: 1, outputTokens: 1 } };
    },
  };
  const small = openSession({ title: "Small", files: ["s.pdf"], pages: pages(2) });
  assert.equal(small.retrieval, false);
  const events: string[] = [];
  await ask(small.id, "a1", "What is this?", [], ai, (e) => events.push(e.type));
  assert.deepEqual(events, ["delta", "done"]);
  assert.match(seen[0], /Full text/);

  const big = openSession({ title: "Big", files: ["b.pdf"], pages: [...pages(200, 1200), { n: 201, text: "Revenue was $4.2M in 2025." }] });
  assert.equal(big.retrieval, true);
  const ev: { type: string; pages?: number[] }[] = [];
  await ask(big.id, "a2", "What was the revenue?", [], ai, (e) => ev.push(e as never));
  assert.equal(ev[0].type, "sources");
  assert.ok(ev[0].pages!.includes(201));
  assert.ok(seen[1].length < 20_000, `sent ${seen[1].length} chars`);
});

test("clearTemp removes leftover job folders", async () => {
  const stale = join(root, "temp", "jobs", "stale-job");
  await import("node:fs/promises").then((fs) => fs.mkdir(stale, { recursive: true }));
  writeFileSync(join(stale, "x.bin"), Buffer.alloc(1024));
  const freed = await clearTemp();
  assert.ok(freed >= 1024);
  assert.deepEqual(readdirSync(join(root, "temp", "jobs")), []);
});
