import { app } from "electron";
import { spawn, type ChildProcess } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ToolArea } from "./types";
import { getNotch } from "../windows";

/**
 * Keyboard Sound: while it is on, every key press anywhere on the PC plays a typewriter sound in the notch.
 * A small PowerShell helper watches key state (no native module needed) and prints ONE LETTER per press:
 * the kind of key (letter, space, enter, backspace), never which key it was. Nothing is stored or sent anywhere.
 */

const KEYS_PS = String.raw`
$ErrorActionPreference='SilentlyContinue'
Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
public static class NK{[DllImport("user32.dll")]public static extern short GetAsyncKeyState(int k);}
'@
$down=New-Object 'bool[]' 256
while($true){
  $out=''
  for($k=8;$k -le 254;$k++){
    $p=([NK]::GetAsyncKeyState($k) -band 0x8000) -ne 0
    if($p -and -not $down[$k]){
      if($k -ge 16 -and $k -le 18){}            # shift / ctrl / alt
      elseif($k -in 91,92,93,20,144,145){}      # win keys, apps, caps/num/scroll lock
      elseif($k -eq 160 -or $k -eq 161 -or $k -eq 162 -or $k -eq 163 -or $k -eq 164 -or $k -eq 165){}
      elseif($k -eq 32){$out+='s'}
      elseif($k -eq 13){$out+='e'}
      elseif($k -eq 8 -or $k -eq 46){$out+='b'}
      else{$out+='k'}
    }
    $down[$k]=$p
  }
  if($out){[Console]::Out.WriteLine($out);[Console]::Out.Flush()}
  Start-Sleep -Milliseconds 8
}
`;

// The sound is played by the notch page without a click on it first, so let it start audio on its own.
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

let on = false;
let child: ChildProcess | undefined;
const stateFile = () => join(app.getPath("userData"), "keysound.json");

const sendHits = (kinds: string) => {
  const w = getNotch();
  if (w && !w.isDestroyed()) w.webContents.send("tool:keysound:hit", kinds);
};
const sendState = () => {
  const w = getNotch();
  if (w && !w.isDestroyed()) w.webContents.send("tool:keysound:state", on);
};

async function start() {
  if (child || process.platform !== "win32") return;
  const path = join(app.getPath("userData"), "keysound.ps1");
  await writeFile(path, KEYS_PS, "utf8");
  if (child || !on) return;
  const c = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  child = c;
  c.stdout?.setEncoding("utf8");
  c.stdout?.on("data", (d: string) => {
    const kinds = d.replace(/[^skeb]/g, "").slice(0, 16);
    if (kinds) sendHits(kinds);
  });
  c.on("exit", () => {
    if (child === c) child = undefined;
  });
}

function stop() {
  const c = child;
  child = undefined;
  try {
    c?.kill();
  } catch {
    /* already gone */
  }
}

function set(v: boolean) {
  on = v;
  if (on) void start();
  else stop();
  void writeFile(stateFile(), JSON.stringify({ on })).catch(() => {});
  sendState();
}

export const area: ToolArea = {
  register(handle) {
    void readFile(stateFile(), "utf8")
      .then((t) => {
        if (JSON.parse(t)?.on === true) set(true);
      })
      .catch(() => {});
    handle("tool:keysound:get", () => on);
    handle("tool:keysound:set", (_e, v: unknown) => {
      set(v === true);
      return on;
    });
  },
};

app.on("will-quit", stop);
