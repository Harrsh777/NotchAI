import { useEffect, useSyncExternalStore } from "react";
import { Keyboard } from "lucide-react";
import { Toggle, type ToolDef } from "../kit";

/**
 * Keyboard Sound: a typewriter clack for every key you press, anywhere on the PC. The main process only says what
 * kind of key it was (letter, space, enter, backspace); the sound is built here with Web Audio, so there are no files.
 */

// ---------------- on / off (the state lives in the main process; this mirrors it) ----------------

let on = false;
const subs = new Set<() => void>();
const set = (v: boolean) => {
  if (v === on) return;
  on = v;
  subs.forEach((f) => f());
};
const useOn = () =>
  useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
    () => on,
  );

async function toggle(): Promise<boolean | null> {
  try {
    const v = await window.notch.tool.invoke("keysound:set", !on);
    if (typeof v !== "boolean") return null;
    set(v);
    if (v) ding(); // a little confirmation that the sound works
    return v;
  } catch {
    return null;
  }
}

// ---------------- the sound ----------------

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let master: GainNode | null = null;
let lastBell = 0;

function audio(): { c: AudioContext; out: GainNode; noise: AudioBuffer } | null {
  try {
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: "interactive" });
      master = ctx.createGain();
      master.gain.value = 0.9;
      const comp = ctx.createDynamicsCompressor(); // keeps fast typing from clipping
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      master.connect(comp).connect(ctx.destination);
      noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.25), ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state !== "running") void ctx.resume();
    return { c: ctx, out: master!, noise: noise! };
  } catch {
    return null;
  }
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** A burst of filtered noise: the "tk" of metal and paper. */
function burst(a: NonNullable<ReturnType<typeof audio>>, t: number, o: { freq: number; q: number; gain: number; dur: number; type?: BiquadFilterType }) {
  const src = a.c.createBufferSource();
  src.buffer = a.noise;
  const f = a.c.createBiquadFilter();
  f.type = o.type ?? "bandpass";
  f.frequency.value = o.freq;
  f.Q.value = o.q;
  const g = a.c.createGain();
  g.gain.setValueAtTime(o.gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  src.connect(f).connect(g).connect(a.out);
  src.start(t, Math.random() * 0.1, o.dur + 0.02);
}

/** A short tone with a fast decay: the body of the key hitting the platen, or a bell. */
function tone(a: NonNullable<ReturnType<typeof audio>>, t: number, o: { freq: number; to?: number; gain: number; dur: number; type?: OscillatorType }) {
  const osc = a.c.createOscillator();
  osc.type = o.type ?? "sine";
  osc.frequency.setValueAtTime(o.freq, t);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
  const g = a.c.createGain();
  g.gain.setValueAtTime(o.gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  osc.connect(g).connect(a.out);
  osc.start(t);
  osc.stop(t + o.dur + 0.02);
}

/** A letter key: the strike (sharp click), the hammer hitting the paper (thump) and a faint metal ring. */
function clack(a: NonNullable<ReturnType<typeof audio>>, t: number) {
  const v = rnd(0.85, 1.15); // no two strikes sound identical
  burst(a, t, { freq: 3600 * v, q: 1.1, gain: rnd(0.55, 0.75), dur: 0.028 });
  burst(a, t + 0.004, { freq: 1500 * v, q: 0.8, gain: 0.4, dur: 0.045 });
  tone(a, t, { freq: 190 * v, to: 85, gain: 0.55, dur: 0.07 });
  tone(a, t + 0.006, { freq: 2300 * v, gain: 0.05, dur: 0.05, type: "triangle" });
}

/** The space bar: a heavier, lower thunk. */
function thunk(a: NonNullable<ReturnType<typeof audio>>, t: number) {
  const v = rnd(0.92, 1.08);
  burst(a, t, { freq: 1900 * v, q: 0.9, gain: 0.55, dur: 0.04 });
  burst(a, t + 0.003, { freq: 600 * v, q: 0.8, gain: 0.5, dur: 0.09 });
  tone(a, t, { freq: 130 * v, to: 55, gain: 0.8, dur: 0.12 });
}

/** Backspace: a lighter, quicker tick. */
function tick(a: NonNullable<ReturnType<typeof audio>>, t: number) {
  const v = rnd(0.9, 1.1);
  burst(a, t, { freq: 4600 * v, q: 1.4, gain: 0.45, dur: 0.02 });
  tone(a, t, { freq: 240 * v, to: 120, gain: 0.35, dur: 0.045 });
}

/** The bell at the end of a line. */
function bell(a: NonNullable<ReturnType<typeof audio>>, t: number) {
  tone(a, t, { freq: 2637, gain: 0.22, dur: 0.9 });
  tone(a, t, { freq: 5274 * 1.002, gain: 0.07, dur: 0.5 });
  tone(a, t, { freq: 3951, gain: 0.05, dur: 0.35 });
}

/** Enter: the carriage slides back (a quick ratchet), a hard stop, and the bell. */
function carriage(a: NonNullable<ReturnType<typeof audio>>, t: number) {
  for (let i = 0; i < 7; i++) burst(a, t + i * 0.022, { freq: rnd(2800, 3600), q: 1.5, gain: 0.25, dur: 0.012 });
  const stop = t + 0.17;
  burst(a, stop, { freq: 1200, q: 0.7, gain: 0.7, dur: 0.07 });
  tone(a, stop, { freq: 110, to: 60, gain: 0.9, dur: 0.14 });
  const now = performance.now();
  if (now - lastBell > 250) {
    lastBell = now;
    bell(a, stop + 0.01);
  }
}

function ding() {
  const a = audio();
  if (a) bell(a, a.c.currentTime + 0.01);
}

export function playKeys(kinds: string) {
  const a = audio();
  if (!a) return;
  let t = a.c.currentTime + 0.005;
  for (const k of kinds.slice(0, 8)) {
    if (k === "s") thunk(a, t);
    else if (k === "e") carriage(a, t);
    else if (k === "b") tick(a, t);
    else clack(a, t);
    t += 0.012; // keys pressed together are spread a hair so they don't merge into one
  }
}

// ---------------- the tile ----------------

/** Always mounted while the notch runs: keeps the switch in sync and plays the sounds. */
function KeySoundEngine() {
  useEffect(() => {
    const t = window.notch.tool;
    void t
      .invoke("keysound:get")
      .then((v) => set(v === true))
      .catch(() => undefined);
    const offState = t.on("keysound:state", (v: unknown) => set(v === true));
    const offHit = t.on("keysound:hit", (kinds: unknown) => {
      if (typeof kinds === "string") playKeys(kinds);
    });
    return () => {
      offState?.();
      offHit?.();
    };
  }, []);
  return null;
}

function KeySoundFace() {
  const enabled = useOn();
  return (
    <>
      <div className="fh">
        <Keyboard size={15} />
        <Toggle small on={enabled} title={enabled ? "Turn the typing sound off" : "Play a typewriter sound as you type"} onClick={() => void toggle()} />
      </div>
      <div className="f-bot">
        <b>Keyboard Sound</b>
        <span>{enabled ? "Typewriter on" : "Off"}</span>
      </div>
    </>
  );
}

export const tool: ToolDef = {
  key: "keysound",
  name: "Keyboard Sound",
  icon: Keyboard,
  Face: KeySoundFace,
  Engine: KeySoundEngine,
  keywords: "typewriter typing keys click sound mechanical",
  action: (n) => {
    void toggle().then((v) => {
      if (v === null) n.flash("Could not change Keyboard Sound", "error");
      else n.flash(v ? "Typewriter sound on" : "Typewriter sound off");
    });
  },
};
