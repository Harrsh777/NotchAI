import { shell } from "electron";
import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { API_URL, SITE_URL } from "../shared/endpoints";
import type { AccountUser, ActivityEvent, AuthState, SyncStatus } from "../shared/types";
import { clearSecret, getSecret, setSecret } from "./secrets";
import { store } from "./store";

/**
 * Account sign-in for the desktop app.
 *
 * Sign-in happens on the website, in the user's browser (so passwords never touch the app). The app starts a
 * one-shot listener on 127.0.0.1, opens the website's login page with a PKCE challenge, and the website sends the
 * browser back to the listener with a single-use code. The app exchanges the code + verifier for tokens.
 *
 * The refresh token is encrypted with the OS keystore (DPAPI); access tokens live only in memory.
 */

const SECRET_SESSION = "auth:session";
const SIGN_IN_TIMEOUT_MS = 10 * 60_000;

let user: AccountUser | null = null;
let accessToken: string | null = null;
let accessExpiresAt = 0;
let refreshToken: string | null = null;
let signingIn: { mode: "login" | "signup"; server: Server; timer: NodeJS.Timeout } | null = null;
let lastError: string | undefined;
let syncStatus: SyncStatus = { state: "idle" };
let refreshing: Promise<boolean> | null = null;

const listeners = new Set<(s: AuthState) => void>();

export function authState(): AuthState {
  if (user) return { status: "signed-in", user, sync: syncStatus };
  if (signingIn) return { status: "signing-in", mode: signingIn.mode };
  return { status: "signed-out", error: lastError };
}

function publish() {
  const s = authState();
  for (const l of listeners) l(s);
}

export function onAuth(l: (s: AuthState) => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function setSyncStatus(s: SyncStatus) {
  syncStatus = s;
  if (user) publish();
}

export const isSignedIn = () => !!user;

// ---------- session persistence ----------

async function saveSession() {
  if (user && refreshToken) await setSecret(SECRET_SESSION, JSON.stringify({ user, refreshToken }));
}

/** Restores the previous session at startup. The first API call refreshes the access token. */
export async function restoreSession() {
  const raw = await getSecret(SECRET_SESSION);
  if (!raw) return;
  try {
    const s = JSON.parse(raw) as { user: AccountUser; refreshToken: string };
    if (!s.user?.id || !s.refreshToken) return;
    user = s.user;
    refreshToken = s.refreshToken;
    store().switchUser(user.id);
    publish();
    // Verify the session in the background; if it was revoked or expired, drop back to signed-out.
    void refreshAccessToken();
  } catch {
    clearSecret(SECRET_SESSION);
  }
}

function endSession(reason?: string) {
  const had = user;
  user = null;
  accessToken = null;
  accessExpiresAt = 0;
  refreshToken = null;
  syncStatus = { state: "idle" };
  clearSecret(SECRET_SESSION);
  store().switchUser(null);
  if (had) lastError = reason;
  publish();
}

// ---------- tokens ----------

async function post<T>(path: string, body: unknown, bearer?: string): Promise<{ status: number; json: T & { error?: string } }> {
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as T & { error?: string } };
}

function refreshAccessToken(): Promise<boolean> {
  if (!refreshToken) return Promise.resolve(false);
  refreshing ??= (async () => {
    try {
      const { status, json } = await post<{ accessToken: string; expiresIn: number }>("/v1/auth/refresh", { refreshToken });
      if (status === 200 && json.accessToken) {
        accessToken = json.accessToken;
        accessExpiresAt = Date.now() + (json.expiresIn ?? 3600) * 1000;
        return true;
      }
      if (status === 401) endSession("Your session ended. Please sign in again.");
      return false;
    } catch {
      return false; // offline: keep the session, try again on the next call
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/** A valid access token, refreshing it first if it is about to expire. Null when signed out or offline. */
export async function getAccessToken(): Promise<string | null> {
  if (!user) return null;
  if (!accessToken || Date.now() > accessExpiresAt - 60_000) await refreshAccessToken();
  return accessToken && Date.now() < accessExpiresAt ? accessToken : null;
}

export class AuthRequiredError extends Error {
  constructor() {
    super("Sign in to NotchAI to continue.");
  }
}

/** fetch() against the NotchAI API as the signed-in user. Retries once after a 401 with a fresh token. */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const run = async () => {
    const token = await getAccessToken();
    if (!token) throw new AuthRequiredError();
    return fetch(`${API_URL}${path}`, {
      ...init,
      headers: { "content-type": "application/json", ...(init.headers as Record<string, string>), authorization: `Bearer ${token}` },
    });
  };
  let res = await run();
  if (res.status === 401 && user) {
    accessToken = null;
    if (await refreshAccessToken()) res = await run();
  }
  return res;
}

// ---------- sign in (loopback + PKCE) ----------

const PAGE = (title: string, body: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NotchAI</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#f3f3f0;font-family:Segoe UI,system-ui,sans-serif;color:#0b0b0c">
<div style="max-width:420px;padding:40px;text-align:center"><div style="font-size:42px">${title.startsWith("Signed") ? "&#10003;" : "!"}</div>
<h1 style="margin:12px 0 8px;font-size:26px;letter-spacing:-.03em">${title}</h1><p style="color:#5b5b61;line-height:1.6">${body}</p></div></body>`;

export async function startSignIn(mode: "login" | "signup") {
  cancelSignIn();
  lastError = undefined;
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(24).toString("base64url");

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const headers = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" };
    if (url.pathname !== "/callback" || url.searchParams.get("state") !== state) {
      res.writeHead(400, headers).end(PAGE("Invalid link", "Open NotchAI and press Sign in again."));
      return;
    }
    const code = url.searchParams.get("code") ?? "";
    void exchange(code, verifier).then(
      // Answer the browser first, then stop listening (closing earlier would reset the connection mid-response).
      () => res.writeHead(200, headers).end(PAGE("Signed in", "NotchAI is ready. You can close this tab and go back to the app."), () => closeListener()),
      (err: Error) => res.writeHead(400, headers).end(PAGE("Sign-in failed", err.message)),
    );
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = (server.address() as { port: number }).port;
  const timer = setTimeout(() => {
    lastError = "Sign-in timed out. Please try again.";
    cancelSignIn();
  }, SIGN_IN_TIMEOUT_MS);
  signingIn = { mode, server, timer };
  publish();

  const target = new URL(`${SITE_URL}/${mode === "signup" ? "signup" : "login"}`);
  if (mode === "login") {
    target.searchParams.set("app", "1");
    target.searchParams.set("challenge", challenge);
    target.searchParams.set("state", state);
    target.searchParams.set("port", String(port));
  } else {
    // After signing up and verifying their email, people return to the app and press Sign in.
    target.searchParams.set("from", "app");
  }
  await shell.openExternal(target.toString());
}

async function exchange(code: string, verifier: string) {
  const { status, json } = await post<{ accessToken: string; refreshToken: string; expiresIn: number; user: AccountUser }>("/v1/auth/token", { code, verifier });
  if (status !== 200 || !json.accessToken) throw new Error(json.error ?? "Couldn't finish signing in. Please try again.");
  user = json.user;
  accessToken = json.accessToken;
  accessExpiresAt = Date.now() + json.expiresIn * 1000;
  refreshToken = json.refreshToken;
  await saveSession();
  store().switchUser(user.id);
  lastError = undefined;
  publish();
}

function closeListener() {
  if (!signingIn) return;
  clearTimeout(signingIn.timer);
  signingIn.server.close();
  signingIn.server.closeAllConnections?.();
  signingIn = null;
}

export function cancelSignIn() {
  if (!signingIn) return;
  closeListener();
  publish();
}

export async function signOut() {
  const token = accessToken ?? (await getAccessToken());
  const rt = refreshToken;
  if (token && rt) {
    try {
      await post("/v1/auth/logout", { refreshToken: rt }, token);
    } catch {
      /* best effort: the local session is removed regardless */
    }
  }
  endSession();
}

// ---------- account ----------

export async function activity(): Promise<ActivityEvent[]> {
  const res = await apiFetch("/v1/audit");
  if (!res.ok) throw new Error("Couldn't load your activity.");
  return ((await res.json()) as { events: ActivityEvent[] }).events;
}

export async function deleteAccount(password: string): Promise<{ ok: boolean; error?: string }> {
  if (!user) return { ok: false, error: "Not signed in." };
  const id = user.id;
  const res = await apiFetch("/v1/account", { method: "DELETE", body: JSON.stringify({ password }) });
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) return { ok: false, error: json.error ?? "Couldn't delete the account." };
  endSession();
  store().purgeUser(id);
  return { ok: true };
}
