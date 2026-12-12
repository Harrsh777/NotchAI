import { useEffect, useSyncExternalStore } from "react";
import type { AppNotification, HotMail, HudEvent, SettingsPage, SysSnapshot } from "../../../shared/signals";
import type { PlanId } from "../../../shared/billing";

/**
 * The notch's view of the PC: battery, Wi-Fi, volume, brightness, the plan, important emails and notifications.
 * One store for the whole notch window; the main process (tools/signals.ts) pushes changes, nothing is polled here.
 */

export interface SignalsState {
  snap: SysSnapshot | null;
  plan: PlanId | null;
  hot: HotMail[];
  notifs: AppNotification[];
  /** Windows said no to reading notifications. */
  notifDenied: boolean;
}

let state: SignalsState = { snap: null, plan: null, hot: [], notifs: [], notifDenied: false };
const subs = new Set<() => void>();
const set = (p: Partial<SignalsState>) => {
  state = { ...state, ...p };
  subs.forEach((f) => f());
};

let started = false;
/** Starts listening once (safe to call from any component). */
export function startSignals() {
  if (started) return;
  started = true;
  const t = window.notch.tool;
  void t
    .invoke("signals:state")
    .then((s: { snap: SysSnapshot; plan: PlanId | null; hot: HotMail[]; notifs: AppNotification[]; notifDenied: boolean }) => set({ snap: { ...s.snap }, plan: s.plan, hot: s.hot, notifs: [...s.notifs], notifDenied: s.notifDenied }))
    .catch(() => {});
  t.on("signals:state", (snap: SysSnapshot) => set({ snap: { ...snap } }));
  t.on("signals:plan", (p: { plan: PlanId }) => set({ plan: p.plan }));
  t.on("signals:hot", (hot: HotMail[]) => set({ hot }));
  t.on("signals:notifs", (notifs: AppNotification[]) => set({ notifs: [...notifs] }));
  t.on("signals:notif-denied", () => set({ notifDenied: true }));
}

export function useSignals(): SignalsState {
  useEffect(startSignals, []);
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
    () => state,
  );
}

/** A volume or brightness bar to show in the notch. */
export const onHud = (fn: (e: HudEvent) => void) => window.notch.tool.on("signals:hud", fn);

export interface SignalToast {
  kind: "toast";
  src: "notif" | "mail" | "battery" | "wifi" | "plan" | "meeting" | "screentime";
  level: string;
  app?: string;
  title: string;
  sub: string;
  at: number;
  id?: string;
}
export const onSignalToast = (fn: (t: SignalToast) => void) => window.notch.tool.on("signals:toast", fn);

export const openSettingsPage = (page: SettingsPage) => void window.notch.tool.invoke("signals:open-settings", page);
export const dismissMail = (id: string) => void window.notch.tool.invoke("signals:dismiss-mail", id);
export const clearNotifs = () => void window.notch.tool.invoke("signals:clear-notifs");
