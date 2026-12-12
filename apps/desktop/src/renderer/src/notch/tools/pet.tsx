import { useEffect, useMemo, useRef, useState } from "react";
import { Heart as HeartIcon, PawPrint, Sparkles } from "lucide-react";
import { readLocal, Seg, ToolActions, useLocal, writeLocal, type ToolDef } from "../kit";
import { useNotch } from "../context";
import { ACCS, need, PETS, petSVG } from "./petart";
import "../../styles/tiles-insight.css";

interface Pet {
  kind: string;
  acc: string;
  name: string;
  xp: number;
  level: number;
  clicks: number;
  focus: number;
  lives: number;
  greeted?: boolean;
}
const DEF_PET: Pet = { kind: "bot", acc: "none", name: "Bolt", xp: 0, level: 1, clicks: 0, focus: 0, lives: 0 };
const KEY = "pet";
const PREVIEW_KEY = "petPreview";

/** Adds XP (persisted). Returns the pet when it just levelled up. kit's awardXP() sends 25 for a focus timer and 15 for a live read, which feed the stats line. */
function addXP(n: number): Pet | null {
  if (!Number.isFinite(n) || n <= 0 || n > 500) return null;
  const p = { ...readLocal<Pet>(KEY, DEF_PET) };
  p.xp += n;
  if (n === 25) p.focus++;
  if (n === 15) p.lives++;
  let up = false;
  while (p.xp >= need(p.level)) {
    p.xp -= need(p.level);
    p.level++;
    up = true;
  }
  writeLocal(KEY, p);
  return up ? p : null;
}

/** The pet drawing. Gradient ids are unique per instance; the markup is built from constants only. */
function PetArt({ kind, acc }: { kind: string; acc: string }) {
  const html = useMemo(() => petSVG(kind, acc), [kind, acc]);
  return <span className="pet-art" dangerouslySetInnerHTML={{ __html: html }} />;
}

function happy(el: Element | null) {
  if (!el) return;
  el.classList.remove("happy");
  void (el as HTMLElement).getBoundingClientRect();
  el.classList.add("happy");
  setTimeout(() => el.classList.remove("happy"), 1200);
}

/* ---------- tile ---------- */

function Face() {
  const [pet] = useLocal<Pet>(KEY, DEF_PET);
  return (
    <div className="petf">
      <div className="petf-s">
        <PetArt kind={pet.kind} acc={pet.acc} />
      </div>
      <div className="petf-n">
        <b>{pet.name}</b>
        <span>Level {pet.level}</span>
      </div>
      <div className="xpbar">
        <i style={{ width: `${(pet.xp / need(pet.level)) * 100}%` }} />
      </div>
    </div>
  );
}

function View() {
  const { flash } = useNotch();
  const [pet, setPet] = useLocal<Pet>(KEY, DEF_PET);
  const [preview, setPreview] = useLocal<boolean>(PREVIEW_KEY, false);
  const [side, setSide] = usePetSide();
  const [name, setName] = useState(pet.name);
  const [hearts, setHearts] = useState<{ id: number; x: number; y: number }[]>([]);
  const lastPat = useRef(0);
  const stage = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const hid = useRef(0);
  useEffect(() => setName(pet.name), [pet.name]);

  const pat = (e: React.MouseEvent) => {
    const r = stage.current!.getBoundingClientRect();
    const id = ++hid.current;
    setHearts((h) => [...h.slice(-6), { id, x: e.clientX - r.left, y: e.clientY - r.top }]);
    setTimeout(() => setHearts((h) => h.filter((x) => x.id !== id)), 950);
    happy(stage.current!.querySelector("svg"));
    if (Date.now() - lastPat.current > 1500) {
      lastPat.current = Date.now();
      const up = addXP(1);
      if (up) flash(`${up.name} reached level ${up.level}!`, "ok");
    }
    setPet((p) => ({ ...p, clicks: p.clicks + 1 }));
  };
  const commitName = () => {
    const n = name.trim().slice(0, 14) || PETS[pet.kind].name;
    setName(n);
    setPet({ ...pet, name: n });
  };
  const choose = (k: string) => {
    if (PETS[k].pro && !preview) {
      flash(`${PETS[k].name} is a Pro pet. Turn on the preview to try it.`, "warn");
      card.current?.animate([{ transform: "scale(1)" }, { transform: "scale(1.03)" }, { transform: "scale(1)" }], { duration: 420 });
      return;
    }
    setPet({ ...pet, kind: k, name: pet.name === PETS[pet.kind].name ? PETS[k].name : pet.name });
    requestAnimationFrame(() => happy(stage.current?.querySelector("svg") ?? null));
  };
  const togglePreview = () => {
    const next = !preview;
    setPreview(next);
    if (!next && PETS[pet.kind].pro) setPet({ ...pet, kind: "bot", name: pet.name === PETS[pet.kind].name ? "Bolt" : pet.name });
    flash(next ? "Pro pets preview on" : "Pro pets preview off", "ok", 1400);
  };

  return (
    <>
      <ToolActions>
        <span className="v-meta">Earn XP: focus timer +25 · live read +15 · reminder done +5 · pat +1</span>
      </ToolActions>
      <div className="petv">
        <div className="pet-stage" ref={stage} title="Pat me" onClick={pat} role="button" aria-label={`Pat ${pet.name}`}>
          <PetArt kind={pet.kind} acc={pet.acc} />
          {hearts.map((h) => (
            <div key={h.id} className="heart" style={{ left: h.x, top: h.y }}>
              <HeartIcon size={18} fill="currentColor" />
            </div>
          ))}
        </div>
        <div className="pet-info">
          <div className="pi-top">
            <input className="pi-name" value={name} maxLength={14} spellCheck={false} title="Rename" aria-label="Pet name" onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
            <span className="lv">Level {pet.level}</span>
          </div>
          <div className="xp">
            <div className="xpbar">
              <i style={{ width: `${(pet.xp / need(pet.level)) * 100}%` }} />
            </div>
            <span>
              {pet.xp} / {need(pet.level)} XP
            </span>
          </div>
          <div className="pi-stats">
            Focus done {pet.focus}× · Live reads {pet.lives}× · Pats {pet.clicks}×
          </div>
          <div className="pi-lbl">Sits in the notch</div>
          <Seg value={side} onChange={(v) => setSide(v as PetSide)} options={[{ v: "left", label: "Left" }, { v: "right", label: "Right" }, { v: "off", label: "Hidden" }]} />
          <div className="pi-lbl">Pets</div>
          <div className="pet-grid">
            {Object.entries(PETS).map(([k, p]) => (
              <div key={k} role="button" tabIndex={0} className={`pcard${pet.kind === k ? " on" : ""}${p.pro && !preview ? " lock" : ""}`} onClick={() => choose(k)} onKeyDown={(e) => e.key === "Enter" && choose(k)}>
                {p.pro && <span className="pro-b">PRO</span>}
                <PetArt kind={k} acc="none" />
                {p.name}
              </div>
            ))}
          </div>
          <div className="pi-lbl">Accessories</div>
          <Seg value={pet.acc} onChange={(a) => setPet({ ...pet, acc: a })} options={ACCS.map(([k, n, l]) => ({ v: k, label: pet.level < l ? `${n} · Lv ${l}` : n, disabled: pet.level < l, title: pet.level < l ? `Unlocks at level ${l}` : undefined }))} />
          <div className="pro-card" ref={card}>
            <Sparkles size={18} />
            <div>
              <b>Pro pets are a preview</b>
              <span>{preview ? "Nova glows, Byte scans, Ember flickers." : "Legendary animated pets: Nova, Byte and Ember."}</span>
            </div>
            <button className={`btn sm${preview ? "" : " primary"}`} onClick={togglePreview}>
              {preview ? "End preview" : "Preview Pro"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

/* ---------- on the home screen ---------- */

const LINES = ["Hover the notch for tools", "Alt F finds any file", "Ready to go live?", "Time for some water?", "You are doing great", "Drop files on me, I keep them safe"];
export type PetSide = "left" | "right" | "off";
const SIDE_KEY = "petSide";

function petLine() {
  const p = readLocal<Pet>(KEY, DEF_PET);
  const L = [...LINES, `${need(p.level) - p.xp} XP to level ${p.level + 1}`];
  const wx = readLocal<{ loc?: { name: string } | null; data?: { current?: { temperature_2m?: number } }; unit?: string }>("wx", {});
  const t = wx.data?.current?.temperature_2m;
  if (wx.loc && typeof t === "number") L.push(`It's ${Math.round(wx.unit === "F" ? (t * 9) / 5 + 32 : t)}° in ${wx.loc.name}`);
  return L[Math.floor(Math.random() * L.length)];
}

/** Which side of the home screen the pet sits on (or off). Stored on this PC. */
export function usePetSide(): [PetSide, (s: PetSide) => void] {
  const [side, set] = useLocal<PetSide>(SIDE_KEY, "right");
  return [side === "left" || side === "off" ? side : "right", set];
}

/**
 * The pet, sitting inside the expanded notch beside the ask bar. It stays within its own box (nothing hangs outside
 * the island), says something now and then, and clicking it opens the pet panel.
 */
export function HomePet({ side, onOpen }: { side: "left" | "right"; onOpen: () => void }) {
  const [pet] = useLocal<Pet>(KEY, DEF_PET);
  const [msg, setMsg] = useState("");
  const wrap = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let hide = 0;
    const say = (t: string) => {
      setMsg(t);
      window.clearTimeout(hide);
      hide = window.setTimeout(() => setMsg(""), 4200);
    };
    const p = readLocal<Pet>(KEY, DEF_PET);
    const first = window.setTimeout(() => {
      if (!p.greeted) {
        writeLocal(KEY, { ...readLocal<Pet>(KEY, DEF_PET), greeted: true });
        say(`Hi, I'm ${p.name}! Tap me.`);
      } else if (Math.random() < 0.5) say(petLine());
    }, 900);
    const iv = window.setInterval(() => Math.random() < 0.25 && say(petLine()), 12_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(iv);
      window.clearTimeout(hide);
    };
  }, []);

  // eyes follow the pointer
  useEffect(() => {
    let raf = 0;
    const onMove = (e: MouseEvent) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const s = wrap.current?.querySelector<SVGElement>("svg.pet");
        if (!s) return;
        const r = s.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2);
        const dy = e.clientY - (r.top + r.height * 0.55);
        const d = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, d / 220) * 2.6;
        s.style.setProperty("--px", ((dx / d) * k).toFixed(2) + "px");
        s.style.setProperty("--py", ((dy / d) * k).toFixed(2) + "px");
      });
    };
    window.addEventListener("mousemove", onMove);
    return () => {
      window.removeEventListener("mousemove", onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <button ref={wrap} type="button" className={`home-pet ${side}`} title={`${pet.name} · level ${pet.level}`} aria-label={`Open ${pet.name}`} onClick={onOpen}>
      <PetArt kind={pet.kind} acc={pet.acc} />
      <span className={`hp-bubble${msg ? " on" : ""}`}>{msg}</span>
    </button>
  );
}

/** The pet in the collapsed notch: a tiny one beside the camera. Clicking it opens the notch like the rest of the pill. */
export function IdlePet() {
  const [pet] = useLocal<Pet>(KEY, DEF_PET);
  const wrap = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const onMove = (e: MouseEvent) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const s = wrap.current?.querySelector<SVGElement>("svg.pet");
        if (!s) return;
        const r = s.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2);
        const dy = e.clientY - (r.top + r.height * 0.55);
        const d = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, d / 220) * 2.6;
        s.style.setProperty("--px", ((dx / d) * k).toFixed(2) + "px");
        s.style.setProperty("--py", ((dy / d) * k).toFixed(2) + "px");
      });
    };
    window.addEventListener("mousemove", onMove);
    return () => {
      window.removeEventListener("mousemove", onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  // Looping animations make Chromium redraw the whole (transparent, always-on-top) window every frame, which on a
  // 144 Hz display cost more than half a CPU core for a pet the size of a coin. So the pet moves in short bursts
  // and is perfectly still in between (no animation running = no frames drawn).
  const [awake, setAwake] = useState(false);
  useEffect(() => {
    let t = 0;
    const rest = () => {
      setAwake(false);
      t = window.setTimeout(wake, 10_000 + Math.random() * 8000);
    };
    const wake = () => {
      setAwake(true);
      t = window.setTimeout(rest, 3300); // one full bob (3.2 s), then it settles
    };
    t = window.setTimeout(wake, 2500);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <span ref={wrap} className={`nx idle-pet${awake ? " awake" : ""}`} title={`${pet.name} · level ${pet.level}`}>
      <PetArt kind={pet.kind} acc={pet.acc} />
    </span>
  );
}

/** XP from the other tiles. */
function Engine() {
  const { flash } = useNotch();
  const flashRef = useRef(flash);
  flashRef.current = flash;
  useEffect(() => {
    const onXp = (e: Event) => {
      const up = addXP(Number((e as CustomEvent).detail));
      if (up) flashRef.current(`${up.name} reached level ${up.level}!`, "ok");
    };
    window.addEventListener("nx:xp", onXp);
    return () => window.removeEventListener("nx:xp", onXp);
  }, []);
  return null;
}

export const tool: ToolDef = {
  key: "pet",
  name: "Your pet",
  span: "b",
  icon: PawPrint,
  keywords: "buddy companion level xp",
  Face,
  View,
  Engine,
  size: [820, 350],
};
