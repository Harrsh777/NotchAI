// AWS Lambda entry point, behind a Function URL with InvokeMode RESPONSE_STREAM so chat tokens stream to the
// desktop app as they're generated (Server-Sent Events).
import type { LambdaFunctionURLEvent } from "aws-lambda";
import { handle, MAX_BODY_BYTES } from "./app.js";
import { sweep } from "./cleanup.js";

// Provided by the Lambda Node.js runtime.
declare const awslambda: {
  streamifyResponse(fn: (event: LambdaFunctionURLEvent, stream: NodeJS.WritableStream) => Promise<void>): unknown;
  HttpResponseStream: { from(stream: NodeJS.WritableStream, meta: { statusCode: number; headers: Record<string, string>; cookies?: string[] }): NodeJS.WritableStream };
};

export const handler = awslambda.streamifyResponse(async (rawEvent: LambdaFunctionURLEvent | { source?: string }, responseStream) => {
  // Hourly schedule (EventBridge): NotchShare storage lifecycle.
  if ((rawEvent as { source?: string }).source === "aws.events") {
    const r = await sweep();
    console.log(JSON.stringify({ cleanup: r }));
    responseStream.end();
    return;
  }
  const event = rawEvent as LambdaFunctionURLEvent;
  const raw = event.body ?? "";
  const body = event.isBase64Encoded ? Buffer.from(raw, "base64").toString("utf8") : raw;
  const abort = new AbortController();
  let out: NodeJS.WritableStream | null = null;
  let finished!: () => void;
  const done = new Promise<void>((r) => (finished = r));

  await handle(
    {
      method: event.requestContext.http.method,
      path: event.rawPath,
      query: (event.queryStringParameters ?? {}) as Record<string, string>,
      userAgent: event.headers?.["user-agent"],
      // Function URLs deliver cookies separately from headers.
      headers: { ...(event.headers ?? {}), ...(event.cookies?.length ? { cookie: event.cookies.join("; ") } : {}) },
      body: Buffer.byteLength(body) > MAX_BODY_BYTES ? "x".repeat(MAX_BODY_BYTES + 1) : body,
      ip: event.requestContext.http.sourceIp,
      signal: abort.signal,
    },
    {
      start(status, headers) {
        const { "set-cookie": cookie, ...rest } = headers;
        out = awslambda.HttpResponseStream.from(responseStream, { statusCode: status, headers: rest, ...(cookie ? { cookies: [cookie] } : {}) });
      },
      write(chunk) {
        out?.write(chunk);
      },
      end() {
        if (!out) out = awslambda.HttpResponseStream.from(responseStream, { statusCode: 500, headers: {} });
        out.end(() => finished());
      },
    },
  );
  await done;
});
