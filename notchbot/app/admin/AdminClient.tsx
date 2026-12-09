"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, LogOut, RefreshCw, Search } from "lucide-react";
import { api, NETWORK_ERROR } from "@/lib/auth";
import { SITE } from "@/lib/site";

/**
 * Admin dashboard: every customer, their plan, when they joined and what they have paid.
 * Read-only. Access is decided by the server (only accounts listed in ADMIN_SUBS get a token or any data);
 * this page just signs in, shows what the API returns and keeps the short-lived token in sessionStorage.
 */

type PlanId = "free" | "pro" | "enterprise";
interface AdminUser {
  id: string;
  email: string;
  emailVerified: boolean;
  enabled: boolean;
  status: string;
  joinedAt: number;
  plan: PlanId;
  subscription: { status: string; interval?: string; renewsAt?: number; cancelsAtPeriodEnd: boolean; id?: string } | null;
  paid: Record<string, number> | null;
  payments: number;
  lastPaidAt: number | null;
  lastActiveAt: number | null;
}
interface Overview {
  generatedAt: number;
  users: AdminUser[];
  truncated: boolean;
  totals: { users: number; verified: number; joined7d: number; joined30d: number; byPlan: Record<PlanId, number>; paying: number; revenue: Record<string, number>; mrr: Record<string, number> };
  signupsByDay: { day: string; count: number }[];
}

const KEY = "notchai.admin";
type Session = { token: string; email: string; exp: number };

function loadSession(): Session | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Session | null;
    return s && typeof s.token === "string" && s.exp > Date.now() ? s : null;
  } catch {
    return null;
  }
}

/** Minor units (paise / cents) to a currency string. */
const money = (minor: number, currency: string) => new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 2 }).format(minor / 100);
const moneyMap = (m: Record<string, number> | null) => {
  if (!m) return "Unavailable";
  const e = Object.entries(m);
  return e.length ? e.map(([c, v]) => money(v, c)).join(" + ") : "—";
};
const date = (t: number | null | undefined) => (t ? new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");
const dateTime = (t: number | null | undefined) => (t ? new Date(t).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—");

const PLAN_STYLE: Record<PlanId, string> = {
  free: "bg-silver text-ink-2",
  pro: "bg-volt text-white",
  enterprise: "bg-ink text-white",
};

/** Spreadsheet programs run cells that start with = + - @ as formulas; neutralise them. */
const csvCell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export function AdminClient() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setSession(loadSession());
    setReady(true);
  }, []);

  const signOut = useCallback(() => {
    sessionStorage.removeItem(KEY);
    setSession(null);
  }, []);

  // End the session when the token runs out.
  useEffect(() => {
    if (!session) return;
    const t = window.setTimeout(signOut, Math.max(0, session.exp - Date.now()));
    return () => window.clearTimeout(t);
  }, [session, signOut]);

  if (!ready) return <main className="min-h-[100svh]" />;
  return session ? <Dashboard session={session} onSignOut={signOut} /> : <SignIn onDone={setSession} />;
}

function SignIn({ onDone }: { onDone(s: Session): void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr(null);
    const r = await api<{ accessToken?: string; expiresIn?: number; email?: string }>("/v1/admin/login", { email: email.trim(), password });
    setBusy(false);
    setPassword("");
    if (!r.ok || !r.data.accessToken) return setErr(r.ok ? "Incorrect email or password." : r.error);
    const s: Session = { token: r.data.accessToken, email: r.data.email ?? email.trim(), exp: Date.now() + Math.max(60, Math.min(3600, r.data.expiresIn ?? 3600)) * 1000 - 30_000 };
    sessionStorage.setItem(KEY, JSON.stringify(s));
    onDone(s);
  };

  const input = "h-12 w-full rounded-2xl border border-silver-2 bg-paper px-4 text-[15px] outline-none focus:border-volt";
  return (
    <main className="flex min-h-[100svh] items-center justify-center px-4 pb-24 pt-28">
      <form onSubmit={submit} className="card w-full max-w-[420px] rounded-[28px] p-6 sm:p-8" autoComplete="on">
        <h1 className="display text-center text-[32px] leading-[1]">Admin</h1>
        <p className="mt-3 text-center text-[15px] text-mute">Sign in with an administrator account.</p>
        <div className="mt-6 space-y-3">
          <input className={input} type="email" name="email" autoComplete="username" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" required />
          <input className={input} type="password" name="password" autoComplete="current-password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Password" required />
          {err && (
            <p role="alert" className="text-[13.5px] text-red-600">
              {err}
            </p>
          )}
          <button type="submit" disabled={busy || !email || !password} className="btn btn-primary h-12 w-full text-[15px] disabled:opacity-60">
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </div>
      </form>
    </main>
  );
}

function Dashboard({ session, onSignOut }: { session: Session; onSignOut(): void }) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState("");
  const [plan, setPlan] = useState<"all" | PlanId>("all");
  const [sort, setSort] = useState<"joined" | "paid" | "active" | "email">("joined");
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(
    async (refresh = false) => {
      if (!SITE.apiUrl) return setError(NETWORK_ERROR);
      setLoading(true);
      try {
        const res = await fetch(`${SITE.apiUrl}/v1/admin/overview${refresh ? "?refresh=1" : ""}`, {
          headers: { authorization: `Bearer ${session.token}` },
          cache: "no-store",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.timeout(110_000),
        });
        if (res.status === 401 || res.status === 404) return onSignOut();
        const body = (await res.json().catch(() => ({}))) as Overview & { error?: string };
        if (!res.ok) throw new Error(body.error ?? "Couldn't load the dashboard.");
        setData(body);
        setError(null);
      } catch (e) {
        setError((e as Error).name === "TimeoutError" ? "That took too long. Try again." : (e as Error).message || NETWORK_ERROR);
      } finally {
        setLoading(false);
      }
    },
    [session.token, onSignOut],
  );
  useEffect(() => void load(), [load]);

  const rows = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    const total = (u: AdminUser) => Object.values(u.paid ?? {}).reduce((a, b) => a + b, 0);
    return data.users
      .filter((u) => (plan === "all" || u.plan === plan) && (!needle || u.email.toLowerCase().includes(needle) || u.id.toLowerCase().includes(needle)))
      .sort((a, b) =>
        sort === "paid" ? total(b) - total(a) : sort === "active" ? (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0) : sort === "email" ? a.email.localeCompare(b.email) : b.joinedAt - a.joinedAt,
      );
  }, [data, q, plan, sort]);

  const exportCsv = () => {
    const head = ["Email", "User ID", "Joined", "Email verified", "Account status", "Plan", "Subscription", "Billing interval", "Renews / ends", "Total paid", "Payments", "Last payment", "Last active"];
    const lines = rows.map((u) =>
      [u.email, u.id, new Date(u.joinedAt).toISOString(), u.emailVerified ? "yes" : "no", u.enabled ? u.status : "disabled", u.plan, u.subscription?.status ?? "", u.subscription?.interval ?? "", u.subscription?.renewsAt ? new Date(u.subscription.renewsAt).toISOString() : "", moneyMap(u.paid), u.payments, u.lastPaidAt ? new Date(u.lastPaidAt).toISOString() : "", u.lastActiveAt ? new Date(u.lastActiveAt).toISOString() : ""]
        .map(csvCell)
        .join(","),
    );
    const url = URL.createObjectURL(new Blob([[head.map(csvCell).join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `notchai-customers-${new Date().toISOString().slice(0, 10)}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  };

  const t = data?.totals;
  const maxDay = Math.max(1, ...(data?.signupsByDay.map((d) => d.count) ?? [1]));

  return (
    <main className="mx-auto max-w-[1200px] px-4 pb-24 pt-28 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="display text-[34px] leading-[1]">Customers</h1>
          <p className="mt-2 text-[13.5px] text-mute">
            Signed in as {session.email}
            {data && ` · updated ${dateTime(data.generatedAt)}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => void load(true)} disabled={loading} className="btn btn-ghost h-10 px-4 text-[14px]" aria-label="Refresh">
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
          <button onClick={exportCsv} disabled={!rows.length} className="btn btn-ghost h-10 px-4 text-[14px]">
            <Download className="size-4" /> Export CSV
          </button>
          <button onClick={onSignOut} className="btn btn-ghost h-10 px-4 text-[14px]">
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-6 rounded-2xl bg-red-50 px-4 py-3 text-[14px] text-red-700">
          {error}
        </p>
      )}
      {!data && !error && <p className="mt-10 text-mute">Loading customers…</p>}

      {data && t && (
        <>
          <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Customers" value={t.users.toLocaleString()} sub={`${t.verified} verified`} />
            <Stat label="Paying (Pro)" value={t.paying.toLocaleString()} sub={`${t.byPlan.pro} on Pro · ${t.byPlan.enterprise} Enterprise`} />
            <Stat label="Revenue to date" value={moneyMap(t.revenue)} sub="Paid Razorpay invoices" />
            <Stat label="Monthly recurring" value={moneyMap(t.mrr)} sub="Active Pro, yearly ÷ 12" />
            <Stat label="New in 7 days" value={t.joined7d.toLocaleString()} />
            <Stat label="New in 30 days" value={t.joined30d.toLocaleString()} />
            <Stat label="Free" value={t.byPlan.free.toLocaleString()} sub={t.users ? `${Math.round((t.byPlan.free / t.users) * 100)}% of customers` : undefined} />
            <div className="card rounded-2xl p-4">
              <div className="text-[12px] uppercase tracking-wide text-mute">Sign-ups, last 30 days</div>
              <div className="mt-3 flex h-12 items-end gap-[3px]" role="img" aria-label="Sign-ups per day for the last 30 days">
                {data.signupsByDay.map((d) => (
                  <div key={d.day} title={`${d.day}: ${d.count}`} className="flex-1 rounded-sm bg-volt/80" style={{ height: `${Math.max(d.count ? 12 : 3, (d.count / maxDay) * 100)}%`, opacity: d.count ? 1 : 0.25 }} />
                ))}
              </div>
            </div>
          </div>

          {data.truncated && <p className="mt-4 text-[13px] text-mute">Showing the newest 2,000 customers.</p>}

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <label className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-mute" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by email or user ID" aria-label="Search customers" className="h-11 w-full rounded-2xl border border-silver-2 bg-paper pl-10 pr-4 text-[14.5px] outline-none focus:border-volt" />
            </label>
            <Select label="Plan" value={plan} onChange={(v) => setPlan(v as typeof plan)} options={[["all", "All plans"], ["free", "Free"], ["pro", "Pro"], ["enterprise", "Enterprise"]]} />
            <Select label="Sort" value={sort} onChange={(v) => setSort(v as typeof sort)} options={[["joined", "Newest first"], ["paid", "Most paid"], ["active", "Recently active"], ["email", "Email A–Z"]]} />
            <span className="text-[13px] text-mute">{rows.length.toLocaleString()} shown</span>
          </div>

          <div className="card mt-4 overflow-x-auto rounded-2xl">
            <table className="w-full min-w-[920px] text-left text-[13.5px]">
              <thead className="text-[11.5px] uppercase tracking-wide text-mute">
                <tr className="border-b border-silver">
                  {["Customer", "Joined", "Plan", "Subscription", "Total paid", "Last payment", "Last active"].map((h) => (
                    <th key={h} className="px-4 py-3 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <Row key={u.id} u={u} open={open === u.id} onToggle={() => setOpen(open === u.id ? null : u.id)} />
                ))}
                {!rows.length && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-mute">
                      No customers match.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-[12.5px] leading-relaxed text-mute">
            Revenue is read from paid Razorpay invoices of each customer&apos;s current subscription. Enterprise accounts set up by hand have no invoices here. Last active is the most recent recorded account activity (sign-in, AI request, sync, share).
          </p>
        </>
      )}
    </main>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="card rounded-2xl p-4">
      <div className="text-[12px] uppercase tracking-wide text-mute">{label}</div>
      <div className="display mt-2 text-[26px] leading-[1.05]">{value}</div>
      {sub && <div className="mt-1.5 text-[12.5px] text-mute">{sub}</div>}
    </div>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange(v: string): void; options: [string, string][] }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-11 rounded-2xl border border-silver-2 bg-paper px-3 text-[14px] outline-none focus:border-volt">
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

function Row({ u, open, onToggle }: { u: AdminUser; open: boolean; onToggle(): void }) {
  const sub = u.subscription;
  return (
    <>
      <tr className="cursor-pointer border-b border-silver/70 hover:bg-paper/70" onClick={onToggle} aria-expanded={open}>
        <td className="px-4 py-3">
          <div className="font-medium">{u.email || "(no email)"}</div>
          <div className="mt-0.5 text-[12px] text-mute">
            {u.emailVerified ? "Verified" : "Not verified"}
            {!u.enabled && " · Disabled"}
          </div>
        </td>
        <td className="whitespace-nowrap px-4 py-3">{date(u.joinedAt)}</td>
        <td className="px-4 py-3">
          <span className={`rounded-full px-2.5 py-1 text-[12px] font-medium capitalize ${PLAN_STYLE[u.plan]}`}>{u.plan}</span>
        </td>
        <td className="px-4 py-3">
          {sub ? (
            <>
              <div className="capitalize">{sub.status}{sub.interval ? ` · ${sub.interval}` : ""}</div>
              <div className="mt-0.5 text-[12px] text-mute">{sub.renewsAt ? `${sub.cancelsAtPeriodEnd ? "Ends" : "Renews"} ${date(sub.renewsAt)}` : ""}</div>
            </>
          ) : (
            <span className="text-mute">—</span>
          )}
        </td>
        <td className="whitespace-nowrap px-4 py-3 font-medium">
          {moneyMap(u.paid)}
          {u.payments > 0 && <div className="mt-0.5 text-[12px] font-normal text-mute">{u.payments} payment{u.payments === 1 ? "" : "s"}</div>}
        </td>
        <td className="whitespace-nowrap px-4 py-3">{date(u.lastPaidAt)}</td>
        <td className="whitespace-nowrap px-4 py-3">{date(u.lastActiveAt)}</td>
      </tr>
      {open && (
        <tr className="border-b border-silver/70 bg-paper/60">
          <td colSpan={7} className="px-4 py-4">
            <dl className="grid gap-x-8 gap-y-2 text-[13px] sm:grid-cols-2 lg:grid-cols-3">
              <Detail k="User ID" v={u.id} mono />
              <Detail k="Joined" v={dateTime(u.joinedAt)} />
              <Detail k="Account status" v={u.enabled ? u.status : `${u.status} (disabled)`} />
              <Detail k="Subscription ID" v={sub?.id ?? "—"} mono />
              <Detail k="Subscription status" v={sub ? `${sub.status}${sub.cancelsAtPeriodEnd ? " (cancels at period end)" : ""}` : "None"} />
              <Detail k="Current period ends" v={dateTime(sub?.renewsAt)} />
              <Detail k="Total paid" v={moneyMap(u.paid)} />
              <Detail k="Last payment" v={dateTime(u.lastPaidAt)} />
              <Detail k="Last active" v={dateTime(u.lastActiveAt)} />
            </dl>
          </td>
        </tr>
      )}
    </>
  );
}

function Detail({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11.5px] uppercase tracking-wide text-mute">{k}</dt>
      <dd className={`mt-0.5 break-all ${mono ? "font-mono text-[12px]" : ""}`}>{v}</dd>
    </div>
  );
}
