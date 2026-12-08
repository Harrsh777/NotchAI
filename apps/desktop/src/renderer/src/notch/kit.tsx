import { createContext, useCallback, useContext, useEffect, useRef, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";
import type { NotchCtx } from "./context";

/* ================= tool definitions ================= */

export interface ToolViewProps {
  /** Width/height this view was opened at (for canvases). */
  size: [number, number];
}

export interface ToolDef {
  key: string;
  name: string;
  icon: LucideIcon;
  /** Tile footprint on the home grid: 1x1 (default), wide (2x1) or big (2x2). */
  span?: "w" | "b";
  /** Live tile content. Without it the tile is just the icon. */
  Face?: ComponentType;
  /** Full view shown inside the notch when the tile is opened: [width, height of the body incl. header]. */
  View?: ComponentType<ToolViewProps>;
  size?: [number, number];
  /** No header row (the view draws its own, e.g. search). */
  bare?: boolean;
  /** Existing full-screen notch views (copilot, prompter...). */
  opens?: "copilot" | "prompter" | "note" | "mirror" | "drop";
  /** Click handler instead of opening a view (e.g. the coffee switch). */
  action?: (n: NotchCtx) => void;
  /** Always mounted while the notch runs, even collapsed: timers, reminders, clipboard capture, pet. Renders nothing. */
  Engine?: ComponentType;
  /** Extra words the search box matches. */
  keywords?: string;
  /** Cells for the page grid (derived from span). */
}

export const cellsOf = (t: Pick<ToolDef, "span">) => (t.span === "b" ? 4 : t.span === "w" ? 2 : 1);

/* ================= persistent local state (survives restarts, shared between tiles and views) ================= */

const cache = new Map<string, { raw: string | null; val: unknown }>();
const listeners = new Map<string, Set<() => void>>();
const PREFIX = "notchai.";

function read<T>(key: string, def: T): T {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(PREFIX + key);
  } catch {
    /* storage unavailable */
  }
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.val as T;
  let val: T = def;
  if (raw != null) {
    try {
      val = JSON.parse(raw) as T;
    } catch {
      val = def;
    }
  }
  cache.set(key, { raw, val });
  return val;
}

export function readLocal<T>(key: string, def: T): T {
  return read(key, def);
}

export function writeLocal<T>(key: string, value: T) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* quota */
  }
  listeners.get(key)?.forEach((f) => f());
}

/** useState that is persisted to localStorage and kept in sync everywhere it is used. */
export function useLocal<T>(key: string, def: T): [T, (v: T | ((prev: T) => T)) => void] {
  const defRef = useRef(def);
  const sub = useCallback(
    (cb: () => void) => {
      let set = listeners.get(key);
      if (!set) listeners.set(key, (set = new Set()));
      set.add(cb);
      return () => void set!.delete(cb);
    },
    [key],
  );
  const value = useSyncExternalStore(sub, () => read(key, defRef.current));
  const setValue = useCallback(
    (v: T | ((prev: T) => T)) => writeLocal(key, typeof v === "function" ? (v as (p: T) => T)(read(key, defRef.current)) : v),
    [key],
  );
  return [value, setValue];
}

/* ================= tiny cross-tool event bus ================= */

/** Award the pet XP (timer finished, script read, reminder done...). The pet tile listens. */
export function awardXP(n: number) {
  window.dispatchEvent(new CustomEvent("nx:xp", { detail: n }));
}

/* ================= idle-pill "live" badges (recording, ...) ================= */

export interface LiveBadge {
  kind: "rec" | "timer" | "info";
  text: string;
}
let live: Record<string, LiveBadge> = {};
const liveSubs = new Set<() => void>();
let liveSnap: LiveBadge[] = [];

/** Show (or with null, clear) a badge on the collapsed notch. Call again each second to update the text. */
export function setLive(key: string, badge: LiveBadge | null) {
  const prev = live[key];
  if (!badge) {
    if (!prev) return;
    const { [key]: _gone, ...rest } = live;
    live = rest;
  } else {
    if (prev && prev.kind === badge.kind && prev.text === badge.text) return;
    live = { ...live, [key]: badge };
  }
  liveSnap = Object.values(live);
  liveSubs.forEach((f) => f());
}
export function useLiveBadges(): LiveBadge[] {
  return useSyncExternalStore(
    (cb) => {
      liveSubs.add(cb);
      return () => void liveSubs.delete(cb);
    },
    () => liveSnap,
  );
}

/* ================= user-built tiles ================= */

let customTools: ToolDef[] = [];
const customSubs = new Set<() => void>();
export function setCustomTools(list: ToolDef[]) {
  customTools = list;
  customSubs.forEach((f) => f());
}
export function getCustomTools() {
  return customTools;
}
export function useCustomToolList(): ToolDef[] {
  return useSyncExternalStore(
    (cb) => {
      customSubs.add(cb);
      return () => void customSubs.delete(cb);
    },
    () => customTools,
  );
}

/* ================= the header slot of a tool view ================= */

const SlotCtx = createContext<HTMLElement | null>(null);
export const ToolSlotProvider = SlotCtx.Provider;

/** Put controls in the view's header row (right side). */
export function ToolActions({ children }: { children: ReactNode }) {
  const el = useContext(SlotCtx);
  return el ? createPortal(children, el) : null;
}

/* ================= small controls shared by the tools ================= */

export function Toggle({ on, onClick, small, title }: { on: boolean; onClick?: () => void; small?: boolean; title?: string }) {
  return <button type="button" role="switch" aria-checked={on} title={title} className={`toggle${small ? " sm" : ""}${on ? " on" : ""}`} onClick={onClick} />;
}

export function Seg<T extends string>({ value, options, onChange, disabled }: { value: T; options: { v: T; label: ReactNode; disabled?: boolean; title?: string }[]; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={o.v} type="button" className={o.v === value ? "on" : ""} disabled={disabled || o.disabled} title={o.title} onClick={() => onChange(o.v)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Progress ring used by the to-do and space tiles. */
export function Ring({ fraction, label, size = 38 }: { fraction: number; label: ReactNode; size?: number }) {
  const c = 94.25;
  return (
    <svg className="ring" width={size} height={size} viewBox="0 0 36 36">
      <circle cx="18" cy="18" r="15" fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="3.2" />
      <circle cx="18" cy="18" r="15" fill="none" style={{ stroke: "var(--accent)" }} strokeWidth="3.2" strokeLinecap="round" strokeDasharray={`${Math.max(0.02, fraction) * c} ${c}`} transform="rotate(-90 18 18)" />
      <text x="18" y="21.5" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#f2f2f4" fontFamily="inherit">
        {label}
      </text>
    </svg>
  );
}

/** Empty / loading / error state inside a view body. */
export function EmptyState({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="empty-s">
      <div>
        {icon}
        {children}
      </div>
    </div>
  );
}

/* ================= formatting ================= */

export const fmtT = (s: number) => {
  s = Math.max(0, Math.floor(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
export const fmtB = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : b < 1073741824 ? `${(b / 1048576).toFixed(1)} MB` : `${(b / 1073741824).toFixed(2)} GB`);
export const ago = (t: number) => {
  const s = (Date.now() - t) / 1000;
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : new Date(t).toLocaleDateString("en", { day: "numeric", month: "short" });
};
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Run an effect once on mount/unmount inside a tool (small ergonomic helper). */
export function useMountEffect(fn: () => void | (() => void)) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(fn, []);
}

/** Placeholder body for a tile whose feature has not landed yet. */
export function ComingSoon({ name }: { name: string }) {
  return <EmptyState>{name} is on its way.</EmptyState>;
}

/** Copy text to the system clipboard (works without window focus, via the main process). */
export function copyText(text: string) {
  return window.notch.system.writeClipboard(text);
}
