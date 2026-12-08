import { useEffect, useMemo, useRef, useState } from "react";
import { Heart as HeartIcon, PawPrint, Sparkles } from "lucide-react";
import { readLocal, Seg, ToolActions, useLiveBadges, useLocal, writeLocal, type ToolDef } from "../kit";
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
const DEF_PET: Pet = { kind: "luma", acc: "none", name: "Luma", xp: 0, level: 1, clicks: 0, focus: 0, lives: 0 };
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
    if (!next && PETS[pet.kind].pro) setPet({ ...pet, kind: "luma", name: pet.name === PETS[pet.kind].name ? "Luma" : pet.name });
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

/* ---------- peeking out from under the notch ---------- */

const LINES = ["Hover the notch for tools", "Alt F finds any file", "Ready to go live?", "Time for some water?", "You are doing great", "Drop files on me, I keep them safe"];

function petLine() {
  const p = readLocal<Pet>(KEY, DEF_PET);
  const L = [...LINES, `${need(p.level) - p.xp} XP to level ${p.level + 1}`];
  const wx = readLocal<{ loc?: { name: string } | null; data?: { current?: { temperature_2m?: number } }; unit?: string }>("wx", {});
  const t = wx.data?.current?.temperature_2m;
  if (wx.loc && typeof t === "number") L.push(`It's ${Math.round(wx.unit === "F" ? (t * 9) / 5 + 32 : t)}° in ${wx.loc.name}`);
  return L[Math.floor(Math.random() * L.length)];
}

function Engine() {
  const { view, timers, flash } = useNotch();
  const badges = useLiveBadges();
  const [pet] = useLocal<Pet>(KEY, DEF_PET);
  const calm = view === "idle" && badges.length === 0 && timers.length === 0;
  const calmRef = useRef(calm);
  calmRef.current = calm;
  const flashRef = useRef(flash);
  flashRef.current = flash;
  const [shown, setShown] = useState(false);
  const [drawn, setDrawn] = useState(false); // keeps the svg (and its animations) mounted only while visible
  const [msg, setMsg] = useState("");
  const [bubbleOn, setBubbleOn] = useState(false);
  const timers_ = useRef<{ hide?: number; bubble?: number; unmount?: number }>({});
  const shownRef = useRef(false);

  const hide = () => {
    if (!shownRef.current) return;
    shownRef.current = false;
    setShown(false);
    setBubbleOn(false);
    window.clearTimeout(timers_.current.unmount);
    timers_.current.unmount = window.setTimeout(() => setDrawn(false), 900);
  };
  const show = (ms: number, text?: string) => {
    if (!calmRef.current) return;
    window.clearTimeout(timers_.current.unmount);
    setDrawn(true);
    shownRef.current = true;
    requestAnimationFrame(() => shownRef.current && setShown(true));
    window.clearTimeout(timers_.current.hide);
    timers_.current.hide = window.setTimeout(hide, ms);
    if (text) {
      setMsg(text);
      setBubbleOn(true);
      window.clearTimeout(timers_.current.bubble);
      timers_.current.bubble = window.setTimeout(() => setBubbleOn(false), 3400);
    }
  };
  const showRef = useRef(show);
  showRef.current = show;
  const hideRef = useRef(hide);
  hideRef.current = hide;

  useEffect(() => {
    if (!calm) hideRef.current();
  }, [calm]);

  useEffect(() => {
    const t = timers_.current;
    // XP from the other tiles
    const onXp = (e: Event) => {
      const up = addXP(Number((e as CustomEvent).detail));
      if (!up) return;
      flashRef.current(`${up.name} reached level ${up.level}!`, "ok");
      window.setTimeout(() => showRef.current(7000, `Level ${up.level}! Something new unlocked`), 400);
    };
    window.addEventListener("nx:xp", onXp);

    // eyes follow the mouse (Electron forwards mouse-move to the click-through window); a visit just under the notch makes the pet peek
    let raf = 0;
    let mx = 0;
    let my = 0;
    const eyes = () => {
      raf = 0;
      document.querySelectorAll<SVGElement>("svg.pet").forEach((s) => {
        const r = s.getBoundingClientRect();
        if (!r.width) return;
        const dx = mx - (r.left + r.width / 2);
        const dy = my - (r.top + r.height * 0.55);
        const d = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, d / 220) * 2.6;
        s.style.setProperty("--px", ((dx / d) * k).toFixed(2) + "px");
        s.style.setProperty("--py", ((dy / d) * k).toFixed(2) + "px");
      });
    };
    const onMove = (e: MouseEvent) => {
      mx = e.clientX;
      my = e.clientY;
      if (!raf) raf = requestAnimationFrame(eyes);
      if (calmRef.current && !shownRef.current && my > 32 && my < 90 && Math.abs(mx - innerWidth / 2) < 170) showRef.current(4500);
    };
    window.addEventListener("mousemove", onMove);

    // now and then it peeks out by itself
    const iv = window.setInterval(() => {
      if (calmRef.current && !shownRef.current && Math.random() < 0.14) showRef.current(7000, Math.random() < 0.55 ? petLine() : undefined);
    }, 5000);

    // first hello
    const hello = window.setTimeout(() => {
      const p = readLocal<Pet>(KEY, DEF_PET);
      if (p.greeted || !calmRef.current) return;
      writeLocal(KEY, { ...p, greeted: true });
      showRef.current(7000, `Hi, I'm ${p.name}! Hover the notch.`);
    }, 6000);

    return () => {
      window.removeEventListener("nx:xp", onXp);
      window.removeEventListener("mousemove", onMove);
      if (raf) cancelAnimationFrame(raf);
      window.clearInterval(iv);
      window.clearTimeout(hello);
      window.clearTimeout(t.hide);
      window.clearTimeout(t.bubble);
      window.clearTimeout(t.unmount);
    };
  }, []);

  return (
    <div className="nx pet-peek">
      <div className={`peek${shown ? " show" : ""}`} aria-hidden="true">
        <div className="peek-clip">
          <div className="peek-in">{drawn && <PetArt kind={pet.kind} acc={pet.acc} />}</div>
        </div>
        <div className={`bubble${bubbleOn ? " on" : ""}`}>{msg}</div>
      </div>
    </div>
  );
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
