"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { AuthCard } from "@/components/auth/AuthCard";
import { FormError, linkCls, PasswordField, SubmitButton } from "@/components/auth/Fields";
import { api, PASSWORD_HINT, validatePassword } from "@/lib/auth";

export function ResetClient() {
  const sp = useSearchParams();
  const email = sp.get("email") ?? "";
  const code = sp.get("code") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errs, setErrs] = useState<{ password?: string; confirm?: string }>({});
  const [formErr, setFormErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  if (!email || !code) {
    return (
      <AuthCard
        focusHeading
        title="This reset link isn't valid"
        subtitle="The link is incomplete. Request a new one and try again."
        footer={<Link href="/login" className={linkCls}>Back to sign in</Link>}
      >
        <Link href="/forgot" className="btn btn-primary h-12 w-full text-[15px]">Request a new link</Link>
      </AuthCard>
    );
  }

  if (done) {
    return (
      <AuthCard focusHeading title="Password updated" subtitle="Your password has been changed. You can now sign in with it.">
        <Link href="/login" className="btn btn-primary h-12 w-full text-[15px]">Continue to sign in</Link>
      </AuthCard>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const next = {
      password: validatePassword(password) ?? undefined,
      confirm: password !== confirm ? "Passwords don't match." : undefined,
    };
    setErrs(next);
    setFormErr(null);
    if (next.password || next.confirm) return;
    setLoading(true);
    const r = await api("/v1/auth/reset", { email, code, password });
    setLoading(false);
    if (r.ok) {
      setPassword("");
      setConfirm("");
      setDone(true);
    } else setFormErr(r.error);
  };

  return (
    <AuthCard
      title="Choose a new password"
      subtitle={<>for <strong className="break-all font-medium text-ink">{email}</strong></>}
      footer={<Link href="/login" className={linkCls}>Back to sign in</Link>}
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <PasswordField label="New password" value={password} onChange={setPassword} error={errs.password} hint={PASSWORD_HINT} disabled={loading} autoComplete="new-password" autoFocus />
        <PasswordField label="Confirm new password" name="confirm" value={confirm} onChange={setConfirm} error={errs.confirm} disabled={loading} autoComplete="new-password" />
        <FormError message={formErr} />
        <SubmitButton loading={loading} loadingText="Updating…">Update password</SubmitButton>
      </form>
    </AuthCard>
  );
}
