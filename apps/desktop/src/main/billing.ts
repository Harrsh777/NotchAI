import { shell } from "electron";
import { apiFetch, AuthRequiredError } from "./auth";
import type { BillingInterval, BillingStatus } from "../shared/billing";

/**
 * Billing client (Razorpay subscriptions run on the NotchAI server). The app never sees card details or Razorpay
 * keys: it asks the server for a checkout link and opens Razorpay's hosted page in the user's browser.
 */

const OFFLINE = "Can't reach NotchAI right now. Check your internet connection.";

async function errorText(res: Response) {
  try {
    const j = (await res.json()) as { error?: string };
    return j.error ?? `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

async function call(path: string, init: RequestInit = {}) {
  let res: Response;
  try {
    res = await apiFetch(path, { ...init, signal: AbortSignal.timeout(20_000) });
  } catch (err) {
    if (err instanceof AuthRequiredError) throw err;
    throw new Error(OFFLINE);
  }
  if (!res.ok) throw new Error(await errorText(res));
  return res.json();
}

const unavailable = (error: string): BillingStatus => ({ configured: false, plan: "free", status: "none", plans: [], error });

export async function getBilling(): Promise<BillingStatus> {
  try {
    return (await call("/v1/billing")) as BillingStatus;
  } catch (err) {
    return unavailable((err as Error).message);
  }
}

/** Only Razorpay's own hosted checkout pages are opened. */
export function isCheckoutUrl(raw: string) {
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    return u.protocol === "https:" && (host === "razorpay.com" || host.endsWith(".razorpay.com") || host === "rzp.io" || host.endsWith(".rzp.io"));
  } catch {
    return false;
  }
}

export async function subscribe(interval: BillingInterval): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { url } = (await call("/v1/billing/subscribe", { method: "POST", body: JSON.stringify({ plan: "pro", interval }) })) as { url?: string };
    if (!url || !isCheckoutUrl(url)) return { ok: false, error: "The checkout link looked wrong, so it wasn't opened. Please try again." };
    await shell.openExternal(url);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

export async function cancelSubscription(): Promise<BillingStatus> {
  try {
    return (await call("/v1/billing/cancel", { method: "POST", body: "{}" })) as BillingStatus;
  } catch (err) {
    // Show the current state alongside the error so the page stays usable.
    return { ...(await getBilling()), error: (err as Error).message };
  }
}

/** Links from the renderer (help pages, Enterprise contact): https web pages and mailto only. */
export async function openExternal(raw: string) {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" && u.protocol !== "mailto:") return false;
  await shell.openExternal(u.toString());
  return true;
}
