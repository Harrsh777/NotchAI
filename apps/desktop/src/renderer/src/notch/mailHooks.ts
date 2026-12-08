import { useCallback, useEffect, useRef, useState } from "react";
import type { MailAccount, MailInfo, MailProvider } from "../../../shared/share";

/** Connected email accounts, loaded from the NotchAI server. */
export function useMailInfo() {
  const [info, setInfo] = useState<MailInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const live = useRef(true);

  const reload = useCallback(async () => {
    setLoading(true);
    const r = await window.notch.mail.info();
    if (!live.current) return null;
    setLoading(false);
    if (r.ok) {
      setInfo(r.value);
      setError(null);
      return r.value;
    }
    setError(r.error);
    return null;
  }, []);

  useEffect(() => {
    live.current = true;
    void reload();
    return () => {
      live.current = false;
    };
  }, [reload]);
  return { info, error, loading, reload };
}

export type ConnectState = { phase: "idle" } | { phase: "waiting"; provider: MailProvider } | { phase: "error"; provider: MailProvider; error: string };

/** Starts the provider's own sign-in page and reports when the account is connected. */
export function useConnect(onConnected: (a?: MailAccount) => void) {
  const [state, setState] = useState<ConnectState>({ phase: "idle" });
  const current = useRef<{ id: string; provider: MailProvider } | null>(null);
  const cb = useRef(onConnected);
  cb.current = onConnected;

  useEffect(() => {
    const off = window.notch.mail.onConnect((e) => {
      const c = current.current;
      if (!c || e.connectId !== c.id) return;
      if (e.status === "pending") return;
      current.current = null;
      if (e.status === "done") {
        setState({ phase: "idle" });
        cb.current(e.account);
      } else if (e.status === "cancelled") setState({ phase: "idle" });
      else setState({ phase: "error", provider: c.provider, error: e.error });
    });
    return () => {
      off();
      if (current.current) window.notch.mail.cancel(current.current.id);
    };
  }, []);

  const connect = useCallback(async (provider: MailProvider) => {
    setState({ phase: "waiting", provider });
    const { connectId } = await window.notch.mail.connect(provider);
    current.current = { id: connectId, provider };
  }, []);
  const cancel = useCallback(() => {
    if (current.current) window.notch.mail.cancel(current.current.id);
    setState({ phase: "idle" });
  }, []);
  return { state, connect, cancel };
}

export const PROVIDER_LABEL: Record<MailProvider, string> = { google: "Google", microsoft: "Microsoft" };
export const PROVIDER_SERVICE: Record<MailProvider, string> = { google: "Gmail", microsoft: "Outlook" };
