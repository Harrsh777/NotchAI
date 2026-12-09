import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./dock.css";
import { DockFx, type DockFxStyle } from "./fx";

interface DockApp {
  key: string;
  path: string;
  name: string;
  icon: string;
  running: boolean;
  pinned: boolean;
  hwnd?: string;
}

const MAX = 1.7; // peak magnification, like macOS
const REACH = 2.6; // how many icons away the magnification fades out

function Dock() {
  const [apps, setApps] = useState<DockApp[]>([]);
  const [size, setSize] = useState(44);
  const [mouseX, setMouseX] = useState<number | null>(null);
  const [style, setStyle] = useState<DockFxStyle>("snow");
  const [bouncing, setBouncing] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const fx = useRef<DockFx | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const centers = useRef<number[]>([]);

  useEffect(() => {
    const off = window.notch.tool.on("dock:state", (s: { apps: DockApp[]; size: number; style: DockFxStyle }) => {
      setApps(s.apps);
      setSize(s.size);
      if (s.style) setStyle(s.style);
    });
    void window.notch.tool.invoke("dock:ready");
    return off;
  }, []);

  // The window hugs the dock: report the resting width (measured while nothing is magnified).
  useLayoutEffect(() => {
    if (mouseX === null && bar.current) void window.notch.tool.invoke("dock:size", Math.ceil(bar.current.getBoundingClientRect().width));
  }, [apps, size, mouseX]);

  /** Resting centre of every icon, captured when the pointer enters (before anything grows). */
  const measure = useCallback(() => {
    const el = bar.current;
    if (!el) return;
    centers.current = [...el.querySelectorAll<HTMLElement>("[data-i]")].map((n) => {
      const r = n.getBoundingClientRect();
      return r.left + r.width / 2;
    });
  }, []);

  const scaleAt = (i: number) => {
    if (mouseX === null || !centers.current[i]) return 1;
    const d = Math.abs(mouseX - centers.current[i]) / (size * 1.25);
    // Smooth bell curve: full size under the pointer, fading to 1 at REACH icons away.
    return 1 + (MAX - 1) * Math.max(0, Math.cos((Math.min(d, REACH) / REACH) * (Math.PI / 2))) ** 2;
  };

  // Animated backdrop (snow, aurora, embers, stars) painted inside the dock pill.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const f = new DockFx(c, style);
    fx.current = f;
    f.resize();
    f.start();
    const ro = new ResizeObserver(() => f.resize());
    ro.observe(c);
    return () => {
      ro.disconnect();
      f.stop();
      fx.current = null;
    };
  }, [style]);

  // The icon closest to the pointer is the "hot" one: it gets its name label and the style's hover effect.
  const scales = apps.map((_, i) => scaleAt(i));
  const hotIdx = mouseX === null || !apps.length ? -1 : scales.indexOf(Math.max(...scales));
  useEffect(() => {
    if (mouseX === null || hotIdx < 0 || !bar.current) return;
    fx.current?.burst(mouseX - bar.current.getBoundingClientRect().left);
  }, [mouseX, hotIdx]);

  const split = apps.findIndex((a) => !a.pinned);
  const click = (a: DockApp) => {
    if (!a.running) {
      setBouncing(a.key);
      setTimeout(() => setBouncing((b) => (b === a.key ? null : b)), 2400);
    }
    void window.notch.tool.invoke("dock:open", a.key);
  };

  return (
    <div className="dock-wrap" style={{ ["--icon" as string]: `${size}px` }}>
      <div
        className="dock"
        data-style={style}
        ref={bar}
        onMouseEnter={(e) => (measure(), setMouseX(e.clientX))}
        onMouseMove={(e) => setMouseX(e.clientX)}
        onMouseLeave={() => setMouseX(null)}
      >
        <div className="dock-fx">
          <canvas ref={canvas} />
        </div>
        {apps.map((a, i) => {
          const sc = scales[i] ?? 1;
          const hot = i === hotIdx;
          return (
            <span key={a.key} className="dock-slot">
              {i === split && split > 0 && <i className="dock-sep" />}
              <button
                data-i={i}
                className={`dock-item${bouncing === a.key ? " bounce" : ""}${hot ? " hot" : ""}`}
                style={{ width: size * sc, height: size * sc }}
                onClick={() => click(a)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  void window.notch.tool.invoke("dock:menu", a.key);
                }}
                aria-label={a.name}
              >
                {hot && <span className="dock-tip">{a.name}</span>}
                {a.icon ? <img src={a.icon} alt="" draggable={false} /> : <span className="dock-fallback">{a.name[0]}</span>}
                {a.running && <b className="dock-dot" />}
              </button>
            </span>
          );
        })}
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Dock />);
