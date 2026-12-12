import { useEffect, useMemo, useRef, useState } from "react";
import { Image as ImageIcon, Lock, MonitorUp } from "lucide-react";
import { Toggle, useLocal, type ToolDef } from "../kit";
import { useNotch } from "../context";
import { accentFromPixels, hex2rgb } from "./colorutil";
import "../../styles/tiles-insight.css";

interface Preset {
  id: string;
  name: string;
  c: [string, string];
  g: string;
  acc: string;
}
const PRESETS: Preset[] = [
  { id: "graphite", name: "Graphite", c: ["#24262c", "#0b0b0d"], g: "#5a5f6b", acc: "#e8e8ea" },
  { id: "dusk", name: "Dusk", c: ["#1d1430", "#0a0812"], g: "#7a4cff", acc: "#a48bff" },
  { id: "ocean", name: "Ocean", c: ["#0f2532", "#060d12"], g: "#1fb6c9", acc: "#5fd3e0" },
  { id: "ember", name: "Ember", c: ["#2a1510", "#0d0706"], g: "#ff6a2d", acc: "#ff9a62" },
  { id: "forest", name: "Forest", c: ["#10241a", "#050c08"], g: "#2fbf74", acc: "#5fe0a0" },
];
const hexA = (h: string, a: number) => {
  const [r, g, b] = hex2rgb(h);
  return `rgba(${r},${g},${b},${a})`;
};
const cache: Record<string, string> = {};
function genWall(p: Preset, w = 320, h = 200) {
  const k = p.id + w;
  if (cache[k]) return cache[k];
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = c.getContext("2d")!;
  const lg = x.createLinearGradient(0, 0, 0, h);
  lg.addColorStop(0, p.c[0]);
  lg.addColorStop(1, p.c[1]);
  x.fillStyle = lg;
  x.fillRect(0, 0, w, h);
  const blob = (cx: number, cy: number, r: number, a: number) => {
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, hexA(p.g, a));
    g.addColorStop(1, hexA(p.g, 0));
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
  };
  blob(w * 0.18, h * 1.05, w * 0.62, 0.5);
  blob(w * 0.88, h * 0.12, w * 0.42, 0.22);
  return (cache[k] = c.toDataURL("image/jpeg", 0.9));
}

/** Downscale an image source, return a JPEG data URL and the accent colour picked from it. */
function analyse(src: string): Promise<{ data: string; acc: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const k = Math.min(1, 1600 / img.width);
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.width * k));
        c.height = Math.max(1, Math.round(img.height * k));
        c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
        const s = document.createElement("canvas");
        s.width = s.height = 48;
        const sx = s.getContext("2d", { willReadFrequently: true })!;
        sx.drawImage(img, 0, 0, 48, 48);
        resolve({ data: c.toDataURL("image/jpeg", 0.8), acc: accentFromPixels(sx.getImageData(0, 0, 48, 48).data) });
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = () => reject(new Error("not an image"));
    img.src = src;
  });
}

type Wall = { id: string };
const useWall = () => {
  const [wall, setWall] = useLocal<Wall>("wall", { id: "graphite" });
  const [img, setImg] = useLocal<string>("wallImg", "");
  const [acc, setAcc] = useLocal<string>("wallAcc", "#e8e8ea");
  const [follow, setFollow] = useLocal<boolean>("wallFollow", false);
  const preset = PRESETS.find((p) => p.id === wall.id);
  const accent = wall.id === "custom" && img ? acc : (preset ?? PRESETS[0]).acc;
  return { wall, setWall, img, setImg, acc, setAcc, follow, setFollow, accent };
};

/** Makes the notch's accent follow the wallpaper (inline vars beat the Studio accent's data-accent rule) while "follow" is on. */
function Engine() {
  const { follow, accent } = useWall();
  useEffect(() => {
    if (!follow) return;
    const s = document.documentElement.style;
    const [r, g, b] = hex2rgb(accent);
    const ink = r * 0.299 + g * 0.587 + b * 0.114 > 150 ? "#000" : "#fff";
    s.setProperty("--accent", accent);
    s.setProperty("--accent-ink", ink);
    s.setProperty("--ink", ink);
    return () => {
      s.removeProperty("--accent");
      s.removeProperty("--accent-ink");
      s.removeProperty("--ink");
    };
  }, [follow, accent]);
  return null;
}

/** What the tile shows before you pick anything: your real desktop picture, else the first bundled wallpaper (never a flat gradient). */
let fallbackFace: Promise<string | null> | null = null;
function loadFallbackFace(): Promise<string | null> {
  return (fallbackFace ??= (async () => {
    try {
      const desk = (await window.notch.tool.invoke("insight:desktop-wallpaper")) as string | null | undefined;
      if (desk) return desk;
      const list = (await window.notch.tool.invoke("insight:wallpapers")) as { thumb: string }[] | undefined;
      return list?.[0]?.thumb ?? null;
    } catch {
      return null;
    }
  })());
}

function Face() {
  const { wall, img } = useWall();
  const custom = wall.id === "custom" && !!img;
  const [fb, setFb] = useState<string | null>(null);
  useEffect(() => {
    if (custom) return;
    let live = true;
    void loadFallbackFace().then((u) => live && setFb(u));
    return () => {
      live = false;
    };
  }, [custom]);
  const url = useMemo(() => (custom ? img : fb ?? genWall(PRESETS.find((p) => p.id === wall.id) ?? PRESETS[0])), [custom, img, fb, wall.id]);
  return (
    <>
      <div className="wallf" style={{ backgroundImage: `url(${url})` }} />
      <div className="fh wallf-l" style={{ marginTop: "auto" }}>
        <ImageIcon size={13} />
        <span>Wallpaper</span>
      </div>
    </>
  );
}

function View() {
  const { flash } = useNotch();
  const w = useWall();
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [list, setList] = useState<{ id: string; name: string; thumb: string; locked?: boolean }[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [picked, setPicked] = useLocal<string>("wallPick", "");
  useEffect(() => {
    let live = true;
    void window.notch.tool.invoke("insight:wallpapers").then(
        (l) => live && (setList(Array.isArray(l) ? l : []), setLoaded(true)),
        () => live && setLoaded(true),
      );
    return () => {
      live = false;
    };
  }, []);

  /** Click a bundled wallpaper: it becomes the desktop picture and the notch matches its colours. */
  const pickBundled = async (id: string, name: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = (await window.notch.tool.invoke("insight:wallpaper-apply", id)) as { desktop: boolean; data: string };
      const { data, acc } = await analyse(r.data);
      w.setImg(data);
      w.setAcc(acc);
      w.setWall({ id: "custom" });
      w.setFollow(true);
      setPicked(id);
      flash(r.desktop ? `${name} set as your wallpaper` : `${name}: notch colors matched`, "ok");
    } catch (e) {
      if (/PRO_ONLY/.test(String((e as Error)?.message))) {
        flash("That wallpaper is part of Pro", "warn", 3200);
        void window.notch.studio.open("billing");
      } else flash("Couldn't set that wallpaper", "warn");
    } finally {
      setBusy(false);
    }
  };
  const pickPreset = (id: string) => {
    w.setWall({ id });
    w.setFollow(true);
    setPicked("");
  };
  const adopt = async (src: string, msg: string) => {
    setBusy(true);
    try {
      const { data, acc } = await analyse(src);
      setPicked("");
      w.setImg(data);
      w.setAcc(acc);
      w.setWall({ id: "custom" });
      w.setFollow(true);
      flash(msg, "ok");
    } catch {
      flash("That image couldn't be read", "warn");
    } finally {
      setBusy(false);
    }
  };
  const onFile = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) return flash("Pick an image file", "warn");
    const url = URL.createObjectURL(f);
    void adopt(url, "Wallpaper set. Colors matched.").finally(() => URL.revokeObjectURL(url));
  };
  const matchDesktop = async () => {
    setBusy(true);
    try {
      const url = (await window.notch.tool.invoke("insight:desktop-wallpaper")) as string | null | undefined;
      if (!url) {
        flash("Couldn't read your desktop wallpaper", "warn");
        setBusy(false);
        return;
      }
      setBusy(false);
      await adopt(url, "Matched your Windows wallpaper");
    } catch {
      setBusy(false);
      flash("Couldn't read your desktop wallpaper", "warn");
    }
  };

  return (
    <div className="wall">
      <div className="wall-grid">
        {list.map((p) => (
          <div
            key={p.id}
            role="button"
            tabIndex={0}
            className={`wthumb${w.wall.id === "custom" && picked === p.id ? " on" : ""}${p.locked ? " locked" : ""}`}
            style={{ backgroundImage: `url(${p.thumb})` }}
            title={p.locked ? "Pro wallpaper. Upgrade to use it." : undefined}
            onClick={() => void pickBundled(p.id, p.name)}
            onKeyDown={(e) => e.key === "Enter" && void pickBundled(p.id, p.name)}
          >
            {p.locked && (
              <em className="wlock">
                <Lock size={11} /> Pro
              </em>
            )}
            <span>{p.name}</span>
          </div>
        ))}
        {loaded && !list.length && <p className="note" style={{ gridColumn: "1 / -1" }}>The bundled wallpapers couldn't be loaded. Reinstall NotchAI, or use “Choose image”.</p>}
        {w.img && (
          <div role="button" tabIndex={0} className={`wthumb${w.wall.id === "custom" && !picked ? " on" : ""}`} style={{ backgroundImage: `url(${w.img})` }} onClick={() => pickPreset("custom")} onKeyDown={(e) => e.key === "Enter" && pickPreset("custom")}>
            <span>Yours</span>
          </div>
        )}
      </div>
      <div className="wall-side">
        <div className="acc">
          <div className="acc-sw" style={{ background: w.accent }} />
          <div>
            <b>Matched color</b>
            <span>{w.accent.toUpperCase()}</span>
          </div>
        </div>
        <div className="wall-follow">
          <span>Follow wallpaper</span>
          <Toggle on={w.follow} onClick={() => w.setFollow(!w.follow)} title={w.follow ? "The notch uses the wallpaper color" : "The notch uses your Studio accent"} />
        </div>
        <p className="note">{w.follow ? "Buttons, rings and highlights take the wallpaper's color." : "Off: the notch keeps the accent you chose in Studio."}</p>
        <button className="btn primary" disabled={busy} onClick={() => file.current?.click()}>
          <ImageIcon size={13} />
          Choose image
        </button>
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ""))} />
        <button className="btn" disabled={busy} onClick={matchDesktop} title="Reads the picture currently on your desktop">
          <MonitorUp size={13} />
          Match my Windows wallpaper
        </button>
      </div>
    </div>
  );
}

export const tool: ToolDef = {
  key: "wallpaper",
  name: "Wallpaper",
  icon: ImageIcon,
  keywords: "accent color theme background",
  Face,
  View,
  Engine,
};
