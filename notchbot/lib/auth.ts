import { SITE } from "@/lib/site";

export const NETWORK_ERROR = "Can't reach NotchAI right now. Check your connection and try again.";

export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string; code?: string };

/** POST JSON to the NotchAI API. Never logs the body (it may contain passwords). */
export async function api<T = { ok: true }>(path: string, body: unknown): Promise<ApiResult<T>> {
  if (!SITE.apiUrl) return { ok: false, status: 0, error: NETWORK_ERROR };
  let res: Response;
  try {
    res = await fetch(`${SITE.apiUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    return { ok: false, status: 0, error: NETWORK_ERROR };
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON body */
  }
  const obj = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
  if (res.ok) return { ok: true, status: res.status, data: obj as T };
  const fallback = res.status === 429 ? "Too many attempts. Please wait a moment and try again." : "Something went wrong. Please try again.";
  return {
    ok: false,
    status: res.status,
    error: typeof obj.error === "string" && obj.error ? obj.error : fallback,
    code: typeof obj.code === "string" ? obj.code : undefined,
  };
}

export const PASSWORD_HINT = "At least 10 characters, with an uppercase letter, a lowercase letter and a number.";

export function validateEmail(v: string): string | null {
  const e = v.trim();
  if (!e) return "Enter your email address.";
  if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return "Enter a valid email address.";
  return null;
}

export function validatePassword(v: string): string | null {
  if (v.length < 10) return "Password must be at least 10 characters.";
  if (!/[A-Z]/.test(v)) return "Password needs an uppercase letter.";
  if (!/[a-z]/.test(v)) return "Password needs a lowercase letter.";
  if (!/[0-9]/.test(v)) return "Password needs a number.";
  if (v.length > 256) return "Password is too long.";
  return null;
}

export const normEmail = (v: string) => v.trim().toLowerCase();
