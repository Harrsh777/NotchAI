import { useEffect, useRef } from "react";
import { Pipette } from "lucide-react";
import { copyText, ToolActions, useLocal, type ToolDef } from "../kit";
import { useNotch } from "../context";
import { hex2rgb, hsl2hex, normColor, rgb2hsl } from "./colorutil";
import "../../styles/tiles-insight.css";

interface EyeDropperCtor {
  new (): { open(): Promise<{ sRGBHex: string }> };
}
const Dropper = (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;

function View() {
  const { flash } = useNotch();
  const [hist, setHist] = useLocal<string[]>("colors", []);
  const cur = hist[0] ?? "#e8e8ea";
  const picking = useRef(false);

  const setC = (c: string) => {
    const hex = normColor(c);
    setHist((h) => [hex, ...h.filter((x) => x !== hex)].slice(0, 12));
  };
  const copy = (v: string) => {
    void copyText(v);
    flash(`Copied ${v}`, "ok", 1200);
  };
  const pick = async () => {
    if (!Dropper || picking.current) return;
    picking.current = true;
    try {
      const r = await new Dropper().open();
      const hex = normColor(r.sRGBHex);
      setC(hex);
      copy(hex.toUpperCase());
    } catch {
      /* cancelled */
    } finally {
      picking.current = false;
    }
  };
  // like the prototype, opening the tile starts picking straight away (silently ignored if the browser wants a fresh click)
  useEffect(() => {
    void pick();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [r, g, b] = hex2rgb(cur);
  const [h, s, l] = rgb2hsl(r, g, b);
  const vals: [string, string][] = [
    ["HEX", cur.toUpperCase()],
    ["RGB", `rgb(${r}, ${g}, ${b})`],
    ["HSL", `hsl(${Math.round(h)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`],
  ];
  const shades = [0.12, 0.25, 0.38, 0.5, 0.62, 0.75, 0.88].map((L) => hsl2hex(h, s, L));

  return (
    <>
      <ToolActions>
        {Dropper ? (
          <button className="btn primary sm" onClick={pick}>
            <Pipette size={13} />
            Pick from screen
          </button>
        ) : (
          <label className="btn sm">
            Choose color
            <input type="color" hidden value={cur} onChange={(e) => setC(e.target.value)} />
          </label>
        )}
      </ToolActions>
      <div className="colorv">
        <div className="sw" style={{ background: cur }} />
        <div className="c-info">
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            {vals.map(([k, v]) => (
              <div key={k} className="c-val" role="button" tabIndex={0} title={`Copy ${k}`} onClick={() => copy(v)} onKeyDown={(e) => e.key === "Enter" && copy(v)}>
                {v}
                <span>{k} · copy</span>
              </div>
            ))}
          </div>
          <div className="shades">
            {shades.map((x, i) => (
              <i key={i} style={{ background: x }} title={x} role="button" tabIndex={0} onClick={() => setC(x)} onKeyDown={(e) => e.key === "Enter" && setC(x)} />
            ))}
          </div>
          <div className="c-hist">
            {hist.map((x) => (
              <i key={x} style={{ background: x }} title={x} role="button" tabIndex={0} onClick={() => setC(x)} onKeyDown={(e) => e.key === "Enter" && setC(x)} />
            ))}
          </div>
          {!Dropper && <div className="note">Picking a pixel from the screen isn't available here. Choose a colour instead.</div>}
        </div>
      </div>
    </>
  );
}

export const tool: ToolDef = {
  key: "color",
  name: "Color picker",
  icon: Pipette,
  size: [640, 290],
  keywords: "eyedropper hex rgb hsl",
  View,
};
