import { app } from "electron";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * "Hey Luma" wake word, detected locally by Windows' offline speech recognizer (System.Speech) running in a
 * small helper process. No audio leaves the PC until the wake phrase is heard; then Luma opens and streams
 * the actual request to Amazon Transcribe as usual.
 */

import type { WakeState as WakeStatus } from "../shared/types";

let child: ChildProcessWithoutNullStreams | null = null;
let wanted = false;
let restarts = 0;
let status: WakeStatus = { state: "off" };
let onWake: (rest: string) => void = () => {};
const statusListeners = new Set<(s: WakeStatus) => void>();

function setStatus(s: WakeStatus) {
  status = s;
  for (const l of statusListeners) l(s);
}

function helperPath() {
  const packaged = join(process.resourcesPath, "wake-helper.ps1");
  return app.isPackaged && existsSync(packaged) ? packaged : join(app.getAppPath(), "resources", "wake-helper.ps1");
}

export function configureWake(handler: (rest: string) => void) {
  onWake = handler;
}

export function setWakeEnabled(enabled: boolean, language: string) {
  wanted = enabled;
  if (!enabled) {
    child?.kill();
    child = null;
    setStatus({ state: "off" });
    return;
  }
  if (child) return;
  restarts = 0;
  spawnHelper(language);
}

function spawnHelper(language: string) {
  if (process.platform !== "win32") {
    setStatus({ state: "error", message: "Wake word is only available on Windows." });
    return;
  }
  const culture = language === "en-GB" ? "en-GB" : "en-US";
  setStatus({ state: "starting" });
  const proc = spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", helperPath(), "-Culture", culture],
    { windowsHide: true },
  );
  child = proc;
  let buf = "";
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk: string) => {
    buf += chunk;
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith("{")) continue;
      try {
        const msg = JSON.parse(line) as { type: string; message?: string; rest?: string };
        if (msg.type === "ready") {
          restarts = 0;
          setStatus({ state: "listening" });
        } else if (msg.type === "wake") onWake(msg.rest ?? "");
        else if (msg.type === "error") setStatus({ state: "error", message: msg.message });
      } catch {
        /* partial line */
      }
    }
  });
  proc.stderr.on("data", () => {});
  proc.on("exit", () => {
    if (child === proc) child = null;
    if (!wanted) return;
    if (status.state === "error" && restarts >= 3) return; // persistent failure (e.g. no recognizer installed)
    const delay = Math.min(30_000, 1500 * 2 ** restarts++);
    setTimeout(() => wanted && !child && spawnHelper(language), delay);
  });
}

export function stopWake() {
  wanted = false;
  child?.kill();
  child = null;
}

export function getWakeStatus() {
  return status;
}

export function onWakeStatus(l: (s: WakeStatus) => void) {
  statusListeners.add(l);
  return () => statusListeners.delete(l);
}
