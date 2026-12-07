"use client";

import { useEffect, useRef } from "react";

type Props = {
  bars?: number;
  /** 0..1 — how loud the simulated voice is. Can change over time; bars ease toward it. */
  level?: number;
  className?: string;
  barClassName?: string;
  gap?: number;
  minScale?: number;
  /** Symmetric (centered) bars vs. bottom-anchored. */
  centered?: boolean;
  seed?: number;
};

/**
 * Simulated microphone input: speech-like syllable bursts + noise, rendered by
 * writing transforms straight to DOM nodes on rAF (no React re-renders).
 * Pauses automatically when off-screen or the tab is hidden.
 */
export function Waveform({ bars = 24, level = 0.7, className = "", barClassName = "bg-current", gap = 3, minScale = 0.12, centered = true, seed = 1 }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const levelRef = useRef(level);
  levelRef.current = level;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const nodes = Array.from(el.children) as HTMLElement[];
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let visible = true;
    let current = 0;
    const phases = nodes.map((_, i) => (Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453) % 1);
    const vals = nodes.map(() => minScale);

    const draw = (t: number) => {
      const s = t / 1000;
      current += (levelRef.current - current) * 0.08;
      // syllable envelope: overlapping bursts at ~4–5 Hz with phrase-level gaps
      const syll = Math.max(0, Math.sin(s * 9.2 + Math.sin(s * 1.7) * 2)) ** 1.5;
      const phrase = 0.55 + 0.45 * Math.sin(s * 0.9 + seed);
      const env = current * (0.25 + 0.75 * syll * phrase);
      nodes.forEach((n, i) => {
        const x = i / (nodes.length - 1);
        const shape = centered ? Math.sin(Math.PI * x) ** 0.8 : 1;
        const jitter = 0.5 + 0.5 * Math.sin(s * (6 + phases[i] * 9) + phases[i] * 20);
        const target = minScale + (1 - minScale) * env * shape * (0.35 + 0.65 * jitter);
        vals[i] += (target - vals[i]) * 0.35;
        n.style.transform = `scaleY(${vals[i].toFixed(3)})`;
      });
      raf = requestAnimationFrame(draw);
    };

    if (reduced) {
      nodes.forEach((n, i) => (n.style.transform = `scaleY(${(minScale + 0.4 * Math.sin((Math.PI * i) / nodes.length)).toFixed(2)})`));
      return;
    }
    const start = () => {
      cancelAnimationFrame(raf);
      if (visible && !document.hidden) raf = requestAnimationFrame(draw);
    };
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      start();
    });
    io.observe(el);
    const onVis = () => start();
    document.addEventListener("visibilitychange", onVis);
    start();
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [centered, minScale, seed]);

  return (
    <div ref={wrap} className={`flex h-full items-center ${className}`} style={{ gap }} aria-hidden>
      {Array.from({ length: bars }).map((_, i) => (
        <span key={i} className={`block h-full flex-1 rounded-full ${barClassName}`} style={{ transform: `scaleY(${minScale})`, transformOrigin: centered ? "center" : "bottom" }} />
      ))}
    </div>
  );
}
