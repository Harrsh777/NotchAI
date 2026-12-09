import { useEffect, useRef, useState } from "react";
import { Building2, Check, CreditCard, ExternalLink, Gem, RefreshCw, Sparkles, TriangleAlert } from "lucide-react";
import type { BillingInterval, BillingStatus, PlanId, PlanInfo, SubscriptionStatus } from "../../../shared/billing";
import { PageHead, Tile, toast, type Tone } from "./ui";

const PLAN_STYLE: Record<PlanId, { tone: Tone; icon: JSX_Icon }> = {
  free: { tone: "gray", icon: Sparkles },
  pro: { tone: "indigo", icon: Gem },
  enterprise: { tone: "orange", icon: Building2 },
};
type JSX_Icon = typeof Sparkles;

const STATUS_TEXT: Partial<Record<SubscriptionStatus, string>> = {
  created: "Waiting for payment",
  authenticated: "Active",
  active: "Active",
  pending: "Payment pending: Razorpay is retrying your card",
  halted: "Payment failed: renew to keep Pro",
  cancelled: "Cancelled",
  completed: "Ended",
  expired: "Expired",
};

export function formatPrice(amount: number, currency: string) {
  const major = amount / 100;
  return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: major % 1 ? 2 : 0 }).format(major);
}

function priceOf(p: PlanInfo, interval: BillingInterval) {
  return p.prices.find((x) => x.interval === interval);
}

export function BillingPage({ onPlan }: { onPlan(p: PlanId): void }) {
  const [b, setB] = useState<BillingStatus | null>(null);
  const [interval, setInterval_] = useState<BillingInterval>("monthly");
  const [busy, setBusy] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const poll = useRef<number | undefined>(undefined);

  const load = async () => {
    try {
      const s = await window.notch.billing.status();
      setB(s);
      setLoadError(null);
      onPlan(s.plan);
      if (s.interval) setInterval_(s.interval);
      return s;
    } catch (err) {
      setLoadError((err as Error)?.message || "Couldn't load billing.");
      return null;
    }
  };

  useEffect(() => {
    void load();
    return () => window.clearInterval(poll.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // After checkout opens in the browser, watch for the webhook to activate the plan (up to 10 minutes).
  const watch = (from: PlanId, endsFrom?: number) => {
    setWaiting(true);
    window.clearInterval(poll.current);
    const started = Date.now();
    poll.current = window.setInterval(async () => {
      const s = await load();
      if (s && (s.status === "active" || s.status === "authenticated") && (s.plan !== from || (s.renewsAt ?? 0) > (endsFrom ?? Infinity))) {
        window.clearInterval(poll.current);
        setWaiting(false);
        toast(`You're on ${s.plans.find((p) => p.id === s.plan)?.name ?? s.plan}. Thank you!`);
      } else if (Date.now() - started > 10 * 60_000) {
        window.clearInterval(poll.current);
        setWaiting(false);
      }
    }, 5000);
  };

  const subscribe = async (plan: PlanId) => {
    if (!b) return;
    setBusy(plan);
    const r = await window.notch.billing.subscribe(interval).catch((err: Error) => ({ ok: false, error: err.message }));
    setBusy(null);
    if (!r.ok) return toast(("error" in r && r.error) || "Couldn't start checkout.", true);
    toast("Checkout opened in your browser");
    watch(b.plan, b.renewsAt ?? 0);
  };

  const cancel = async () => {
    if (!confirm("Cancel your subscription? You keep your plan until the end of the period you've paid for.")) return;
    setBusy("cancel");
    try {
      const s = await window.notch.billing.cancel();
      setB(s);
      onPlan(s.plan);
      if (s.error) toast(s.error, true);
      else toast("Subscription cancelled");
    } catch (err) {
      toast((err as Error)?.message || "Couldn't cancel.", true);
    }
    setBusy(null);
  };

  const contact = async (url: string) => {
    const ok = await window.notch.system.openExternal(url).catch(() => false);
    if (ok === false) {
      window.notch.system.writeClipboard(url.replace(/^mailto:/i, "").split("?")[0]);
      toast("Couldn't open it here, so the contact address was copied");
    }
  };

  const yearlySaving = (() => {
    const pro = b?.plans.find((p) => p.id === "pro");
    const m = pro && priceOf(pro, "monthly");
    const y = pro && priceOf(pro, "yearly");
    if (!m || !y || m.currency !== y.currency || !m.amount) return 0;
    return Math.round((1 - y.amount / (m.amount * 12)) * 100);
  })();
  const hasYearly = !!b?.plans.some((p) => priceOf(p, "yearly"));
  const current = b?.plans.find((p) => p.id === b.plan);
  const paid = b && b.plan !== "free";
  const renews = b?.renewsAt ? new Date(b.renewsAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : null;

  return (
    <div className="page wide">
      <PageHead title="Billing" sub="Your plan, payments and limits. Payments are handled securely by Razorpay.">
        <button className="btn" onClick={() => load().then((s) => s && toast("Billing refreshed"))}>
          <RefreshCw size={14} /> Refresh
        </button>
      </PageHead>

      {loadError && (
        <div className="notice bad">
          <TriangleAlert size={16} color="#ff6b6f" />
          <div>
            <b>Couldn't reach billing.</b> {loadError}
          </div>
        </div>
      )}
      {b && !b.configured && (
        <div className="notice">
          <TriangleAlert size={16} color="#ffd60a" />
          <div>
            <b>Purchases aren't switched on yet.</b> The NotchAI server doesn't have Razorpay configured, so plans can't be bought in the app right now. Everything in Free keeps working.
          </div>
        </div>
      )}
      {b?.error && b.configured && (
        <div className="notice bad">
          <TriangleAlert size={16} color="#ff6b6f" />
          <div>{b.error}</div>
        </div>
      )}

      {b && (
        <>
          <div className="s-group bill-current" style={{ marginTop: loadError || !b.configured || b.error ? 16 : 0 }}>
            <Tile tone={PLAN_STYLE[b.plan].tone} size={40}>
              {(() => {
                const I = PLAN_STYLE[b.plan].icon;
                return <I />;
              })()}
            </Tile>
            <div>
              <h3>{current?.name ?? b.plan} plan</h3>
              <p>
                {paid
                  ? [STATUS_TEXT[b.status] ?? b.status, b.mode === "prepaid" ? (b.interval === "yearly" ? "1-year pass" : "1-month pass") : b.interval === "yearly" ? "billed yearly" : b.interval === "monthly" ? "billed monthly" : "", renews ? (b.cancelAtPeriodEnd || b.status === "cancelled" ? `ends ${renews}` : `renews ${renews}`) : ""].filter(Boolean).join(" · ")
                  : "Free forever. Upgrade any time for higher limits."}
              </p>
            </div>
            <div className="row">
              {waiting && (
                <span className="status">
                  <RefreshCw size={13} className="spin" /> Waiting for payment…
                </span>
              )}
              {paid && b.status !== "cancelled" && !b.cancelAtPeriodEnd && b.configured && (
                <button className="btn danger sm" onClick={cancel} disabled={busy === "cancel"}>
                  {busy === "cancel" ? "Cancelling…" : "Cancel plan"}
                </button>
              )}
            </div>
          </div>

          <div className="bill-toolbar">
            <h2>Plans</h2>
            {hasYearly && (
              <div className="segmented">
                <button className={interval === "monthly" ? "on" : ""} onClick={() => setInterval_("monthly")}>
                  Monthly
                </button>
                <button className={interval === "yearly" ? "on" : ""} onClick={() => setInterval_("yearly")}>
                  Yearly{yearlySaving > 0 && <span className="save-badge">−{yearlySaving}%</span>}
                </button>
              </div>
            )}
          </div>

          <div className="plans">
            {b.plans.map((p) => {
              const st = PLAN_STYLE[p.id];
              const price = priceOf(p, interval) ?? p.prices[0];
              const isCurrent = p.id === b.plan;
              const I = st.icon;
              return (
                <article key={p.id} className={`plan ${p.id === "pro" ? "featured" : ""} ${isCurrent ? "current" : ""}`}>
                  <div className="plan-head">
                    <Tile tone={st.tone} size={26}>
                      <I />
                    </Tile>
                    <h3>{p.name}</h3>
                    {isCurrent ? <span className="plan-tag">Current</span> : p.id === "pro" ? <span className="plan-tag">Popular</span> : null}
                  </div>
                  <p className="plan-tagline">{p.tagline}</p>
                  <div className="plan-price">
                    {p.id === "free" ? (
                      <>
                        <b>{formatPrice(0, b.plans.find((x) => x.id === "pro")?.prices[0]?.currency ?? "USD")}</b>
                        <span>forever</span>
                      </>
                    ) : price ? (
                      <>
                        <b>{formatPrice(price.amount, price.currency)}</b>
                        <span>/ {price.interval === "yearly" ? "year" : "month"}</span>
                      </>
                    ) : p.id === "enterprise" ? (
                      <b style={{ fontSize: 20 }}>Custom</b>
                    ) : (
                      <span>Price shown when purchases are on</span>
                    )}
                  </div>
                  <ul>
                    {p.features.map((f) => (
                      <li key={f}>
                        <Check size={14} />
                        {f}
                      </li>
                    ))}
                  </ul>
                  {p.id === "free" ? (
                    <button className="btn" disabled>
                      {isCurrent ? "Your current plan" : "Included"}
                    </button>
                  ) : p.id === "enterprise" && !price ? (
                    <button className="btn" onClick={() => p.contact && contact(p.contact)} disabled={!p.contact || isCurrent}>
                      {isCurrent ? "Your current plan" : p.contact ? (
                        <>
                          Contact sales <ExternalLink size={13} />
                        </>
                      ) : (
                        "Contact sales"
                      )}
                    </button>
                  ) : (
                    <button
                      className={`btn ${p.id === "pro" ? "primary" : ""}`}
                      onClick={() => subscribe(p.id)}
                      disabled={!b.configured || !price || (!!paid && !(b.mode === "prepaid" && isCurrent)) || !!busy}
                    >
                      {isCurrent && b.mode !== "prepaid" ? "Your current plan" : busy === p.id ? "Opening checkout…" : (
                        <>
                          <CreditCard size={14} /> {isCurrent ? `Extend Pro by ${interval === "yearly" ? "a year" : "a month"}` : `Upgrade to ${p.name}`}
                        </>
                      )}
                    </button>
                  )}
                </article>
              );
            })}
          </div>
          <p className="bill-note">
            Checkout opens on Razorpay's secure page in your browser. NotchAI never sees your card or bank details. Your plan updates here automatically once the payment goes through.{" "}
            {b?.mode === "prepaid"
              ? "Pro is paid once for a month or a year and does not renew by itself. Buy again any time to add more time; it is added to the end of your current period."
              : "Subscriptions renew automatically and you can cancel any time; you keep your plan until the end of the paid period."}
          </p>

        </>
      )}
      {!b && !loadError && <div className="muted">Loading…</div>}
    </div>
  );
}
