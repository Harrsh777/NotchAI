import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { FolderOpen, Play, Square, Trash2, Video } from "lucide-react";
import { Seg, Toggle, useLocal, type ToolDef } from "../kit";
import { useNotch } from "../context";
import { DEFAULT_REC, type RecorderOptions, type RecorderStatus, type RecQuality, type RecordingInfo, type ZoomIntensity } from "../../../../shared/recorder";

/* One shared view of the recorder's state (it lives in the main process), for the face and the view. */
let status: RecorderStatus = { state: "idle", nativeHeight: 1080 };
const subs = new Set<() => void>();
let off: (() => void) | null = null;
const set = (s: RecorderStatus) => {
  status = s;
  subs.forEach((f) => f());
};

function useStatus(): RecorderStatus {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      if (subs.size === 1) {
        void window.notch.tool.invoke("recorder:status").then((s: RecorderStatus) => s && set(s));
        off = window.notch.tool.on("recorder:status", (s: RecorderStatus) => set(s));
      }
      return () => {
        subs.delete(cb);
        if (subs.size === 0) {
          off?.();
          off = null;
        }
      };
    },
    () => status,
  );
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
function useElapsed(startedAt?: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [startedAt]);
  return startedAt ? now - startedAt : 0;
}

function Face() {
  const st = useStatus();
  const ms = useElapsed(st.startedAt);
  const rec = st.state === "recording";
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", gap: 6 }}>
      <Video size={22} color={rec ? "#ff5a5f" : undefined} />
      <span style={{ fontSize: 11.5, color: rec ? "#ff5a5f" : "var(--text-3)", fontVariantNumeric: "tabular-nums" }}>
        {rec ? `● ${mmss(ms)}` : st.state === "saving" ? "Saving…" : st.state === "starting" ? "Starting…" : "Record"}
      </span>
    </div>
  );
}

const sizeOf = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);

function View() {
  const { flash } = useNotch();
  const st = useStatus();
  const ms = useElapsed(st.startedAt);
  const [o, setO] = useLocal<RecorderOptions>("rec", DEFAULT_REC);
  const [list, setList] = useState<RecordingInfo[]>([]);
  const busy = st.state === "starting" || st.state === "saving";
  const rec = st.state === "recording";

  const refresh = useCallback(() => void window.notch.tool.invoke("recorder:list").then((l: RecordingInfo[]) => setList(Array.isArray(l) ? l : [])), []);
  useEffect(refresh, [refresh, st.state]);
  useEffect(() => {
    void window.notch.tool.invoke("recorder:options", o);
  }, [o]);
  useEffect(() => {
    if (st.error) flash(st.error, "warn");
  }, [st.error, flash]);

  const patch = (p: Partial<RecorderOptions>) => setO({ ...o, ...p });
  const toggle = () => (rec ? window.notch.tool.invoke("recorder:stop") : window.notch.tool.invoke("recorder:start", o));
  const tooSmall = (q: RecQuality) => (q === "4k" && st.nativeHeight < 2160) || (q === "1440p" && st.nativeHeight < 1440);

  const row = (label: string, hint: string, control: React.ReactNode) => (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "7px 0" }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13 }}>{label}</div>
        <div style={{ fontSize: 11, color: "var(--text-3)" }}>{hint}</div>
      </div>
      {control}
    </div>
  );

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1.1fr 1fr", gap: 22, padding: "2px 18px 16px", height: "100%", minHeight: 0 }}>
      <div style={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
        {row("Smart Zoom", "Zooms in on what you click, type or scroll", <Toggle on={o.smartZoom} onClick={() => patch({ smartZoom: !o.smartZoom })} />)}
        {row("Cursor tracking", "The view follows your pointer", <Toggle on={o.cursorTracking} onClick={() => patch({ cursorTracking: !o.cursorTracking })} />)}
        {row("Cursor highlight", "A glow and a ripple on every click", <Toggle on={o.cursorHighlight} onClick={() => patch({ cursorHighlight: !o.cursorHighlight })} />)}
        {row(
          "Zoom intensity",
          "1.2× · 1.4× · 1.6×",
          <Seg<ZoomIntensity> value={o.intensity} disabled={!o.smartZoom} onChange={(v) => patch({ intensity: v })} options={[{ v: "low", label: "Low" }, { v: "medium", label: "Medium" }, { v: "high", label: "High" }]} />,
        )}
        {row(
          "Quality",
          st.nativeHeight < 2160 ? `Your screen is ${st.nativeHeight}p` : "Up to your screen's resolution",
          <Seg<RecQuality>
            value={o.quality}
            onChange={(v) => patch({ quality: v })}
            options={[
              { v: "1080p", label: "1080p" },
              { v: "1440p", label: "1440p", disabled: tooSmall("1440p"), title: tooSmall("1440p") ? "Needs a 1440p or larger screen" : undefined },
              { v: "4k", label: "4K", disabled: tooSmall("4k"), title: tooSmall("4k") ? "Needs a 4K screen" : undefined },
            ]}
          />,
        )}
        <button className={`btn ${rec ? "" : "primary"}`} style={{ marginTop: "auto", justifyContent: "center", height: 40 }} disabled={busy} onClick={toggle}>
          {rec ? <Square size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
          {rec ? `Stop · ${mmss(ms)}` : st.state === "saving" ? "Saving…" : st.state === "starting" ? "Starting…" : "Start recording (Ctrl+Alt+R)"}
        </button>
      </div>

      <div style={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
        <div style={{ fontSize: 12, color: "var(--text-3)", marginBottom: 6 }}>Recent recordings</div>
        <div style={{ overflow: "auto", display: "flex", flexDirection: "column", gap: 6, minHeight: 0 }}>
          {!list.length && <p className="note">Your recordings appear here, saved in Videos → NotchAI. The untouched original is kept next to each edited one.</p>}
          {list.map((r) => (
            <div key={r.name} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", borderRadius: 12, background: "var(--fill)" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name.replace(/^NotchAI Recording /, "").replace(/\.(mp4|webm)$/, "")}</div>
                <div style={{ fontSize: 11, color: "var(--text-3)" }}>{sizeOf(r.size)}</div>
              </div>
              <button className="hbtn" title="Play" onClick={() => void window.notch.tool.invoke("recorder:open", r.name)}>
                <Play size={13} />
              </button>
              <button className="hbtn" title="Show in folder" onClick={() => void window.notch.tool.invoke("recorder:reveal", r.name)}>
                <FolderOpen size={13} />
              </button>
              {r.original && (
                <button className="hbtn" title="Original footage, without effects" onClick={() => void window.notch.tool.invoke("recorder:reveal", r.original)}>
                  Original
                </button>
              )}
              <button
                className="hbtn"
                title="Delete"
                onClick={async () => {
                  await window.notch.tool.invoke("recorder:delete", r.name);
                  refresh();
                }}
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export const tool: ToolDef = {
  key: "record",
  name: "Record",
  icon: Video,
  size: [760, 330],
  keywords: "screen recording record video capture zoom cinematic",
  Face,
  View,
};
