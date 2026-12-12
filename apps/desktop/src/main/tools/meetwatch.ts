import { app } from "electron";
import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ToolArea } from "./types";
import { store } from "../store";
import { getNotch } from "../windows";
import { detectMeeting, MeetingTracker, parseSnapshot, type MeetingInfo } from "../../shared/meetwatch";

/**
 * Meeting detection. Only runs while "Meeting detection" is on in Settings. Every few seconds it looks at the
 * titles of open browser / Teams / Zoom windows and at which programs hold the microphone, decides whether a call
 * is going on, and tells the notch. With "Take notes automatically" on it also asks the notch to start listening.
 * Nothing is read except window titles and the names of programs using the mic; nothing leaves the PC.
 */

const TICK_MS = 5000;

const PROBE = `
$ErrorActionPreference='SilentlyContinue'
$names='chrome|msedge|firefox|brave|opera|vivaldi|arc|ms-teams|teams|msteams|zoom|webex|ciscocollabhost|atmgr'
$w=@(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -and $_.ProcessName -match $names } | ForEach-Object { @{n=$_.ProcessName;t=$_.MainWindowTitle} })
$mic=@()
Get-ChildItem "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone" -Recurse | ForEach-Object {
  if($_.PSChildName -match 'powershell|notchai|electron'){return}
  $p=Get-ItemProperty -LiteralPath $_.PSPath
  if($p.LastUsedTimeStart -gt 0 -and $p.LastUsedTimeStop -eq 0){ $mic += ($_.PSChildName -split '#')[-1] }
}
ConvertTo-Json -Compress -InputObject @{w=$w;mic=$mic}
`;

let scriptPath: Promise<string> | null = null;
const script = () =>
  (scriptPath ??= (async () => {
    const f = join(app.getPath("userData"), "meetwatch-probe.ps1");
    await writeFile(f, PROBE, "utf8");
    return f;
  })());

async function snapshot() {
  let f: string;
  try {
    f = await script();
  } catch {
    scriptPath = null;
    return null;
  }
  return new Promise<ReturnType<typeof parseSnapshot>>((resolve) => {
    const child = execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", f], { timeout: 8000, windowsHide: true, maxBuffer: 2_000_000 }, (err, out) => {
      resolve(err ? null : parseSnapshot(String(out)));
    });
    child.stdin?.end();
  });
}

const tracker = new MeetingTracker();
let timer: NodeJS.Timeout | undefined;
let busy = false;
let wasOn = false;

type Published = (MeetingInfo & { since: number }) | null;

function publish(state: Published) {
  const win = getNotch();
  if (!win || win.isDestroyed()) return;
  win.webContents.send("tool:meetwatch:state", state);
}

/** Starts listening in the notch. The call runs in the page with a user gesture, which capturing the PC's sound needs. */
function autoListen() {
  const win = getNotch();
  if (!win || win.isDestroyed()) return;
  void win.webContents.executeJavaScript("window.__notchMeetingAuto && window.__notchMeetingAuto()", true).catch(() => {});
}

async function tick() {
  if (busy) return;
  busy = true;
  try {
    const s = store().getSettings();
    if (!s.meetingDetect || process.platform !== "win32") {
      if (wasOn) {
        wasOn = false;
        tracker.current = null;
        publish(null);
      }
      return;
    }
    wasOn = true;
    const snap = await snapshot();
    if (!snap) return; // a failed probe says nothing about the call; keep the last state
    const before = tracker.current;
    const changed = tracker.update(detectMeeting(snap), Date.now());
    if (!changed) return;
    publish(tracker.current);
    if (tracker.current && !before && s.meetingAutoNotes) autoListen();
  } catch {
    /* never let the watcher crash the app */
  } finally {
    busy = false;
  }
}

export const area: ToolArea = {
  register(handle) {
    timer = setInterval(() => void tick(), TICK_MS);
    timer.unref();
    void tick();
    /** The notch asks for the current state when it starts or the setting changes. */
    handle("tool:meetwatch:state", () => (store().getSettings().meetingDetect ? tracker.current : null));
    /** The Settings toggle changed: re-check right away instead of waiting for the next tick. */
    handle("tool:meetwatch:poke", () => {
      void tick();
      return true;
    });
  },
};

app.on("will-quit", () => {
  if (timer) clearInterval(timer);
});
