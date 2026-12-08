// Room for one downscaled screenshot (Screen Context); stays under Lambda's 6 MB request limit.
export const MAX_BODY_BYTES = 5 * 1024 * 1024;

export interface Request {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string | undefined>;
  body: string;
  ip: string;
  userAgent?: string;
  signal: AbortSignal;
}

/** Where the response goes. `start` must be called exactly once, before any `write`. */
export interface Sink {
  start(status: number, headers: Record<string, string>): void;
  write(chunk: string): void;
  end(): void;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const SECURITY_HEADERS = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "strict-transport-security": "max-age=63072000; includeSubDomains",
};

export function json(sink: Sink, status: number, body: unknown) {
  sink.start(status, { "content-type": "application/json", ...SECURITY_HEADERS });
  sink.write(JSON.stringify(body));
  sink.end();
}

export function parseBody(raw: string): any {
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) throw new HttpError(413, "Body too large");
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? v : {};
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
}
