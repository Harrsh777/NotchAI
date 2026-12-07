import {
  CognitoIdentityProviderClient,
  ConfirmForgotPasswordCommand,
  ConfirmSignUpCommand,
  ForgotPasswordCommand,
  GetUserCommand,
  InitiateAuthCommand,
  ResendConfirmationCodeCommand,
  RevokeTokenCommand,
  SignUpCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { DeleteCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { createHash, randomBytes } from "node:crypto";
import { audit } from "./audit.js";
import { config } from "./config.js";
import { doc } from "./db.js";
import { authenticate, checkLimits, hashId } from "./security.js";
import { HttpError, json, parseBody, type Request, type Sink } from "./http.js";

const cognito = new CognitoIdentityProviderClient({ region: config.cognito.region });
const ClientId = () => config.cognito.clientId;

const PASSWORD_HELP = "Use at least 10 characters with an uppercase letter, a lowercase letter and a number.";
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

function email(v: unknown): string {
  const e = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(e) || e.length > 254) throw new HttpError(400, "Enter a valid email address.");
  return e;
}
function password(v: unknown): string {
  if (typeof v !== "string" || v.length < 1 || v.length > 256) throw new HttpError(400, "Enter your password.");
  return v;
}
const errName = (e: unknown) => (e as Error)?.name ?? "Error";

async function limit(kind: string, req: Request, sink: Sink, extra?: string) {
  const msg = (await checkLimits(kind, hashId(req.ip))) ?? (extra ? await checkLimits(kind, hashId(extra)) : null);
  if (msg) {
    await audit({ event: "rate_limited", ip: req.ip, ua: req.userAgent, ok: false, detail: { kind } });
    json(sink, 429, { error: msg });
    return true;
  }
  return false;
}

// ---------- sign up / verify ----------

export async function signup(req: Request, sink: Sink) {
  const body = parseBody(req.body);
  const mail = email(body.email);
  const pw = password(body.password);
  if (await limit("signup", req, sink, mail)) return;
  try {
    await cognito.send(new SignUpCommand({ ClientId: ClientId(), Username: mail, Password: pw, UserAttributes: [{ Name: "email", Value: mail }] }));
    await audit({ event: "signup", ip: req.ip, ua: req.userAgent, email: mail });
  } catch (err) {
    const n = errName(err);
    if (n === "InvalidPasswordException" || n === "InvalidParameterException") {
      return json(sink, 400, { error: PASSWORD_HELP });
    }
    if (n === "UsernameExistsException") {
      // Don't reveal that the address is registered. If it was never verified, send a fresh link.
      try {
        await cognito.send(new ResendConfirmationCodeCommand({ ClientId: ClientId(), Username: mail }));
      } catch {
        /* already confirmed: say nothing */
      }
      await audit({ event: "signup", ip: req.ip, ua: req.userAgent, email: mail, ok: false, detail: { reason: "exists" } });
    } else {
      console.error(JSON.stringify({ route: "signup", error: n }));
      throw new HttpError(500, "We couldn't create your account. Please try again.");
    }
  }
  json(sink, 200, { ok: true });
}

export async function confirm(req: Request, sink: Sink) {
  const body = parseBody(req.body);
  const mail = email(body.email);
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!/^\d{6}$/.test(code)) throw new HttpError(400, "This verification link is invalid.");
  if (await limit("token", req, sink, mail)) return;
  try {
    await cognito.send(new ConfirmSignUpCommand({ ClientId: ClientId(), Username: mail, ConfirmationCode: code }));
    await audit({ event: "signup_confirmed", ip: req.ip, ua: req.userAgent, email: mail });
    json(sink, 200, { ok: true });
  } catch (err) {
    const n = errName(err);
    await audit({ event: "confirm_failed", ip: req.ip, ua: req.userAgent, email: mail, ok: false, detail: { reason: n } });
    // An already-verified account is a success from the user's point of view (link clicked twice).
    if (n === "NotAuthorizedException") return json(sink, 200, { ok: true });
    json(sink, 400, { error: "This verification link is invalid or has expired. Request a new one." });
  }
}

export async function resend(req: Request, sink: Sink) {
  const mail = email(parseBody(req.body).email);
  if (await limit("mail", req, sink, mail)) return;
  try {
    await cognito.send(new ResendConfirmationCodeCommand({ ClientId: ClientId(), Username: mail }));
    await audit({ event: "resend_confirmation", ip: req.ip, ua: req.userAgent, email: mail });
  } catch {
    /* never reveal whether the address exists */
  }
  json(sink, 200, { ok: true });
}

// ---------- password reset ----------

export async function forgot(req: Request, sink: Sink) {
  const mail = email(parseBody(req.body).email);
  if (await limit("mail", req, sink, mail)) return;
  try {
    await cognito.send(new ForgotPasswordCommand({ ClientId: ClientId(), Username: mail }));
  } catch {
    /* generic response either way */
  }
  await audit({ event: "password_reset_requested", ip: req.ip, ua: req.userAgent, email: mail });
  json(sink, 200, { ok: true });
}

export async function reset(req: Request, sink: Sink) {
  const body = parseBody(req.body);
  const mail = email(body.email);
  const code = typeof body.code === "string" ? body.code.trim() : "";
  const pw = password(body.password);
  if (!/^\d{6}$/.test(code)) throw new HttpError(400, "This reset link is invalid.");
  if (await limit("token", req, sink, mail)) return;
  try {
    await cognito.send(new ConfirmForgotPasswordCommand({ ClientId: ClientId(), Username: mail, ConfirmationCode: code, Password: pw }));
    await audit({ event: "password_reset", ip: req.ip, ua: req.userAgent, email: mail });
    json(sink, 200, { ok: true });
  } catch (err) {
    const n = errName(err);
    await audit({ event: "password_reset_failed", ip: req.ip, ua: req.userAgent, email: mail, ok: false, detail: { reason: n } });
    if (n === "InvalidPasswordException") return json(sink, 400, { error: PASSWORD_HELP });
    json(sink, 400, { error: "This reset link is invalid or has expired. Request a new one." });
  }
}

// ---------- login + desktop handoff (PKCE over a loopback redirect) ----------

interface AppParams {
  challenge: string;
  state: string;
  port: number;
}

function appParams(v: any): AppParams | null {
  if (!v) return null;
  const { challenge, state, port } = v;
  if (typeof challenge !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) throw new HttpError(400, "Invalid app request.");
  if (typeof state !== "string" || !/^[A-Za-z0-9_-]{16,128}$/.test(state)) throw new HttpError(400, "Invalid app request.");
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new HttpError(400, "Invalid app request.");
  return { challenge, state, port };
}

const sha256b64url = (s: string) => createHash("sha256").update(s).digest("base64url");
const CODE_TTL_MS = 120_000;

export async function login(req: Request, sink: Sink) {
  const body = parseBody(req.body);
  const mail = email(body.email);
  const pw = password(body.password);
  const app = appParams(body.app);
  if (await limit("login", req, sink, mail)) return;
  let tokens;
  try {
    const out = await cognito.send(
      new InitiateAuthCommand({ AuthFlow: "USER_PASSWORD_AUTH", ClientId: ClientId(), AuthParameters: { USERNAME: mail, PASSWORD: pw } }),
    );
    tokens = out.AuthenticationResult;
    if (!tokens?.AccessToken || !tokens.RefreshToken) throw new Error("no tokens");
  } catch (err) {
    const n = errName(err);
    if (n === "UserNotConfirmedException") {
      await audit({ event: "login_unverified", ip: req.ip, ua: req.userAgent, email: mail, ok: false });
      return json(sink, 403, { error: "Please verify your email first. Check your inbox for the link.", code: "UNVERIFIED" });
    }
    if (n === "PasswordResetRequiredException") return json(sink, 403, { error: "Please reset your password to continue.", code: "RESET" });
    if (n === "TooManyRequestsException" || n === "LimitExceededException") return json(sink, 429, { error: "Too many attempts. Try again in a few minutes." });
    await audit({ event: "login_failed", ip: req.ip, ua: req.userAgent, email: mail, ok: false, detail: { reason: n } });
    return json(sink, 401, { error: "Incorrect email or password." });
  }

  const who = await authenticate(`Bearer ${tokens.AccessToken}`);
  if (!who) throw new HttpError(500, "Sign-in failed. Please try again.");
  await ensureProfile(who.sub, mail);
  await audit({ event: "login", ip: req.ip, ua: req.userAgent, sub: who.sub, detail: { via: app ? "app" : "web" } });

  if (!app) return json(sink, 200, { ok: true, email: mail });

  // Hand the desktop app a one-time code bound to its PKCE challenge. The tokens wait server-side for 2 minutes.
  const code = randomBytes(32).toString("base64url");
  await doc.send(
    new PutCommand({
      TableName: config.tables.state,
      Item: {
        pk: `code#${sha256b64url(code)}`,
        challenge: app.challenge,
        sub: who.sub,
        email: mail,
        accessToken: tokens.AccessToken,
        refreshToken: tokens.RefreshToken,
        expiresIn: tokens.ExpiresIn ?? 3600,
        exp: Date.now() + CODE_TTL_MS,
        expiresAt: Math.floor(Date.now() / 1000) + 600, // DynamoDB TTL cleanup (lazy)
      },
    }),
  );
  await audit({ event: "app_authorized", ip: req.ip, ua: req.userAgent, sub: who.sub });
  json(sink, 200, { ok: true, email: mail, redirect: `http://127.0.0.1:${app.port}/callback?code=${code}&state=${app.state}` });
}

/** Desktop exchanges its one-time code + PKCE verifier for tokens. The code works once. */
export async function exchangeToken(req: Request, sink: Sink) {
  const body = parseBody(req.body);
  const code = typeof body.code === "string" ? body.code : "";
  const verifier = typeof body.verifier === "string" ? body.verifier : "";
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(code) || verifier.length < 43 || verifier.length > 128) throw new HttpError(400, "Invalid request.");
  if (await limit("token", req, sink)) return;
  const out = await doc.send(new DeleteCommand({ TableName: config.tables.state, Key: { pk: `code#${sha256b64url(code)}` }, ReturnValues: "ALL_OLD" }));
  const item = out.Attributes;
  if (!item || Number(item.exp) < Date.now() || item.challenge !== sha256b64url(verifier)) {
    await audit({ event: "app_token_failed", ip: req.ip, ua: req.userAgent, ok: false, sub: item?.sub });
    throw new HttpError(400, "This sign-in link expired. Please try signing in again.");
  }
  await audit({ event: "app_token_issued", ip: req.ip, ua: req.userAgent, sub: item.sub });
  json(sink, 200, {
    accessToken: item.accessToken,
    refreshToken: item.refreshToken,
    expiresIn: item.expiresIn,
    user: { id: item.sub, email: item.email },
  });
}

export async function refresh(req: Request, sink: Sink) {
  const body = parseBody(req.body);
  const token = typeof body.refreshToken === "string" ? body.refreshToken : "";
  if (token.length < 20 || token.length > 4096) throw new HttpError(400, "Invalid request.");
  if (await limit("token", req, sink)) return;
  try {
    const out = await cognito.send(new InitiateAuthCommand({ AuthFlow: "REFRESH_TOKEN_AUTH", ClientId: ClientId(), AuthParameters: { REFRESH_TOKEN: token } }));
    const r = out.AuthenticationResult;
    if (!r?.AccessToken) throw new Error("no token");
    json(sink, 200, { accessToken: r.AccessToken, expiresIn: r.ExpiresIn ?? 3600 });
  } catch (err) {
    await audit({ event: "token_refresh_failed", ip: req.ip, ua: req.userAgent, ok: false, detail: { reason: errName(err) } });
    json(sink, 401, { error: "Your session has ended. Please sign in again." });
  }
}

export async function logout(req: Request, sink: Sink, sub: string) {
  const body = parseBody(req.body);
  if (typeof body.refreshToken === "string" && body.refreshToken.length > 20) {
    try {
      await cognito.send(new RevokeTokenCommand({ ClientId: ClientId(), Token: body.refreshToken }));
    } catch {
      /* already invalid */
    }
  }
  await audit({ event: "logout", ip: req.ip, ua: req.userAgent, sub });
  json(sink, 200, { ok: true });
}

// ---------- profile / tenant ----------

/** Creates the user's tenant record on first sign-in (idempotent). */
async function ensureProfile(sub: string, mail: string) {
  if (!config.tables.data) return;
  try {
    await doc.send(
      new PutCommand({
        TableName: config.tables.data,
        Item: { pk: `U#${sub}`, sk: "PROFILE", email: mail, plan: "free", createdAt: Date.now() },
        ConditionExpression: "attribute_not_exists(pk)",
      }),
    );
  } catch (err) {
    if (errName(err) !== "ConditionalCheckFailedException") console.error(JSON.stringify({ route: "profile", error: errName(err) }));
  }
}

export async function me(accessToken: string, sub: string) {
  const out = await cognito.send(new GetUserCommand({ AccessToken: accessToken }));
  const mail = out.UserAttributes?.find((a) => a.Name === "email")?.Value ?? "";
  return { id: sub, email: mail, plan: "free" };
}

/** Re-checks a password (used before destructive actions such as deleting the account). */
export async function verifyPassword(mail: string, pw: string): Promise<boolean> {
  try {
    await cognito.send(new InitiateAuthCommand({ AuthFlow: "USER_PASSWORD_AUTH", ClientId: ClientId(), AuthParameters: { USERNAME: mail, PASSWORD: pw } }));
    return true;
  } catch {
    return false;
  }
}
