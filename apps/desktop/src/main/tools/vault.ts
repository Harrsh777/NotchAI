import { app, BrowserWindow, clipboard, dialog, protocol, powerMonitor, type IpcMainInvokeEvent } from "electron";
import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
import type { ToolArea } from "./types";
import { store } from "../store";
import { getNotch } from "../windows";
import { ignoreClipboardText } from "./productivity";
import { Vault, UnavailableError } from "../vault/store";
import { CloudBackend } from "../vault/cloud";
import { FileLocalStore } from "../vault/local";
import { cancelHello, helloCreate, helloMessage, helloSign, helloSupported } from "../vault/hello";
import { VAULT_SCHEME_PRIVILEGE } from "../vault/scheme";
import { apiFetch, authState, AuthRequiredError, onAuth } from "../auth";
import { cardSub, INLINE_MIME, VAULT_SCHEME, type CardData, type LoginData, type NoteData, type UnlockResult, type VaultStatus } from "../../shared/vault";

/**
 * The vault tile, main-process side. The vault lives in the NotchAI cloud, encrypted on this PC before it leaves it
 * (see main/vault/store.ts and the server's vault.ts). The Vault Key exists only in this process's memory, only while
 * unlocked. Files are decrypted on the fly and streamed to the notch through the `notchai-vault:` scheme (no temp
 * files of plain data); the scheme refuses every request without the token of the current unlock.
 */

// The scheme must be registered before the app is ready; see main/vault/scheme.ts (shared with insight.ts, which owns the single call).
void VAULT_SCHEME_PRIVILEGE;

// ---------- one vault per signed-in account ----------

let cur: { sub: string; vault: Vault; loadedAt: number } | null = null;

async function api(path: string, init?: RequestInit) {
  try {
    return await apiFetch(path, init);
  } catch (err) {
    if (err instanceof AuthRequiredError) throw Object.assign(new Error("Sign in required"), { name: "AuthRequiredError" });
    throw err;
  }
}

const signedInSub = () => {
  const a = authState();
  return a.status === "signed-in" ? a.user.id : null;
};

/** The current account's vault; throws "sign in" when nobody is signed in. Switching account locks and drops the old one. */
function vaultNow(): Vault {
  const sub = signedInSub();
  if (!sub) throw new UnavailableError("Sign in to NotchAI to use your vault.", true);
  if (cur?.sub !== sub) {
    cur?.vault.lock();
    const dir = join(app.getPath("userData"), "vault-local", createHash("sha256").update(sub).digest("hex").slice(0, 24));
    cur = { sub, loadedAt: 0, vault: new Vault(new CloudBackend(api), new FileLocalStore(dir)) };
  }
  return cur.vault;
}

/** The vault with its header read from the cloud (at most every 30 s while locked). */
async function loaded(force = false): Promise<Vault> {
  const v = vaultNow();
  if (force || !cur!.loadedAt || (!v.isUnlocked() && Date.now() - cur!.loadedAt > 30_000)) {
    await v.load();
    cur!.loadedAt = Date.now();
  }
  return v;
}

/** The vault if it is open right now (no network). */
const openVault = () => (cur && cur.vault.isUnlocked() ? cur.vault : null);

// ---------- lock state ----------

let token: string | null = null;
let autoSec = 60;
let timer: NodeJS.Timeout | undefined;
let busy = 0;
let helloBusy = false;
let clipTimer: NodeJS.Timeout | undefined;
let lockWhenIdle = false;
let lastSync = 0;

const str = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : null);

function emit() {
  const win = getNotch();
  if (win && !win.isDestroyed()) win.webContents.send("tool:vault:state");
}

function protect(on: boolean) {
  const win = getNotch();
  if (!win || win.isDestroyed()) return;
  // While open, the vault is hidden from screenshots and screen sharing no matter the user's general setting.
  win.setContentProtection(on || store().getSettings().hideFromCapture);
}

function arm() {
  clearTimeout(timer);
  if (!openVault() || autoSec <= 0) return;
  timer = setTimeout(() => {
    if (busy > 0) return arm();
    lock();
  }, autoSec * 1000);
  timer.unref();
}

function lock() {
  clearTimeout(timer);
  cancelHello();
  const was = !!openVault();
  cur?.vault.lock();
  token = null;
  protect(false);
  if (was) emit();
}

function opened() {
  token = randomBytes(18).toString("hex");
  lastSync = Date.now();
  protect(true);
  arm();
  emit();
}

const offlineText = (e: unknown) => (e instanceof UnavailableError ? e.message : "Can't reach NotchAI right now. Check your internet connection.");

async function status(): Promise<VaultStatus> {
  const base = { autoLockSec: autoSec, helloAvailable: false, helloEnrolled: false, wait: 0, failed: 0, count: 0, usedBytes: 0, quotaBytes: 0, plan: "free" };
  let v: Vault;
  try {
    v = await loaded();
  } catch (e) {
    const open = openVault();
    if (open) v = open; // already unlocked: a dropped connection doesn't close the vault
    else return { ...base, exists: false, unlocked: false, token: null, offline: offlineText(e), signIn: e instanceof UnavailableError && e.signIn };
  }
  const hello = process.platform === "win32" && (await Promise.race([helloSupported(), new Promise<boolean>((r) => setTimeout(() => r(false), 2500))]));
  const u = v.usage();
  return {
    exists: v.exists(),
    unlocked: v.isUnlocked(),
    token: v.isUnlocked() ? token : null,
    helloAvailable: hello,
    helloEnrolled: v.helloEnrolled(),
    wait: v.wait(),
    failed: v.failed(),
    autoLockSec: autoSec,
    count: v.isUnlocked() ? v.count() : 0,
    offline: null,
    signIn: false,
    usedBytes: u.usedBytes,
    quotaBytes: u.quotaBytes,
    plan: u.plan,
  };
}

async function guarded<T>(fn: (v: Vault) => Promise<T>): Promise<T> {
  busy++;
  try {
    return await fn(await loaded());
  } finally {
    busy--;
    if (busy === 0 && lockWhenIdle) {
      lockWhenIdle = false;
      lock();
    } else arm();
  }
}

/** Turns "can't reach the cloud" into a result the lock screen can show, instead of an IPC error. */
async function asResult(fn: () => Promise<UnlockResult>): Promise<UnlockResult> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof UnavailableError) return { ok: false, error: "offline", message: e.message, wait: e.wait || undefined };
    return { ok: false, error: "invalid", message: (e as Error).message || "Something went wrong." };
  }
}

const parentOf = (e: IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender) ?? getNotch() ?? undefined;

// ---------- the decrypting protocol ----------

function parseRange(h: string | null, size: number): { start: number; end: number } | "bad" | null {
  if (!h) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(h.trim());
  if (!m || (!m[1] && !m[2])) return "bad";
  let start: number;
  let end: number;
  if (!m[1]) {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  }
  return start > end || start >= size ? "bad" : { start, end };
}

async function serve(req: Request): Promise<Response> {
  const fail = (status: number) => new Response(null, { status, headers: { "cache-control": "no-store" } });
  try {
    const u = new URL(req.url);
    const vault = openVault();
    if (!vault || !token || u.searchParams.get("t") !== token) return fail(403);
    const id = u.pathname.replace(/^\//, "");
    if (!/^[0-9a-f-]{36}$/.test(id)) return fail(404);
    const probe = await vault.open(id); // cheap: the open cloud object is shared between requests
    const mime = probe.meta.mime ?? "";
    if (probe.meta.kind !== "file" || !INLINE_MIME.test(mime)) return fail(415);
    const size = probe.size;
    const range = parseRange(req.headers.get("range"), size);
    if (range === "bad") return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    const start = range?.start ?? 0;
    const end = range?.end ?? size - 1;
    const { chunks } = await vault.open(id, start, end);
    arm();
    const body = new ReadableStream<Uint8Array>({
      async pull(c) {
        try {
          const r = await chunks.next();
          if (r.done) c.close();
          else c.enqueue(new Uint8Array(r.value.buffer, r.value.byteOffset, r.value.byteLength));
        } catch (e) {
          c.error(e);
        }
      },
      cancel: () => void chunks.return(undefined),
    });
    const headers: Record<string, string> = {
      "content-type": mime,
      "content-length": String(size === 0 ? 0 : end - start + 1),
      "accept-ranges": "bytes",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    };
    if (range) headers["content-range"] = `bytes ${start}-${end}/${size}`;
    return new Response(body, { status: range ? 206 : 200, headers });
  } catch {
    return fail(404);
  }
}

// ---------- IPC ----------

const fail = (message: string): UnlockResult => ({ ok: false, error: "invalid", message });

/** Hello is verified by Windows itself; the signature it returns is the key that unwraps the vault. */
async function unlockHello(): Promise<UnlockResult> {
  return asResult(async () => {
    const v = await loaded();
    if (v.isUnlocked()) return { ok: true };
    const ch = v.helloChallenge();
    if (!ch) return { ok: false, error: "hello", message: "Face unlock isn't set up on this PC." };
    if (helloBusy) return { ok: false, error: "hello", message: "Face unlock is already open." };
    helloBusy = true;
    try {
      const r = await helloSign(ch);
      if (!r.ok) return { ok: false, error: r.error === "Cancelled" ? "cancelled" : "hello", message: helloMessage(r.error) };
      const res = await v.unlockWithHello(r.sig!);
      r.sig?.fill(0);
      if (res.ok) opened();
      return res;
    } finally {
      helloBusy = false;
    }
  });
}

export const area: ToolArea = {
  register(handle) {
    app.whenReady().then(() => {
      protocol.handle(VAULT_SCHEME, serve);
      powerMonitor.on("lock-screen", lock);
      powerMonitor.on("suspend", lock);
      // Find out early whether Windows Hello is set up, so the lock screen knows at once.
      setTimeout(() => void helloSupported().then(emit), 4000).unref();
    });
    app.on("will-quit", lock);
    // Signing out or switching account closes the vault straight away.
    let lastSub = signedInSub();
    onAuth(() => {
      const now = signedInSub();
      if (now === lastSub) return;
      lastSub = now;
      lock();
      cur = null;
      emit();
    });

    handle("tool:vault:status", () => status());

    handle("tool:vault:setup", (_e, pin: unknown) =>
      asResult(async () => {
        const v = await loaded(true);
        const r = await v.create(String(pin));
        if (r.ok) {
          cur!.loadedAt = Date.now();
          opened();
        }
        return r;
      }),
    );

    handle("tool:vault:unlock-pin", (_e, pin: unknown) =>
      asResult(async () => {
        cancelHello();
        const v = await loaded();
        const r = await v.unlockWithPin(typeof pin === "string" ? pin : "");
        if (r.ok) opened();
        return r;
      }),
    );
    handle("tool:vault:unlock-hello", () => unlockHello());
    handle("tool:vault:hello-cancel", () => cancelHello());

    handle("tool:vault:recover", (_e, code: unknown, pin: unknown) =>
      asResult(async () => {
        const v = await loaded(true);
        const r = await v.recover(String(code ?? ""), String(pin ?? ""));
        if (r.ok) opened();
        return r;
      }),
    );

    handle("tool:vault:lock", () => {
      // Closing the notch mid-upload must not cut the upload off; lock as soon as it ends.
      if (busy > 0) lockWhenIdle = true;
      else lock();
    });
    handle("tool:vault:touch", () => arm());
    handle("tool:vault:set-auto", (_e, sec: unknown) => {
      if (typeof sec === "number" && sec >= 0 && sec <= 3600) autoSec = Math.round(sec);
      arm();
    });

    /** The items, brought up to date with other devices (at most every 20 s). */
    handle("tool:vault:list", async (_e, force: unknown) => {
      const v = openVault();
      if (!v) return null;
      arm();
      if (force === true || Date.now() - lastSync > 20_000) {
        lastSync = Date.now();
        await v.refresh().catch(() => {});
      }
      return v.list();
    });

    /** Pick files with the system dialog; they are encrypted on this PC and uploaded. */
    handle("tool:vault:add-files", (e) =>
      guarded(async (v) => {
        if (!v.isUnlocked()) return { added: 0, failed: [] as string[] };
        const win = parentOf(e);
        const opts = { title: "Add to your vault", properties: ["openFile" as const, "multiSelections" as const] };
        const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
        if (r.canceled) return { added: 0, failed: [] as string[] };
        let added = 0;
        const failed: string[] = [];
        for (const p of r.filePaths) {
          try {
            await v.addFile(p);
            added++;
          } catch (err) {
            failed.push(`${p.split(/[\\/]/).pop()}: ${(err as Error).message}`);
          }
        }
        emit();
        return { added, failed };
      }),
    );

    handle("tool:vault:save", (_e, p: unknown) =>
      guarded(async (v) => {
        const d = (p ?? {}) as { id?: unknown; kind?: unknown; name?: unknown; data?: Record<string, unknown> };
        const id = d.id == null ? undefined : str(d.id, 60) ?? undefined;
        const name = str(d.name, 120) ?? "";
        const f = (k: string, max = 5000) => str(d.data?.[k], max) ?? "";
        if (d.kind === "note") {
          const data: NoteData = { text: f("text", 200_000) };
          return v.saveText("note", name || data.text.split("\n")[0].slice(0, 60) || "Note", undefined, data, id);
        }
        if (d.kind === "card") {
          const data: CardData = { holder: f("holder", 120), number: f("number", 40), expiry: f("expiry", 12), cvv: f("cvv", 8), pin: f("pin", 12), notes: f("notes") };
          return v.saveText("card", name || "Card", cardSub(data.number), data, id);
        }
        if (d.kind === "login") {
          const data: LoginData = { site: f("site", 300), username: f("username", 300), password: f("password", 1000), notes: f("notes") };
          return v.saveText("login", name || data.site || "Password", data.username || data.site, data, id);
        }
        throw new Error("Unknown kind");
      }),
    );

    handle("tool:vault:read", (_e, id: unknown) =>
      guarded(async (v) => {
        const i = str(id, 60);
        return i ? v.readText(i) : null;
      }),
    );

    handle("tool:vault:rename", (_e, id: unknown, name: unknown) =>
      guarded(async (v) => {
        const i = str(id, 60);
        const n = str(name, 200);
        if (i && n?.trim()) await v.rename(i, n.trim());
      }),
    );

    handle("tool:vault:remove", (_e, id: unknown) =>
      guarded(async (v) => {
        const i = str(id, 60);
        if (i) await v.remove(i);
        emit();
      }),
    );

    /** Decrypt one file to a place the user picks. This is the only way plain data leaves the vault. */
    handle("tool:vault:export", (e, id: unknown) =>
      guarded(async (v) => {
        const i = str(id, 60);
        if (!i || !v.isUnlocked()) return null;
        const meta = v.list().find((m) => m.id === i);
        if (!meta || meta.kind !== "file") return null;
        const win = parentOf(e);
        const opts = { title: "Save a decrypted copy", defaultPath: meta.name };
        const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
        if (r.canceled || !r.filePath) return null;
        await v.exportTo(i, r.filePath);
        return r.filePath;
      }),
    );

    /** Copies one secret field from here, so it needn't pass through the page again, and clears the clipboard after 20 seconds. */
    handle("tool:vault:copy", async (_e, id: unknown, field: unknown) => {
      const v = openVault();
      const i = str(id, 60);
      const k = str(field, 20);
      if (!v || !i || !k) return false;
      const { data } = await v.readText(i);
      const val = (data as unknown as Record<string, unknown>)[k];
      if (typeof val !== "string" || !val) return false;
      ignoreClipboardText(val); // the clipboard-history tile must never record it
      await clipboard.writeText(val);
      clearTimeout(clipTimer);
      clipTimer = setTimeout(() => {
        void (async () => {
          if ((await clipboard.readText()) === val) await clipboard.clear();
          ignoreClipboardText(null);
        })().catch(() => ignoreClipboardText(null));
      }, 20_000);
      clipTimer.unref();
      arm();
      return true;
    });

    handle("tool:vault:change-pin", (_e, oldPin: unknown, newPin: unknown) => asResult(() => guarded((v) => v.changePin(String(oldPin ?? ""), String(newPin ?? "")))));
    handle("tool:vault:new-recovery", (_e, pin: unknown) => guarded((v) => v.newRecoveryKey(String(pin ?? ""))));

    /** Face unlock for this PC: Windows asks for the face / fingerprint to create the key and signs twice to prove it's stable. */
    handle("tool:vault:hello-enable", () =>
      asResult(async () => {
        const v = openVault();
        if (!v) return fail("Unlock the vault first.");
        if (!(await helloSupported())) return fail("Windows Hello isn't set up on this PC. Set it up in Windows Settings → Accounts → Sign-in options.");
        if (helloBusy) return fail("Windows Hello is already open.");
        helloBusy = true;
        busy++;
        try {
          const challenge = randomBytes(32);
          const r = await helloCreate(challenge);
          if (!r.ok) return { ok: false, error: r.error === "Cancelled" ? "cancelled" : "hello", message: helloMessage(r.error) } as UnlockResult;
          const done = await v.enableHello(r.sig!, challenge);
          r.sig?.fill(0);
          emit();
          return done ? { ok: true } : fail("Unlock the vault first.");
        } finally {
          helloBusy = false;
          busy--;
          arm();
        }
      }),
    );
    handle("tool:vault:hello-disable", async () => {
      const v = await loaded();
      await v.disableHello();
      emit();
    });

    handle("tool:vault:destroy", async (_e, pin: unknown) => {
      const v = await loaded(true);
      const ok = await v.destroy(String(pin ?? ""));
      if (ok) {
        lock();
        cur!.loadedAt = 0;
        emit();
      }
      return ok;
    });
  },
};
