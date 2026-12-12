import { useCallback, useEffect, useState } from "react";
import type { UnlockResult, VaultData, VaultItemMeta, VaultKind, VaultStatus } from "../../../shared/vault";
import { VAULT_SCHEME } from "../../../shared/vault";

/** Electron wraps errors as "Error invoking remote method 'x': Error: message"; users should only see the message. */
export const errText = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, "");
const call = <T>(op: string, ...a: unknown[]) => (window.notch.tool.invoke(`vault:${op}`, ...a) as Promise<T>).catch((e) => Promise.reject(new Error(errText(e))));

export const vaultApi = {
  status: () => call<VaultStatus>("status"),
  setup: (pin: string) => call<UnlockResult>("setup", pin),
  unlockPin: (pin: string) => call<UnlockResult>("unlock-pin", pin),
  unlockHello: () => call<UnlockResult>("unlock-hello"),
  helloCancel: () => call<void>("hello-cancel"),
  recover: (code: string, pin: string) => call<UnlockResult>("recover", code, pin),
  lock: () => call<void>("lock"),
  touch: () => call<void>("touch"),
  setAuto: (sec: number) => call<void>("set-auto", sec),
  list: (force = false) => call<VaultItemMeta[] | null>("list", force),
  addFiles: () => call<{ added: number; failed: string[] }>("add-files"),
  save: (p: { id?: string; kind: Exclude<VaultKind, "file">; name: string; data: Record<string, string> }) => call<VaultItemMeta>("save", p),
  read: (id: string) => call<{ meta: VaultItemMeta; data: VaultData } | null>("read", id),
  rename: (id: string, name: string) => call<void>("rename", id, name),
  remove: (id: string) => call<void>("remove", id),
  exportFile: (id: string) => call<string | null>("export", id),
  copy: (id: string, field: string) => call<boolean>("copy", id, field),
  changePin: (oldPin: string, newPin: string) => call<UnlockResult>("change-pin", oldPin, newPin),
  newRecovery: (pin: string) => call<string | null>("new-recovery", pin),
  helloEnable: () => call<UnlockResult>("hello-enable"),
  helloDisable: () => call<void>("hello-disable"),
  destroy: (pin: string) => call<boolean>("destroy", pin),
};

/** Address of a decrypted file; only works while unlocked, with the current unlock's token. */
export const vaultUrl = (id: string, token: string | null) => `${VAULT_SCHEME}://f/${id}?t=${token ?? ""}`;

/** Live vault state: loads once and again whenever the main process says something changed (auto-lock, Face unlock set up...). */
export function useVaultStatus(): [VaultStatus | null, () => Promise<VaultStatus | null>] {
  const [st, setSt] = useState<VaultStatus | null>(null);
  const refresh = useCallback(async () => {
    try {
      const s = await vaultApi.status();
      setSt(s);
      return s;
    } catch {
      return null;
    }
  }, []);
  useEffect(() => {
    void refresh();
    return window.notch.tool.on("vault:state", () => void refresh());
  }, [refresh]);
  return [st, refresh];
}
