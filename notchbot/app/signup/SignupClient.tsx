"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthCard } from "@/components/auth/AuthCard";
import { EmailField, FormError, linkCls, PasswordField, SubmitButton } from "@/components/auth/Fields";
import { ResendButton } from "@/components/auth/ResendButton";
import { api, normEmail, PASSWORD_HINT, validateEmail, validatePassword } from "@/lib/auth";

export function SignupClient() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errs, setErrs] = useState<{ email?: string; password?: string }>({});
  const [formErr, setFormErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const next = { email: validateEmail(email) ?? undefined, password: validatePassword(password) ?? undefined };
    setErrs(next);
    setFormErr(null);
    if (next.email || next.password) return;
    setLoading(true);
    const em = normEmail(email);
    const r = await api("/v1/auth/signup", { email: em, password });
    setLoading(false);
    if (r.ok) {
      setPassword("");
      setSentTo(em);
    } else setFormErr(r.error);
  };

  if (sentTo) {
    return (
      <AuthCard
        focusHeading
        title="Check your inbox"
        subtitle={<>We sent a verification link to <strong className="font-medium text-ink">{sentTo}</strong>. Open it to finish creating your account.</>}
        footer={<>Wrong address? <button type="button" onClick={() => setSentTo(null)} className={linkCls}>Start over</button></>}
      >
        <ResendButton email={sentTo} />
        <p className="mt-1 text-center text-[13px] text-mute">Can&apos;t find it? Check your spam or junk folder.</p>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Create your account"
      subtitle="One account for NotchAI on all your devices."
      footer={<>Already have an account? <Link href="/login" className={linkCls}>Sign in</Link></>}
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <EmailField value={email} onChange={setEmail} error={errs.email} disabled={loading} autoFocus />
        <PasswordField label="Password" value={password} onChange={setPassword} error={errs.password} hint={PASSWORD_HINT} disabled={loading} autoComplete="new-password" />
        <FormError message={formErr} />
        <SubmitButton loading={loading} loadingText="Creating account…">Create account</SubmitButton>
        <p className="text-center text-[12.5px] leading-relaxed text-mute">
          By creating an account you agree to our <Link href="/terms" className={linkCls}>Terms</Link> and{" "}
          <Link href="/privacy" className={linkCls}>Privacy Policy</Link>.
        </p>
      </form>
    </AuthCard>
  );
}
