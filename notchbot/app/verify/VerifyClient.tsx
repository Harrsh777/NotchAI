"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AuthCard } from "@/components/auth/AuthCard";
import { EmailField, FormError, linkCls, SubmitButton } from "@/components/auth/Fields";
import { api, normEmail, validateEmail } from "@/lib/auth";

type State = { s: "verifying" } | { s: "ok" } | { s: "fail"; msg: string };

export function VerifyClient() {
  const sp = useSearchParams();
  const email = sp.get("email") ?? "";
  const code = sp.get("code") ?? "";
  const started = useRef(false);
  const [state, setState] = useState<State>({ s: "verifying" });

  useEffect(() => {
    if (started.current) return; // strict mode runs effects twice; the code is single-use
    started.current = true;
    if (!email || !code) {
      setState({ s: "fail", msg: "This verification link is incomplete." });
      return;
    }
    api("/v1/auth/confirm", { email, code }).then((r) => setState(r.ok ? { s: "ok" } : { s: "fail", msg: r.error }));
  }, [email, code]);

  if (state.s === "verifying") {
    return (
      <AuthCard title="Verifying your email" subtitle="One moment…">
        <div role="status" aria-label="Verifying" className="flex justify-center py-2 text-volt">
          <Loader2 size={28} className="animate-spin motion-reduce:animate-none" />
        </div>
      </AuthCard>
    );
  }

  if (state.s === "ok") {
    return (
      <AuthCard
        focusHeading
        title="Email verified"
        subtitle="Return to the NotchAI app and click Sign in, or sign in here."
      >
        <Link href="/login" className="btn btn-primary h-12 w-full text-[15px]">Sign in</Link>
      </AuthCard>
    );
  }

  return <Failed msg={state.msg} initialEmail={email} />;
}

function Failed({ msg, initialEmail }: { msg: string; initialEmail: string }) {
  const [email, setEmail] = useState(initialEmail);
  const [err, setErr] = useState<string | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const v = validateEmail(email);
    setErr(v);
    setFormErr(null);
    if (v) return;
    setLoading(true);
    const r = await api("/v1/auth/resend", { email: normEmail(email) });
    setLoading(false);
    if (r.ok) setSent(true);
    else setFormErr(r.error);
  };

  if (sent) {
    return (
      <AuthCard focusHeading title="Check your inbox" subtitle="If that account still needs verifying, a new link is on its way. Check spam too." footer={<Link href="/login" className={linkCls}>Back to sign in</Link>} />
    );
  }

  return (
    <AuthCard focusHeading title="We couldn't verify your email" subtitle={msg} footer={<Link href="/login" className={linkCls}>Back to sign in</Link>}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <EmailField value={email} onChange={setEmail} error={err} disabled={loading} />
        <FormError message={formErr} />
        <SubmitButton loading={loading} loadingText="Sending…">Send me a new link</SubmitButton>
      </form>
    </AuthCard>
  );
}
