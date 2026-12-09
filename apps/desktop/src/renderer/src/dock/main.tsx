import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./dock.css";

interface DockApp {
  path: string;
  name: string;
  icon: string;
  running: boolean;
  pinned: boolean;
  hwnd?: string;
}

function Dock() {
  const [apps, setApps] = useState<DockApp[]>([]);
  const [hover, setHover] = useState<number | null>(null);
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const off = window.notch.tool.on("dock:apps", (a: DockApp[]) => setApps(a));
    void window.notch.tool.invoke("dock:ready");
    return off;
  }, []);

  // The window hugs the dock: tell main how wide the pill is.
  useLayoutEffect(() => {
    if (bar.current) void window.notch.tool.invoke("dock:size", Math.ceil(bar.current.getBoundingClientRect().width) + 24);
  }, [apps]);

  const split = apps.findIndex((a) => !a.pinned);
  return (
    <div className="dock-wrap">
      <div className="dock" ref={bar} onMouseLeave={() => setHover(null)}>
        {apps.map((a, i) => {
          const d = hover == null ? 99 : Math.abs(hover - i);
          const scale = d === 0 ? 1.55 : d === 1 ? 1.28 : d === 2 ? 1.1 : 1;
          return (
            <span key={a.path} style={{ display: "contents" }}>
              {i === split && split > 0 && <i className="dock-sep" />}
              <button
                className="dock-item"
                style={{ ["--s" as string]: scale }}
                onMouseEnter={() => setHover(i)}
                onClick={() => void window.notch.tool.invoke("dock:open", a.path, a.hwnd ?? "")}
                onContextMenu={(e) => {
                  e.preventDefault();
                  void window.notch.tool.invoke("dock:menu", a.path, a.hwnd ?? "", a.pinned);
                }}
                aria-label={a.name}
              >
                {hover === i && <span className="dock-tip">{a.name}</span>}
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
