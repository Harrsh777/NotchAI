// Local development server. In production the same handlers run on AWS Lambda (see lambda.ts).
import { createServer } from "node:http";
import { config } from "./config.js";
import { handle, MAX_BODY_BYTES } from "./app.js";

const server = createServer(async (req, res) => {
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
