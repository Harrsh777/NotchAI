"use client";

import { forwardRef } from "react";
import { useFitScale } from "@/lib/hooks";

export const LAPTOP_W = 1000;
export const SCREEN_W = 912;
export const SCREEN_H = 560;

/**
 * A front-facing Windows laptop drawn in CSS. Rendered at a fixed design size and
 * scaled to fit its container so every inner element stays pixel-consistent.
 */
export const Laptop = forwardRef<
  HTMLDivElement,
  { notch?: React.ReactNode; children?: React.ReactNode; className?: string; screenClassName?: string; maxScale?: number; glow?: boolean }
>(function Laptop({ notch, children, className = "", screenClassName = "", maxScale = 1, glow = false }, ref) {
  const { ref: fitRef, scale } = useFitScale<HTMLDivElement>(LAPTOP_W, maxScale);
  const H = 640;
  return (
    <div ref={fitRef} className={`relative w-full ${className}`} style={{ height: H * scale }}>
      <div
        ref={ref}
        className="absolute left-1/2 top-0 origin-top"
        style={{ width: LAPTOP_W, height: H, transform: `translateX(-50%) scale(${scale})` }}
      >
        {/* floor shadow */}
        <div className="pointer-events-none absolute -bottom-6 left-1/2 h-14 w-[86%] -translate-x-1/2 rounded-[50%] bg-black/25 blur-2xl" />
        {glow && <div className="pointer-events-none absolute left-1/2 top-2 h-40 w-[420px] -translate-x-1/2 rounded-full bg-volt/40 blur-[70px]" />}

        {/* lid */}
        <div
          className="relative mx-auto rounded-t-[30px] p-[2px]"
          style={{ width: SCREEN_W + 44, background: "linear-gradient(180deg,#d9d9d6,#a9a9a5)" }}
        >
          <div className="bezel relative rounded-t-[28px] px-5 pb-6 pt-5">
            {/* screen */}
            <div
              className={`relative overflow-hidden rounded-[10px] ${screenClassName}`}
              style={{ width: SCREEN_W - 4, height: SCREEN_H }}
            >
              {children}
              {/* glass reflection */}
              <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(115deg,rgba(255,255,255,0.16)_0%,rgba(255,255,255,0)_32%,rgba(255,255,255,0)_70%,rgba(255,255,255,0.06)_100%)]" />
            </div>
            {/* notch hangs from the top edge of the screen */}
            <div className="absolute left-1/2 top-5 z-20 -translate-x-1/2">{notch}</div>
          </div>
        </div>
        {/* hinge */}
        <div className="mx-auto h-[10px] rounded-b-sm" style={{ width: SCREEN_W + 30, background: "linear-gradient(180deg,#2a2a2c,#5b5b5e 60%,#9a9a97)" }} />
        {/* base / deck */}
        <div className="alu relative mx-auto h-[22px] rounded-b-[22px] rounded-t-[4px] shadow-[0_14px_30px_-12px_rgba(0,0,0,0.45)]" style={{ width: LAPTOP_W }}>
          <div className="absolute left-1/2 top-0 h-[7px] w-[150px] -translate-x-1/2 rounded-b-[10px] bg-gradient-to-b from-[#b9b9b5] to-[#d6d6d2]" />
          <div className="absolute inset-x-6 bottom-[3px] h-px bg-black/10" />
        </div>
      </div>
    </div>
  );
});

/** Windows-style desktop: soft bloom wallpaper + centered taskbar. */
export function Desktop({ children, dim = false }: { children?: React.ReactNode; dim?: boolean }) {
  return (
    <div className="absolute inset-0">
      <div className="absolute inset-0 bg-[#dfe7f6]" />
      <div className="absolute -left-[10%] top-[20%] h-[120%] w-[80%] rounded-full bg-[radial-gradient(closest-side,#7aa2ff_0%,rgba(122,162,255,0)_100%)] opacity-80" />
      <div className="absolute -right-[15%] -top-[30%] h-[110%] w-[75%] rounded-full bg-[radial-gradient(closest-side,#b8ecff_0%,rgba(184,236,255,0)_100%)]" />
      <div className="absolute bottom-[-30%] left-[30%] h-[80%] w-[60%] rounded-full bg-[radial-gradient(closest-side,#2b59ff_0%,rgba(43,89,255,0)_100%)] opacity-50" />
      {/* ribbon swirl */}
      <svg className="absolute inset-0 h-full w-full opacity-70" viewBox="0 0 900 560" preserveAspectRatio="none" aria-hidden>
        <defs>
          <linearGradient id="rib" x1="0" x2="1">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0" />
            <stop offset=".5" stopColor="#ffffff" stopOpacity=".75" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d="M-40 420 C 180 260, 360 520, 560 330 S 860 180, 960 260" stroke="url(#rib)" strokeWidth="70" fill="none" opacity=".35" />
        <path d="M-40 460 C 200 300, 380 560, 580 360 S 860 230, 960 300" stroke="url(#rib)" strokeWidth="18" fill="none" />
      </svg>
      {dim && <div className="absolute inset-0 bg-black/10" />}
      {children}
      <Taskbar />
    </div>
  );
}

function Taskbar() {
  const apps = ["#2b59ff", "#ffb02e", "#16a34a", "#e11d48", "#0ea5e9"];
  return (
    <div className="absolute inset-x-0 bottom-0 z-10 flex h-10 items-center justify-center gap-2 border-t border-white/60 bg-white/55 backdrop-blur-xl">
      <span className="grid size-7 place-items-center rounded-md bg-white/70">
        <span className="grid grid-cols-2 gap-[2px]">
          {[0, 1, 2, 3].map((i) => <span key={i} className="size-[6px] rounded-[1px] bg-[#2b59ff]" />)}
        </span>
      </span>
      <span className="h-6 w-24 rounded-full bg-white/80 shadow-inner" />
      {apps.map((c) => (
        <span key={c} className="size-7 rounded-md bg-white/70 p-1.5"><span className="block size-full rounded-[4px]" style={{ background: c }} /></span>
      ))}
      <span className="absolute right-4 font-sans text-[10px] leading-tight text-black/60">
        9:41<br />
      </span>
    </div>
  );
}
