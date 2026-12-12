import { createHash } from "node:crypto";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { config } from "./config.js";
import { doc } from "./db.js";

// ---------- authentication (Cognito access tokens) ----------

export interface Identity {
  sub: string;
}

let verifier: ReturnType<typeof CognitoJwtVerifier.create> | null = null;

/** Verifies a Cognito access token's signature (JWKS, cached), issuer, client, expiry and token use. */
export async function authenticate(header: string | undefined): Promise<Identity | null> {
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;
  if (config.devAuth && token === "dev") return { sub: "dev-user" };
  if (config.devAuth && /^dev:[a-z0-9]{1,16}$/.test(token)) return { sub: `dev-${token.slice(4)}` }; // extra test accounts (never on Lambda)
  if (!config.cognito.userPoolId || !config.cognito.clientId) return null;
  verifier ??= CognitoJwtVerifier.create({ userPoolId: config.cognito.userPoolId, clientId: config.cognito.clientId, tokenUse: "access" });
  try {
    const p = await verifier.verify(token);
    return { sub: p.sub };
  } catch {
    return null;
  }
}

// ---------- rate limiting ----------

const memory = new Map<string, { count: number; expires: number }>();

async function hit(key: string, windowSeconds: number): Promise<number> {
  const now = Math.floor(Date.now() / 1000);
  const bucket = Math.floor(now / windowSeconds);
  const id = `rl#${key}#${windowSeconds}#${bucket}`;
  const expires = (bucket + 1) * windowSeconds + 60;
  if (!config.tables.state) {
    const m = memory.get(id);
    if (!m || m.expires < now) {
      memory.set(id, { count: 1, expires });
      if (memory.size > 5000) for (const [k, v] of memory) if (v.expires < now) memory.delete(k);
      return 1;
    }
    return ++m.count;
  }
  const out = await doc.send(
    new UpdateCommand({
      TableName: config.tables.state,
      Key: { pk: id },
      UpdateExpression: "ADD #c :one SET #e = if_not_exists(#e, :exp)",
      ExpressionAttributeNames: { "#c": "count", "#e": "expiresAt" },
      ExpressionAttributeValues: { ":one": 1, ":exp": expires },
      ReturnValues: "UPDATED_NEW",
    }),
  );
  return Number(out.Attributes?.count ?? 1);
}

export const hashId = (s: string) => createHash("sha256").update(s.toLowerCase()).digest("base64url").slice(0, 22);

/**
 * Limits per minute and per day for `who` (a user id or hashed IP/email). Returns a message when over the limit.
 * Fails open if the limiter is unavailable; Lambda reserved concurrency still caps the worst case.
 * `multiplier` scales both limits for paid plans (see billing.ts planMultiplier).
 */
export async function checkLimits(kind: string, who: string, multiplier = 1): Promise<string | null> {
  if (config.unlimitedSubs.has(who)) return null;
  const [baseMinute, baseDay] = config.limits[kind] ?? [30, 1000];
  const m0 = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1;
  const perMinute = Math.round(baseMinute * m0);
  const perDay = Math.round(baseDay * m0);
  try {
    const key = `${kind}:${who}`;
    const [m, d] = await Promise.all([hit(key, 60), hit(key, 86_400)]);
    if (m > perMinute) return "Too many requests. Please wait a moment and try again.";
    if (d > perDay) return "Daily limit reached. It resets tomorrow.";
    return null;
  } catch (err) {
    console.error(JSON.stringify({ route: "limits", error: (err as Error).name }));
    return null;
  }
}
