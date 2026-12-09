/** Animated backdrops for the dock. Each effect paints into a canvas the size of the dock pill. */

export type DockFxStyle = "glass" | "midnight" | "snow" | "aurora" | "ember" | "neon" | "stars";

interface P {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  a: number;
  life: number; // 0 = permanent
  age: number;
  hue: string;
  tw: number; // twinkle phase
}

export const ANIMATED: DockFxStyle[] = ["snow", "aurora", "ember", "stars"];

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const SNOW_HUES = ["255,255,255", "255,255,255", "255,255,255", "255,255,255", "190,225,255", "255,120,200", "90,220,255"];

export class DockFx {
  private ctx: CanvasRenderingContext2D;
  private ps: P[] = [];
  private bursts: P[] = [];
  private w = 0;
  private h = 0;
  private raf = 0;
  private t = 0;
  private shoot: { x: number; y: number; vx: number; vy: number; life: number } | null = null;
  hover: { x: number; active: boolean } = { x: 0, active: false };

  constructor(private canvas: HTMLCanvasElement, private style: DockFxStyle) {
    this.ctx = canvas.getContext("2d")!;
  }

  setStyle(s: DockFxStyle) {
    this.style = s;
    this.seed();
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const r = this.canvas.getBoundingClientRect();
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.seed();
  }

  private seed() {
    this.ps = [];
    const n = Math.round((this.w * this.h) / (this.style === "snow" ? 520 : this.style === "stars" ? 700 : 1400));
    for (let i = 0; i < n; i++) this.ps.push(this.make(true));
  }

  private make(initial: boolean): P {
    const { w, h } = this;
    switch (this.style) {
      case "ember":
        return { x: rnd(0, w), y: initial ? rnd(0, h) : h + 4, vx: rnd(-0.12, 0.12), vy: -rnd(0.25, 0.8), r: rnd(0.7, 1.9), a: rnd(0.4, 1), life: rnd(90, 200), age: initial ? rnd(0, 90) : 0, hue: Math.random() < 0.5 ? "255,150,60" : "255,90,40", tw: rnd(0, 6) };
      case "stars":
        return { x: rnd(0, w), y: rnd(0, h), vx: -0.02, vy: 0, r: rnd(0.5, 1.5), a: rnd(0.3, 1), life: 0, age: 0, hue: Math.random() < 0.2 ? "170,200,255" : "255,255,255", tw: rnd(0, 6) };
      default: // snow
        return { x: rnd(0, w), y: initial ? rnd(0, h) : -3, vx: rnd(-0.18, 0.18), vy: rnd(0.15, 0.55), r: rnd(0.6, 1.9), a: rnd(0.35, 1), life: 0, age: 0, hue: SNOW_HUES[(Math.random() * SNOW_HUES.length) | 0], tw: rnd(0, 6) };
    }
  }

  /** A small shower of sparkles where the pointer is (called while hovering an icon). */
  burst(x: number) {
    if (!ANIMATED.includes(this.style)) return;
    const up = this.style === "ember";
    const hue = this.style === "ember" ? "255,170,70" : this.style === "aurora" ? (Math.random() < 0.5 ? "120,255,200" : "170,140,255") : this.style === "stars" ? "200,220,255" : Math.random() < 0.3 ? "120,225,255" : "255,255,255";
    for (let i = 0; i < 2; i++) this.bursts.push({ x: x + rnd(-10, 10), y: this.h * rnd(0.35, 0.75), vx: rnd(-0.5, 0.5), vy: up ? -rnd(0.4, 1.1) : rnd(-0.9, 0.2), r: rnd(0.8, 2.1), a: 1, life: rnd(26, 52), age: 0, hue, tw: 0 });
    if (this.bursts.length > 140) this.bursts.splice(0, this.bursts.length - 140);
  }

  start() {
    if (this.raf) return;
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      if (document.hidden) return;
      this.frame();
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private frame() {
    const { ctx, w, h } = this;
    this.t += 1;
    ctx.clearRect(0, 0, w, h);

    if (this.style === "aurora") this.aurora();

    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < this.ps.length; i++) {
      const p = this.ps[i];
      p.x += p.vx;
      p.y += p.vy;
      p.age++;
      let alpha = p.a;
      if (this.style === "snow") {
        p.x += Math.sin((this.t + p.tw * 40) / 38) * 0.12;
        alpha *= 0.6 + 0.4 * Math.sin(this.t / 16 + p.tw);
      } else if (this.style === "stars") {
        alpha *= 0.35 + 0.65 * Math.abs(Math.sin(this.t / 30 + p.tw));
        if (p.x < -2) p.x = w + 2;
      } else if (this.style === "ember") {
        const k = 1 - p.age / p.life;
        alpha *= Math.max(0, k);
      }
      const dead = p.y > h + 4 || p.y < -6 || (p.life > 0 && p.age >= p.life);
      if (dead) {
        this.ps[i] = this.make(false);
        continue;
      }
      ctx.fillStyle = `rgba(${p.hue},${alpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      if (p.r > 1.5) {
        ctx.fillStyle = `rgba(${p.hue},${alpha * 0.18})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.x += b.vx;
      b.y += b.vy;
      b.vy += this.style === "ember" ? -0.004 : 0.012;
      b.age++;
      const k = 1 - b.age / b.life;
      if (k <= 0) {
        this.bursts.splice(i, 1);
        continue;
      }
      ctx.fillStyle = `rgba(${b.hue},${k})`;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * (0.6 + k * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }

    if (this.style === "stars") this.shooting();
    ctx.globalCompositeOperation = "source-over";
  }

  private aurora() {
    const { ctx, w, h, t } = this;
    const blobs: [string, number, number][] = [
      ["60,220,170", 0.0, 0.9],
      ["120,110,255", 2.1, 0.7],
      ["50,160,255", 4.2, 0.8],
    ];
    ctx.globalCompositeOperation = "lighter";
    for (const [c, ph, sc] of blobs) {
      const x = w * (0.5 + 0.42 * Math.sin(t / 150 + ph));
      const y = h * (0.55 + 0.25 * Math.cos(t / 110 + ph));
      const r = Math.max(w, h) * 0.55 * sc;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${c},0.34)`);
      g.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  }

  private shooting() {
    const { ctx, w, h } = this;
    if (!this.shoot && Math.random() < 0.004) this.shoot = { x: rnd(w * 0.2, w), y: rnd(0, h * 0.4), vx: -rnd(2.2, 3.4), vy: rnd(0.8, 1.4), life: 0 };
    const s = this.shoot;
    if (!s) return;
    s.x += s.vx;
    s.y += s.vy;
    s.life++;
    const g = ctx.createLinearGradient(s.x, s.y, s.x - s.vx * 10, s.y - s.vy * 10);
    g.addColorStop(0, "rgba(255,255,255,0.95)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(s.x - s.vx * 10, s.y - s.vy * 10);
    ctx.stroke();
    if (s.life > 60 || s.x < -20 || s.y > h + 20) this.shoot = null;
  }
}
