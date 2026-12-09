import { useSyncExternalStore } from "react";
import { Activity } from "lucide-react";
import type { ToolDef } from "../kit";

interface Stats {
  cpu: number;
  cpuName: string;
  cores: number;
  memUsed: number;
  memTotal: number;
  gpu: number | null;
  gpuMem: number | null;
}

/* One shared poller: runs only while a face or view is mounted. */
let stats: Stats | null = null;
let history: { cpu: number[]; mem: number[]; gpu: number[] } = { cpu: [], mem: [], gpu: [] };
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;
const HIST = 40;

const push = (a: number[], v: number) => [...a, v].slice(-HIST);

async function tick() {
  if (busy) return;
  busy = true;
  try {
    const s = (await window.notch.tool.invoke("sysmon:stats")) as Stats;
    stats = s;
    history = {
      cpu: push(history.cpu, s.cpu),
      mem: push(history.mem, (s.memUsed / s.memTotal) * 100),
      gpu: push(history.gpu, s.gpu ?? 0),
    };
    subs.forEach((f) => f());
  } catch {
    /* keep the last reading */
  } finally {
    busy = false;
  }
}

function useStats(): Stats | null {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      if (subs.size === 1) {
        void tick();
        timer = setInterval(tick, 2000);
      }
      return () => {
        subs.delete(cb);
        if (subs.size === 0 && timer) {
          clearInterval(timer);
          timer = null;
        }
      };
    },
    () => stats,
  );
}
const useHistory = () => useSyncExternalStore((cb) => (subs.add(cb), () => void subs.delete(cb)), () => history);

const gb = (b: number) => (b / 1024 ** 3).toFixed(1);
const tone = (p: number) => (p > 85 ? "#ff5a5f" : p > 65 ? "#ffcc4d" : "#5ad17a");

function Spark({ data, color }: { data: number[]; color: string }) {
  if (data.length < 2) return <svg viewBox="0 0 100 24" width="100%" height="24" />;
  const step = 100 / (HIST - 1);
  const x0 = 100 - (data.length - 1) * step;
  const pts = data.map((v, i) => `${(x0 + i * step).toFixed(1)},${(22 - (Math.min(100, v) / 100) * 20).toFixed(1)}`).join(" ");
  return (
    <svg viewBox="0 0 100 24" width="100%" height="24" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Meter({ label, pct, detail, data }: { label: string; pct: number | null; detail: string; data: number[] }) {
  const p = pct ?? 0;
  const c = pct == null ? "var(--text-3)" : tone(p);
  return (
    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6, padding: 14, borderRadius: 14, background: "var(--fill)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--text-3)", fontWeight: 500 }}>
        <span>{label}</span>
        <span style={{ fontVariantNumeric: "tabular-nums", color: "var(--text)", fontSize: 20, fontWeight: 600 }}>{pct == null ? "n/a" : `${Math.round(p)}%`}</span>
      </div>
      <div style={{ height: 6, borderRadius: 3, background: "var(--fill-2)", overflow: "hidden" }}>
        <div style={{ width: `${p}%`, height: "100%", background: c, transition: "width .6s var(--ease)" }} />
      </div>
      <Spark data={data} color={c} />
      <div style={{ fontSize: 11, color: "var(--text-3)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{detail}</div>
    </div>
  );
}

function Face() {
  const s = useStats();
  const rows: [string, number | null][] = [
    ["CPU", s?.cpu ?? null],
    ["MEM", s ? (s.memUsed / s.memTotal) * 100 : null],
    ["GPU", s?.gpu ?? null],
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: 7, height: "100%" }}>
      {rows.map(([l, p]) => (
        <div key={l} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11, color: "var(--text-3)" }}>
          <span style={{ width: 28 }}>{l}</span>
          <div style={{ flex: 1, height: 4, borderRadius: 2, background: "var(--fill-2)", overflow: "hidden" }}>
            <div style={{ width: `${p ?? 0}%`, height: "100%", background: p == null ? "transparent" : tone(p), transition: "width .6s var(--ease)" }} />
          </div>
          <span style={{ width: 28, textAlign: "right", fontVariantNumeric: "tabular-nums", color: "var(--text)" }}>{p == null ? "–" : `${Math.round(p)}%`}</span>
        </div>
      ))}
    </div>
  );
}

function View() {
  const s = useStats();
  const h = useHistory();
  if (!s) return <div style={{ display: "grid", placeItems: "center", height: "100%", color: "var(--text-3)", fontSize: 13 }}>Reading system stats…</div>;
  const memPct = (s.memUsed / s.memTotal) * 100;
  return (
    <div style={{ display: "flex", gap: 12, padding: "4px 18px 18px", height: "100%" }}>
      <Meter label="CPU" pct={s.cpu} detail={`${s.cores} threads · ${s.cpuName}`} data={h.cpu} />
      <Meter label="Memory" pct={memPct} detail={`${gb(s.memUsed)} of ${gb(s.memTotal)} GB used`} data={h.mem} />
      <Meter label="GPU" pct={s.gpu} detail={s.gpu == null ? "Not available on this system" : s.gpuMem != null ? `${gb(s.gpuMem)} GB video memory in use` : "Utilization"} data={h.gpu} />
    </div>
  );
}

export const tool: ToolDef = {
  key: "sysmon",
  name: "System",
  icon: Activity,
  span: "w",
  size: [640, 260],
  keywords: "cpu gpu memory ram performance usage monitor",
  Face,
  View,
};
