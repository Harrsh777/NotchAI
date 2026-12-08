import { useEffect, useMemo, useState } from "react";
import { Copy, Download, QrCode } from "lucide-react";
import { Seg, useLocal, type ToolDef } from "../kit";
import { useNotch } from "../context";
import { normColor } from "./colorutil";
import { makeQR, type QrOptions } from "./qrsvg";
import "../../styles/tiles-insight.css";

interface Q {
  text: string;
  style: QrOptions["style"];
  corner: QrOptions["corner"];
  color: string;
  bg: QrOptions["bg"];
}
const DEF: Q = { text: "https://notchai.app", style: "rounded", corner: "rounded", color: "#14a3a8", bg: "white" };
const COLORS = ["accent", "#111214", "#14a3a8", "#7c5cff", "#e5484d"];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const opts = <T extends string>(...v: T[]) => v.map((x) => ({ v: x, label: cap(x) }));

/** SVG text to a PNG data URL (rendered through a canvas; data: images are allowed by the CSP). */
function svgToPng(svg: string, px = 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = px;
      c.getContext("2d")!.drawImage(img, 0, 0, px, px);
      resolve(c.toDataURL("image/png"));
    };
    img.onerror = () => reject(new Error("render failed"));
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.replace("<svg ", `<svg width="${px}" height="${px}" `));
  });
}

function View() {
  const { flash } = useNotch();
  const [q, setQ] = useLocal<Q>("qr", DEF);
  const [text, setText] = useState(q.text);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => text !== q.text && setQ((p) => ({ ...p, text })), 200);
    return () => clearTimeout(t);
  }, [text, q.text, setQ]);

  const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#e8e8ea";
  const fg = q.color === "accent" ? normColor(accent) : q.color;
  const svg = useMemo(() => {
    try {
      return makeQR(text, { style: q.style, corner: q.corner, bg: q.bg, fg });
    } catch {
      return "";
    }
  }, [text, q.style, q.corner, q.bg, fg]);

  const run = async (fn: () => Promise<string | void>) => {
    if (busy) return;
    setBusy(true);
    try {
      const msg = await fn();
      if (msg) flash(msg, "ok", 1400);
    } catch {
      flash("That didn't work. Try again.", "warn");
    } finally {
      setBusy(false);
    }
  };
  const copy = () =>
    run(async () => {
      await window.notch.tool.invoke("insight:copy-image", await svgToPng(svg));
      return "QR code copied";
    });
  const save = (kind: "png" | "svg") =>
    run(async () => {
      const data = kind === "png" ? await svgToPng(svg) : svg;
      const r = (await window.notch.tool.invoke("insight:save-file", { kind, name: "qr-code", data })) as { saved?: boolean } | undefined;
      return r?.saved ? "Saved" : undefined;
    });

  return (
    <div className="qr">
      <div className="qr-prev" dangerouslySetInnerHTML={{ __html: svg || '<div class="empty-s">Too much text for a QR code</div>' }} />
      <div className="qr-ctl">
        <label htmlFor="qrText">Text</label>
        <input id="qrText" className="input" value={text} maxLength={1200} onChange={(e) => setText(e.target.value)} />
        <label>Style</label>
        <div>
          <Seg value={q.style} options={opts<Q["style"]>("dots", "rounded", "square")} onChange={(style) => setQ({ ...q, style })} />
        </div>
        <label>Corners</label>
        <div>
          <Seg value={q.corner} options={opts<Q["corner"]>("square", "rounded", "circle")} onChange={(corner) => setQ({ ...q, corner })} />
        </div>
        <label>Color</label>
        <div className="swatches">
          {COLORS.map((c) => (
            <i key={c} role="button" tabIndex={0} className={q.color === c ? "on" : ""} style={{ background: c === "accent" ? "var(--accent)" : c }} title={c === "accent" ? "Wallpaper color" : c} onClick={() => setQ({ ...q, color: c })} onKeyDown={(e) => e.key === "Enter" && setQ({ ...q, color: c })} />
          ))}
        </div>
        <label>Background</label>
        <div>
          <Seg value={q.bg} options={opts<Q["bg"]>("white", "cream", "night", "clear")} onChange={(bg) => setQ({ ...q, bg })} />
        </div>
        <div className="qr-actions">
          <button className="btn primary" disabled={busy || !svg} onClick={copy}>
            <Copy size={13} />
            Copy
          </button>
          <button className="btn" disabled={busy || !svg} onClick={() => save("png")}>
            <Download size={13} />
            PNG
          </button>
          <button className="btn" disabled={busy || !svg} onClick={() => save("svg")}>
            <Download size={13} />
            SVG
          </button>
        </div>
      </div>
    </div>
  );
}

export const tool: ToolDef = {
  key: "qr",
  name: "QR code",
  icon: QrCode,
  size: [800, 350],
  keywords: "barcode generate link",
  View,
};
