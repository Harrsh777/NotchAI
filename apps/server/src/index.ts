// Local development server. In production the same handlers run on AWS Lambda (see lambda.ts).
import { createServer } from "node:http";
import { config } from "./config.js";
import { handle, MAX_BODY_BYTES } from "./app.js";
import { localStore } from "./storage.js";
import { sweep } from "./cleanup.js";

export const server = createServer(async (req, res) => {
  // Local development only: the signed-URL endpoint that stands in for S3 (binary bodies, streamed to disk).
  if ((req.url ?? "").startsWith("/_dev/obj?")) {
    const store = localStore();
    if (store) return void (await store.serve(req, res));
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) {
      res.writeHead(413).end();
      return;
    }
    chunks.push(chunk as Buffer);
  }
  const abort = new AbortController();
  res.on("close", () => abort.abort());
  let started = false;
  await handle(
    {
      method: req.method ?? "GET",
      path: new URL(req.url ?? "/", "http://localhost").pathname,
      query: Object.fromEntries(new URL(req.url ?? "/", "http://localhost").searchParams),
      userAgent: req.headers["user-agent"],
      headers: req.headers as Record<string, string | undefined>,
      body: Buffer.concat(chunks).toString("utf8"),
      ip: req.socket.remoteAddress ?? "local",
      signal: abort.signal,
    },
    {
      start(status, headers) {
        if (started) throw new Error("already started");
        started = true;
        res.writeHead(status, headers);
      },
      write: (c) => void res.write(c),
      end: () => res.end(),
    },
  );
});

server.listen(config.port, config.host, () => {
  console.log(`[notchai] server listening on http://${config.host}:${config.port}`);
  console.log(`[notchai] bedrock models: ${config.bedrock.models.join(" -> ")} (${config.bedrock.region})`);
  console.log(`[notchai] transcribe region: ${config.transcribe.region}`);
});

// Local development: run the storage lifecycle worker (on AWS it is an hourly EventBridge schedule).
setInterval(() => void sweep().catch((e) => console.error("[notchai] cleanup failed", (e as Error).message)), 10 * 60_000).unref();
