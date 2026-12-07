"use client";

import { useState } from "react";
import { api } from "@/lib/auth";
import { ActionButton } from "./Fields";

/** "Resend email" action with inline status. `label` customises the button text. */
export function ResendButton({ email, label = "Resend email" }: { email: string; label?: string }) {
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const go = async () => {
    setLoading(true);
    setMsg(null);
    const r = await api("/v1/auth/resend", { email });
    setLoading(false);
    setMsg(r.ok ? { ok: true, text: "Sent. It can take a minute to arrive." } : { ok: false, text: r.error });
  };

  return (
    <div className="space-y-3">
      <ActionButton loading={loading} onClick={go}>{label}</ActionButton>
      <p role={msg?.ok === false ? "alert" : "status"} className={`min-h-5 text-center text-[13.5px] ${msg?.ok === false ? "text-red-600" : "text-mute"}`}>
        {msg?.text}
      </p>
    </div>
  );
}
