/**
 * The virtual camera behind Smart Zoom. It is pure maths (no DOM, no Electron), so it can run live in the
 * recorder page and be unit tested. Feed it pointer / click / key / scroll events and ask it for the viewport
 * (a rectangle of the captured screen) on every frame.
 *
 *  - Interactions (click, typing, scroll, deliberate hover) pull the camera in on the spot, with eased motion.
 *  - Wandering pointer movement is ignored: it needs a deliberate approach followed by a pause to count as a hover.
 *  - After the interaction the camera holds briefly, then drifts back out; a nearby next interaction just pans.
 *  - Cursor tracking keeps the pointer in view using a dead zone, so the camera does not twitch.
 */

export type Intensity = "low" | "medium" | "high";
export const ZOOM_LEVEL: Record<Intensity, number> = { low: 1.2, medium: 1.4, high: 1.6 };

export interface CameraOptions {
  smartZoom: boolean;
  tracking: boolean;
  intensity: Intensity;
}

export interface Viewport {
  /** Rectangle of the source frame, in source pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  zoom: number;
  /** How fast the framing is changing, in source pixels per second (drives motion blur). */
  speed: number;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

interface Vel {
  v: number;
}

/** Critically damped spring (the same idea as Unity's SmoothDamp): smooth, no overshoot, frame-rate independent. */
function smoothDamp(cur: number, target: number, vel: Vel, smoothTime: number, dt: number, maxSpeed = Infinity): number {
  smoothTime = Math.max(0.0001, smoothTime);
  const omega = 2 / smoothTime;
  const x = omega * dt;
  const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const maxChange = maxSpeed * smoothTime;
  const change = clamp(cur - target, -maxChange, maxChange);
  const t = cur - change;
  const temp = (vel.v + omega * change) * dt;
  vel.v = (vel.v - omega * temp) * e;
  let out = t + (change + temp) * e;
  if (target - cur > 0 === out > target) {
    out = target;
    vel.v = dt > 0 ? (out - target) / dt : 0;
  }
  return out;
}

/** Move `c` only as far as needed to keep `p` inside +-dead around it. */
function deadZone(c: number, p: number, dead: number): number {
  const d = p - c;
  if (d > dead) return p - dead;
  if (d < -dead) return p + dead;
  return c;
}

export class Camera {
  private cx: number;
  private cy: number;
  private z = 1;
  private vx: Vel = { v: 0 };
  private vy: Vel = { v: 0 };
  private vz: Vel = { v: 0 };

  // pointer
  private px: number;
  private py: number;
  private hasPointer = false;
  private lastMoveT = 0;
  private speedEma = 0;
  private lastFastT = -10;
  private stillSince: number | null = null;
  private hoverFired = false;

  // interaction
  private focusX: number;
  private focusY: number;
  private engagedUntil = -1;
  private weight = 1;
  private lastInteractT = -10;
  private lastKeyT = -10;

  // follow target (what the camera is looking at while idle)
  private tx: number;
  private ty: number;

  private prev = { x: 0, y: 0, z: 1 };

  constructor(public readonly W: number, public readonly H: number, public opts: CameraOptions) {
    this.cx = this.tx = this.focusX = this.px = W / 2;
    this.cy = this.ty = this.focusY = this.py = H / 2;
  }

  setOptions(o: CameraOptions) {
    this.opts = o;
  }

  /** Where the pointer is in source pixels (for the highlight ring). */
  get pointer() {
    return { x: this.px, y: this.py };
  }

  private get maxZoom() {
    return ZOOM_LEVEL[this.opts.intensity];
  }
  private get baseline() {
    // Tracking keeps a hint of zoom so there is room to follow the pointer.
    return this.opts.tracking ? 1 + (this.maxZoom - 1) * 0.3 : 1;
  }

  // ---- input (times in seconds) ----

  onMove(t: number, u: number, v: number) {
    const x = clamp(u, 0, 1) * this.W;
    const y = clamp(v, 0, 1) * this.H;
    if (this.hasPointer) {
      const dt = Math.max(0.001, t - this.lastMoveT);
      const inst = Math.hypot(x - this.px, y - this.py) / dt;
      this.speedEma = this.speedEma * 0.75 + inst * 0.25;
      if (inst > 600) this.lastFastT = t;
      if (this.speedEma > 220) {
        this.stillSince = null;
        this.hoverFired = false;
      } else if (this.speedEma < 130 && this.stillSince === null) {
        this.stillSince = t;
      }
    }
    this.hasPointer = true;
    this.px = x;
    this.py = y;
    this.lastMoveT = t;
  }

  onDown(t: number, u: number, v: number) {
    this.onMove(t, u, v);
    this.interact(t, this.px, this.py, 1, 1.9);
  }

  onWheel(t: number, u: number, v: number) {
    this.onMove(t, u, v);
    this.interact(t, this.px, this.py, 0.7, 1.4);
  }

  onKey(t: number) {
    this.lastKeyT = t;
    // Typing happens where the user last clicked (the focused field), not where the pointer was parked.
    if (t - this.lastInteractT > 6) this.focusX = this.px, this.focusY = this.py;
    this.interact(t, this.focusX, this.focusY, 0.9, 1.7, true);
  }

  private interact(t: number, x: number, y: number, weight: number, hold: number, keepFocus = false) {
    if (!this.opts.smartZoom) return;
    const near = Math.hypot(x - this.focusX, y - this.focusY) < this.W * 0.04;
    if (!keepFocus && !(near && t - this.lastInteractT < 0.25)) {
      this.focusX = x;
      this.focusY = y;
    }
    this.engagedUntil = Math.max(this.engagedUntil, t + hold);
    this.weight = t < this.engagedUntil - hold + 0.001 ? Math.max(this.weight, weight) : weight;
    this.lastInteractT = t;
  }

  // ---- per frame ----

  update(t: number, dt: number): Viewport {
    dt = clamp(dt, 0.001, 0.1);

    // A deliberate approach followed by a pause counts as hovering over something.
    if (this.opts.smartZoom && this.stillSince !== null && !this.hoverFired && t - this.stillSince > 0.45 && t - this.lastFastT < 1.6) {
      this.hoverFired = true;
      this.interact(t, this.px, this.py, 0.55, 1.2);
    }

    const base = this.baseline;
    const engaged = this.opts.smartZoom && t < this.engagedUntil;
    const targetZ = engaged ? base + (this.maxZoom - base) * this.weight : base;
    const zRef = Math.max(1, Math.min(this.z, targetZ));
    const hw = this.W / zRef / 2;
    const hh = this.H / zRef / 2;

    if (engaged) {
      // Look at the thing being worked on; with tracking on, also keep the pointer in view.
      this.tx = this.focusX;
      this.ty = this.focusY;
      if (this.opts.tracking && this.hasPointer) {
        this.tx = deadZone(this.tx, this.px, hw * 0.8);
        this.ty = deadZone(this.ty, this.py, hh * 0.8);
      }
    } else if (this.opts.tracking && this.hasPointer) {
      this.tx = deadZone(this.tx, this.px, hw * 0.35);
      this.ty = deadZone(this.ty, this.py, hh * 0.35);
    } else {
      this.tx = this.W / 2;
      this.ty = this.H / 2;
    }

    const zoomingIn = targetZ > this.z;
    this.z = smoothDamp(this.z, targetZ, this.vz, zoomingIn ? 0.5 : 0.95, dt);
    const pan = engaged ? 0.5 : 0.75;
    this.cx = smoothDamp(this.cx, this.tx, this.vx, pan, dt);
    this.cy = smoothDamp(this.cy, this.ty, this.vy, pan, dt);

    const z = Math.max(1, this.z);
    const w = this.W / z;
    const h = this.H / z;
    const x = clamp(this.cx - w / 2, 0, this.W - w);
    const y = clamp(this.cy - h / 2, 0, this.H - h);

    const speed = Math.hypot(x - this.prev.x, y - this.prev.y) / dt + Math.abs(z - this.prev.z) * this.W * 0.5 / dt;
    this.prev = { x, y, z };
    return { x, y, w, h, zoom: z, speed };
  }
}
