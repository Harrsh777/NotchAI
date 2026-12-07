import { app, safeStorage } from "electron";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { KeyStatusMap, ProviderId } from "../shared/types";

/**
 * Sensitive values (AI provider keys, private calendar links), encrypted with the OS keystore
 * (DPAPI on Windows) via Electron safeStorage. They are only ever decrypted in the main process,
 * and are never sent to the renderer or to the NotchAI server.
 */

/**
 * Secrets are scoped to the signed-in account ("u<id>:key:openai"), so two people sharing a PC never see or use
 * each other's API keys or calendar links. Names starting with "auth:" (the session itself) are global.
 */
let scope = "guest:";
const full = (name: string) => (name.startsWith("auth:") ? name : `${scope}${name}`);

export function setSecretScope(userId: string | null) {
  scope = userId ? `u${userId}:` : "guest:";
  if (!userId) return;
  // Keys saved before accounts existed (unscoped) belong to the first account that signs in.
  const all = readAll();
  let changed = false;
  for (const name of Object.keys(all)) {
    if (/^(key:|calendar:)/.test(name) && !all[`${scope}${name}`]) {
      all[`${scope}${name}`] = all[name];
      delete all[name];
      changed = true;
    }
  }
  if (changed) writeAll(all);
}

const dir = () => join(app.getPath("userData"), "data");
const file = () => join(dir(), "secrets.json");

function readAll(): Record<string, string> {
  try {
    return JSON.parse(readFileSync(file(), "utf8"));
  } catch {
    return {};
  }
}

function writeAll(data: Record<string, string>) {
  if (!existsSync(dir())) mkdirSync(dir(), { recursive: true });
  const tmp = `${file()}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data), "utf8");
  renameSync(tmp, file());
}

export async function setSecret(name: string, value: string) {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    throw new Error("Secure storage isn't available on this PC, so this can't be saved safely.");
  }
  const enc = await safeStorage.encryptStringAsync(value);
  writeAll({ ...readAll(), [full(name)]: enc.toString("base64") });
}

export async function getSecret(name: string): Promise<string | null> {
  const enc = readAll()[full(name)];
  if (!enc) return null;
  try {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(Buffer.from(enc, "base64"));
    if (shouldReEncrypt) await setSecret(name, result);
    return result;
  } catch {
    return null;
  }
}

export function clearSecret(name: string) {
  const all = readAll();
  delete all[full(name)];
  writeAll(all);
}

/** Removes every secret in the current account's scope (other accounts' secrets are untouched). */
export function clearAllSecrets() {
  const all = readAll();
  for (const name of Object.keys(all)) if (name.startsWith(scope)) delete all[name];
  writeAll(all);
}

// ---------- AI provider keys ----------

const keyName = (p: ProviderId) => `key:${p}`;

export const setKey = (provider: ProviderId, key: string) => setSecret(keyName(provider), key);
export const getKey = (provider: ProviderId) => getSecret(keyName(provider));
export const clearKey = (provider: ProviderId) => clearSecret(keyName(provider));
export const clearAllKeys = clearAllSecrets;

export async function keyStatus(): Promise<KeyStatusMap> {
  const out: KeyStatusMap = {};
  for (const stored of Object.keys(readAll())) {
    if (!stored.startsWith(`${scope}key:`)) continue;
    const name = stored.slice(scope.length);
    const id = name.slice(4) as ProviderId;
    const k = await getSecret(name);
    out[id] = k ? { set: true, hint: k.slice(-4) } : { set: false };
  }
  return out;
}

/** One-time migration from the first BYOK build, which stored keys under bare provider ids. */
export function migrateLegacyKeys() {
  const all = readAll();
  let changed = false;
  for (const p of ["anthropic", "openai", "gemini", "custom"]) {
    if (all[p] && !all[`key:${p}`]) {
      all[`key:${p}`] = all[p];
      delete all[p];
      changed = true;
    }
  }
  if (changed) writeAll(all);
}
