import { createContext, useContext, useEffect, useRef } from "react";
import type { ActionResult, Script, Settings, StoreSnapshot } from "../../../shared/types";
import type { Intent } from "../lib/intents";

export type View = "idle" | "home" | "prompter" | "copilot" | "note" | "mirror" | "auth" | "drop" | "tool" | "alert" | "hello" | "peek";

/** Something dropped on the notch, waiting for NotchDrop to pick it up. */
export interface PendingDrop {
  files: File[];
  text: string;
}

export interface Flash {
  text: string;
  tone?: "ok" | "warn" | "error";
}

export interface OpenOptions {
  autoListen?: boolean;
  scriptId?: string;
  conversationId?: string;
  /** A question to send as soon as Luma opens (e.g. "Hey Luma, what's ...?"). */
  initialText?: string;
  /** For the "tool" view: which tile to open. */
  tool?: string;
  /** Open without taking keyboard focus from the app the user is in (e.g. a meeting answer popping up). */
  passive?: boolean;
}

/** A reminder-style alert that pops out of the notch (title, note, time; Snooze / Done on hover). */
export interface AlertInfo {
  title: string;
  note?: string;
  time?: string;
  icon?: "bell" | "moon" | "drop" | "pill" | "call" | "walk";
  onDone?: () => void;
  /** Offer a Snooze button. */
  onSnooze?: () => void;
}

export interface Timer {
  id: string;
  label: string;
  endsAt: number;
  seconds: number;
}

export interface IntentContext {
  /** For "save this": what Luma last said and what it was asked. */
  lastAnswer?: string;
  lastQuestion?: string;
}

export interface NotchCtx {
  snap: StoreSnapshot;
  settings: Settings;
  view: View;
  open(view: View, opts?: OpenOptions): void;
  close(): void;
  flash(text: string, tone?: Flash["tone"], ms?: number): void;
  /** Drive the voice glow (0..~0.3 RMS). */
  setLevel(level: number): void;
  setListening(on: boolean): void;
  startScript(script: Script): void;
  /** Event bus for commands that target the active view (pause, speed, toggle mic). */
  bus: EventTarget;
  autoListen: boolean;
  scriptId: string | null;
  conversationId: string | null;
  initialText: string | null;
  /** Run a local command (note, timer, Spotify, open app...). Resolves to a short spoken-style reply. */
  runIntent(intent: Intent, ictx?: IntentContext): Promise<ActionResult>;
  timers: Timer[];
  /** A file or text is being dragged over the notch right now. */
  dragging: boolean;
  pendingDrop: PendingDrop | null;
  consumeDrop(): PendingDrop | null;
  /** The tile shown while view === "tool". */
  tool: string | null;
  openTool(key: string): void;
  /** Keep the home screen open when the pointer leaves. */
  pinned: boolean;
  setPinned(on: boolean): void;
  /** Pop an alert out of the notch (waits if the teleprompter is live). */
  showAlert(a: AlertInfo): void;
}

export const Ctx = createContext<NotchCtx | null>(null);

export function useNotch() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useNotch outside provider");
  return c;
}

export function emit(bus: EventTarget, name: string, detail?: unknown) {
  bus.dispatchEvent(new CustomEvent(name, { detail }));
}

/** Subscribe the current view to a bus event; the latest callback is always used. */
export function useBus(name: string, fn: (detail: any) => void) {
  const { bus } = useNotch();
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const handler = (e: Event) => ref.current((e as CustomEvent).detail);
    bus.addEventListener(name, handler);
    return () => bus.removeEventListener(name, handler);
  }, [bus, name]);
}
