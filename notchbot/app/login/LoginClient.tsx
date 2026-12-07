"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useSite } from "@/components/Providers";
import { AuthCard } from "@/components/auth/AuthCard";
import { ActionButton, EmailField, FormError, linkCls, PasswordField, SubmitButton } from "@/components/auth/Fields";
import { ResendButton } from "@/components/auth/ResendButton";
import { api, normEmail, validateEmail } from "@/lib/auth";

type AppParams = { challenge: string; state: string; port: number };
type LoginOk = { ok: true; email?: string; redirect?: string };

function parseApp(sp: URLSearchParams): AppParams | "invalid" | null {
  const wants = sp.has("app") || sp.has("challenge") || sp.has("state") || sp.has("port");
  if (!wants) return null;
  const challenge = sp.get("challenge") ?? "";
  const state = sp.get("state") ?? "";
  const portStr = sp.get("port") ?? "";
  const port = /^\d{1,5}$/.test(portStr) ? Number(portStr) : NaN;
  if (sp.get("app") !== "1" || !/^[A-Za-z0-9_-]{43}$/.test(challenge) || !/^[A-Za-z0-9_-]{16,128}$/.test(state) || !(port >= 1024 && port <= 65535)) return "invalid";
  return { challenge, state, port };
}

const safeRedirect = (u: string) => u.startsWith("http://127.0.0.1:");

export function LoginClient() {
  const sp = useSearchParams();
  const { run } = useSite();
  const app = useMemo(() => parseApp(sp), [sp]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errs, setErrs] = useState<{ email?: string; password?: string }>({});
  const [formErr, setFormErr] = useState<string | null>(null);
  const [unverified, setUnverified] = useState(false);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState<{ email: string; redirect?: string } | null>(null);
  const [opened, setOpened] = useState(false);

  if (app === "invalid") {
    return (
      <AuthCard focusHeading title="This sign-in link isn't valid" subtitle="This sign-in link isn't valid. Open NotchAI and try again.">
        <Link href="/" className="btn btn-ghost h-12 w-full text-[15px]">Back to NotchAI</Link>
      </AuthCard>
    );
  }

  if (done) {
    if (done.redirect) {
      if (opened) {
        return <AuthCard focusHeading title="You can close this tab" subtitle="You can close this tab and return to NotchAI." />;
      }
      return (
        <AuthCard focusHeading title={`Signed in as ${done.email}`} subtitle="This will sign in the NotchAI app on this computer.">
          <div className="space-y-3">
            <ActionButton
              variant="primary"
              loading={false}
              onClick={() => {
                const url = done.redirect!;
                if (!safeRedirect(url)) {
                  setDone(null);
                  setFormErr("Couldn't hand off to NotchAI. Open NotchAI and try again.");
                  return;
                }
                setOpened(true);
                window.location.assign(url);
              }}
            >
              Open NotchAI
            </ActionButton>
            <p className="text-center text-[13px] text-mute">Only continue if you started this from NotchAI.</p>
          </div>
        </AuthCard>
      );
    }
    return (
      <AuthCard focusHeading title="You're signed in" subtitle={<>Signed in as <strong className="font-medium text-ink">{done.email}</strong>.</>} footer={<Link href="/" className={linkCls}>Back to home</Link>}>
        <ActionButton variant="primary" loading={false} onClick={() => run("download")}>Download for Windows</ActionButton>
      </AuthCard>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const next = { email: validateEmail(email) ?? undefined, password: password ? undefined : "Enter your password." };
    setErrs(next);
    setFormErr(null);
    setUnverified(false);
    if (next.email || next.password) return;
    setLoading(true);
    const em = normEmail(email);
    const r = await api<LoginOk>("/v1/auth/login", app ? { email: em, password, app: { challenge: app.challenge, state: app.state, port: app.port } } : { email: em, password });
    setLoading(false);
    if (!r.ok) {
      setFormErr(r.error);
      if (r.status === 403 && r.code === "UNVERIFIED") setUnverified(true);
      return;
    }
    const redirect = typeof r.data.redirect === "string" ? r.data.redirect : undefined;
    if (app && !redirect) {
      setFormErr("Sign-in succeeded but the app hand-off is missing. Open NotchAI and try again.");
      return;
    }
    if (redirect && !safeRedirect(redirect)) {
      setFormErr("Couldn't hand off to NotchAI. Open NotchAI and try again.");
      return;
    }
    setPassword("");
    setDone({ email: r.data.email ?? em, redirect });
  };

  return (
    <AuthCard
      title="Welcome back"
      subtitle={app ? "Sign in to connect the NotchAI app on this computer." : "Sign in to your NotchAI account."}
      footer={<>New here? <Link href="/signup" className={linkCls}>Create an account</Link></>}
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <EmailField value={email} onChange={setEmail} error={errs.email} disabled={loading} autoFocus />
        <PasswordField label="Password" value={password} onChange={setPassword} error={errs.password} disabled={loading} autoComplete="current-password" />
        <div className="-mt-1 text-right text-[13.5px]"><Link href="/forgot" className={linkCls}>Forgot password?</Link></div>
        <FormError message={formErr} />
        {unverified && <ResendButton email={normEmail(email)} label="Resend verification email" />}
        <SubmitButton loading={loading} loadingText="Signing in…">Sign in</SubmitButton>
      </form>
    </AuthCard>
  );
}
