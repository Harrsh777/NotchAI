import { useEffect, useRef, useState } from "react";
import type { AuthState, CalendarSnapshot, MediaState, StoreSnapshot } from "../../../shared/types";

export function useStore(): StoreSnapshot | null {
  const [snap, setSnap] = useState<StoreSnapshot | null>(null);
  useEffect(() => {
    let alive = true;
    window.notch.store.snapshot().then((s) => alive && setSnap(s));
    const off = window.notch.store.onChange(setSnap);
    return () => {
      alive = false;
      off();
    };
  }, []);
  return snap;
}

export function useMedia(): MediaState {
  const [m, setM] = useState<MediaState>({ active: false });
  useEffect(() => {
    window.notch.media.state().then(setM);
    return window.notch.media.onChange(setM);
  }, []);
  return m;
}

export function useAuth(): AuthState | null {
  const [a, setA] = useState<AuthState | null>(null);
  useEffect(() => {
    window.notch.auth.state().then(setA);
    return window.notch.auth.onChange(setA);
  }, []);
  return a;
}

export function useCalendar(): CalendarSnapshot | null {
  const [c, setC] = useState<CalendarSnapshot | null>(null);
  useEffect(() => {
    window.notch.calendar.get().then(setC);
    return window.notch.calendar.onChange(setC);
  }, []);
  return c;
}

export function useNow(intervalMs = 15_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/** Keeps a ref in sync with the latest value, for use inside long-lived callbacks. */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

export function uid() {
  return crypto.randomUUID();
}

export function applyTheme(root: HTMLElement, s: StoreSnapshot["settings"]) {
  root.dataset.theme = s.theme;
  root.dataset.accent = s.accent;
  root.style.setProperty("--notch-opacity", String(s.opacity));
}
