import { execFile } from "node:child_process";
import os from "node:os";
import type { ToolArea } from "./types";

/** CPU / memory / GPU usage for the System tile. Sampled on demand (the tile polls only while it is on screen). */

export interface SysStats {
  cpu: number; // 0-100
  cpuName: string;
  cores: number;
  memUsed: number; // bytes
  memTotal: number;
  gpu: number | null; // 0-100, null = not available
  gpuMem: number | null; // dedicated bytes in use
}

let prev = os.cpus();
function cpuLoad(): number {
  const cur = os.cpus();
  let idle = 0;
  let total = 0;
  cur.forEach((c, i) => {
    const p = prev[i] ?? c;
    const t = (Object.values(c.times) as number[]).reduce((a, b) => a + b, 0) - (Object.values(p.times) as number[]).reduce((a, b) => a + b, 0);
    idle += c.times.idle - p.times.idle;
    total += t;
  });
  prev = cur;
  return total > 0 ? Math.max(0, Math.min(100, (1 - idle / total) * 100)) : 0;
}

const PS = `$ErrorActionPreference='Stop';
$u=(Get-Counter '\GPU Engine(*)\Utilization Percentage').CounterSamples;
$m=(Get-Counter '\GPU Adapter Memory(*)\Dedicated Usage').CounterSamples;
$g=@{};foreach($s in $u){$t=($s.InstanceName -replace '.*engtype_','');$g[$t]=[double]$g[$t]+$s.CookedValue}
$mx=0;foreach($v in $g.Values){if($v -gt $mx){$mx=$v}}
@{util=$mx;mem=($m|Measure-Object CookedValue -Sum).Sum}|ConvertTo-Json -Compress`;

interface Gpu {
  util: number;
  mem: number | null;
}
let gpuBusy = false;
let gpuLast: Gpu | null = null;
let gpuFailures = 0;

function readGpu(): Promise<Gpu | null> {
  if (gpuBusy || gpuFailures >= 3) return Promise.resolve(gpuLast);
  gpuBusy = true;
  return new Promise((resolve) => {
    const done = (g: Gpu | null) => {
      gpuBusy = false;
      if (g) {
        gpuLast = g;
        gpuFailures = 0;
      } else gpuFailures++;
      resolve(gpuLast);
    };
    if (process.platform === "win32") {
      execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", PS], { windowsHide: true, timeout: 8000 }, (err, out) => {
        if (err) return done(null);
        try {
          const j = JSON.parse(out);
          done({ util: Math.min(100, Math.max(0, Number(j.util) || 0)), mem: Number.isFinite(Number(j.mem)) ? Number(j.mem) : null });
        } catch {
          done(null);
        }
      });
    } else {
      // NVIDIA on Linux; other platforms/vendors report "n/a".
      execFile("nvidia-smi", ["--query-gpu=utilization.gpu,memory.used", "--format=csv,noheader,nounits"], { timeout: 4000 }, (err, out) => {
        if (err) return done(null);
        const [u, m] = out.split("\n")[0].split(",").map((x) => Number(x.trim()));
        done(Number.isFinite(u) ? { util: u, mem: Number.isFinite(m) ? m * 1024 * 1024 : null } : null);
      });
    }
  });
}

function stats(): SysStats {
  void readGpu(); // slow (seconds): refresh in the background, report the last reading
  const gpu = gpuLast;
  const total = os.totalmem();
  return {
    cpu: cpuLoad(),
    cpuName: (os.cpus()[0]?.model ?? "CPU").replace(/\s+/g, " ").trim(),
    cores: os.cpus().length,
    memUsed: total - os.freemem(),
    memTotal: total,
    gpu: gpu ? gpu.util : null,
    gpuMem: gpu?.mem ?? null,
  };
}

export const area: ToolArea = {
  register(handle) {
    handle("tool:sysmon:stats", () => stats());
  },
};
