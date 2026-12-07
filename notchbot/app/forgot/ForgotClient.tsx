"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthCard } from "@/components/auth/AuthCard";
import { EmailField, FormError, linkCls, SubmitButton } from "@/components/auth/Fields";
import { api, normEmail, validateEmail } from "@/lib/auth";

export function ForgotClient() {
  const [email, setEmail] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const v = validateEmail(email);
    setErr(v);
    setFormErr(null);
    if (v) return;
    setLoading(true);
    const r = await api("/v1/auth/forgot", { email: normEmail(email) });
    setLoading(false);
    if (r.ok) setDone(true);
    else setFormErr(r.error);
  };

  if (done) {
    return (
      <AuthCard
        focusHeading
        title="Check your inbox"
        subtitle="If an account exists for that email, we've sent a reset link. It may take a minute, and don't forget to check spam."
        footer={<Link href="/login" className={linkCls}>Back to sign in</Link>}
      />
    );
  }

  return (
    <AuthCard
      title="Reset your password"
      subtitle="Enter your email and we'll send you a link to choose a new password."
      footer={<Link href="/login" className={linkCls}>Back to sign in</Link>}
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <EmailField value={email} onChange={setEmail} error={err} disabled={loading} autoFocus />
        <FormError message={formErr} />
        <SubmitButton loading={loading} loadingText="Sending…">Send reset link</SubmitButton>
      </form>
    </AuthCard>
  );
}
