import { app, Notification } from "electron";
import { autoUpdater } from "electron-updater";
import { SITE_URL } from "../shared/endpoints";
import type { UpdateStatus } from "../shared/update";

/**
 * Keeps the installed app current. Installers are published to <site>/downloads/ together with latest.yml
 * (see infra/upload-installer.mjs); this checks that file, downloads a newer installer in the background
 * (only the changed blocks when it can) and installs it silently the next time NotchAI quits, or right away
 * when the user presses "Restart to update".
 */

const FIRST_CHECK_MS = 25_000;
const EVERY_MS = 4 * 60 * 60_000;

let status: UpdateStatus = { state: "idle", current: app.getVersion() };
let listener: (s: UpdateStatus) => void = () => {};
let timer: NodeJS.Timeout | null = null;
let installing = false;

function set(patch: Partial<UpdateStatus>) {
  status = { ...status, ...patch, current: app.getVersion() };
  listener(status);
}

const supported = () => app.isPackaged && process.platform === "win32";

const friendly = (err: unknown) => {
  const m = (err as Error)?.message ?? "";
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET|net::|EAI_AGAIN|getaddrinfo/i.test(m)) return "Can't reach the update server. Check your internet connection.";
  if (/404|not found|latest\.yml/i.test(m)) return "No update information has been published yet.";
  return "Couldn't check for updates. Try again in a little while.";
};

/** Call once at start-up. `onChange` is told about every status change (to forward to the windows and the tray). */
export function initUpdater(onChange: (s: UpdateStatus) => void) {
  listener = onChange;
  if (!supported()) {
    set({ state: "unsupported" });
    return;
  }
  autoUpdater.setFeedURL({ provider: "generic", url: `${SITE_URL}/downloads/` });
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.logger = null;

  autoUpdater.on("checking-for-update", () => set({ state: "checking", error: undefined }));
  autoUpdater.on("update-available", (i) => set({ state: "downloading", version: i.version, percent: 0 }));
  autoUpdater.on("update-not-available", () => set({ state: "uptodate", version: undefined, percent: undefined, checkedAt: Date.now() }));
  autoUpdater.on("download-progress", (p) => set({ state: "downloading", percent: Math.round(p.percent) }));
  autoUpdater.on("update-downloaded", (i) => {
    set({ state: "ready", version: i.version, percent: 100, checkedAt: Date.now() });
    try {
      const n = new Notification({ title: `NotchAI ${i.version} is ready`, body: "Restart to finish updating. It also installs the next time NotchAI closes." });
      n.on("click", () => installNow());
      n.show();
    } catch {
      /* notifications unavailable */
    }
  });
  autoUpdater.on("error", (err) => set({ state: "error", error: friendly(err), checkedAt: Date.now() }));

  setTimeout(() => void checkForUpdates(), FIRST_CHECK_MS).unref?.();
  timer = setInterval(() => void checkForUpdates(), EVERY_MS);
  timer.unref?.();
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  if (!supported()) return status;
  if (status.state === "checking" || status.state === "downloading" || status.state === "ready") return status;
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    set({ state: "error", error: friendly(err), checkedAt: Date.now() });
  }
  return status;
}

/** Closes NotchAI, runs the installer silently and starts the new version. */
export function installNow() {
  if (status.state !== "ready" || installing) return false;
  installing = true;
  // isSilent, isForceRunAfter: no installer window, and the app comes back by itself.
  setImmediate(() => autoUpdater.quitAndInstall(true, true));
  return true;
}

export const getUpdateStatus = () => ({ ...status, current: app.getVersion() });

export function stopUpdater() {
  if (timer) clearInterval(timer);
  timer = null;
}
