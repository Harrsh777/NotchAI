import { app } from "electron";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { MediaState } from "../shared/types";

/**
 * Now-playing integration via Windows' Global System Media Transport Controls (works with Spotify,
 * browsers, Apple Music, VLC, ...). A small long-lived PowerShell helper does the WinRT calls, which
 * avoids shipping a native Node module. It restarts itself with backoff if it ever dies.
 */

type Listener = (s: MediaState) => void;

let child: ChildProcessWithoutNullStreams | null = null;
let state: MediaState = { active: false };
let stopping = false;
let restarts = 0;
const listeners = new Set<Listener>();

function helperPath() {
  const packaged = join(process.resourcesPath, "media-helper.ps1");
  return app.isPackaged && existsSync(packaged) ? packaged : join(app.getAppPath(), "resources", "media-helper.ps1");
}

export function startMedia() {
  if (process.platform !== "win32" || child) return;
  stopping = false;
  child = spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", helperPath()],
    { windowsHide: true },
  );
  let buf = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buf += chunk;
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith("{")) continue;
      try {
        state = JSON.parse(line) as MediaState;
        restarts = 0;
        for (const l of listeners) l(state);
      } catch {
        /* ignore partial lines */
      }
    }
  });
  child.stderr.on("data", () => {});
  child.on("exit", () => {
    child = null;
    if (stopping) return;
    const delay = Math.min(30_000, 1000 * 2 ** restarts++);
    setTimeout(startMedia, delay);
  });
}

export function stopMedia() {
  stopping = true;
  if (child) {
    try {
      child.stdin.write("quit\n");
      child.stdin.end();
    } catch {
      /* already gone */
    }
    setTimeout(() => child?.kill(), 1500);
  }
}

export function mediaCommand(cmd: "toggle" | "next" | "prev") {
  child?.stdin.write(`${cmd}\n`);
}

export function getMediaState() {
  return state;
}

export function onMedia(l: Listener) {
  listeners.add(l);
  return () => listeners.delete(l);
}
