"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/auth";
import { AuthCard } from "@/components/auth/AuthCard";
import { ActionButton, linkCls } from "@/components/auth/Fields";

/**
 * Razorpay Standard Checkout for NotchAI Pro. The app creates the order on the server and opens this page with
 * the order id and the PUBLIC key id in the URL fragment (never sent to a server). After a payment Razorpay hands
 * back a signature; the server checks it, confirms the order with Razorpay and only then turns Pro on.
 * The Razorpay key secret never reaches this page.
 */

declare global {
  interface Window {
    Razorpay?: new (o: Record<string, unknown>) => { open(): void; on(ev: string, cb: (r: { error?: { description?: string } }) => void): void };
  }
}

interface Params {
  order: string;
  key: string;
  amount: number;
  currency: string;
  interval: "monthly" | "yearly";
}

function parse(hash: string): Params | null {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const order = p.get("order") ?? "";
  const key = p.get("key") ?? "";
  const amount = Number(p.get("amount"));
  const currency = p.get("currency") ?? "";
  const interval = p.get("interval");
  if (!/^order_[A-Za-z0-9]{6,40}$/.test(order) || !/^rzp_(test|live)_[A-Za-z0-9]{6,40}$/.test(key)) return null;
  if (!Number.isInteger(amount) || amount < 100 || !/^[A-Z]{3}$/.test(currency) || (interval !== "monthly" && interval !== "yearly")) return null;
  return { order, key, amount, currency, interval };
}

const money = (minor: number, c: string) => new Intl.NumberFormat(undefined, { style: "currency", currency: c, maximumFractionDigits: minor % 100 ? 2 : 0 }).format(minor / 100);

function loadScript(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => resolve(!!window.Razorpay);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

type Phase = "ready" | "opening" | "verifying" | "paid" | "failed";

export function CheckoutClient() {
  const [params, setParams] = useState<Params | null | undefined>(undefined);
  const [phase, setPhase] = useState<Phase>("ready");
  const [message, setMessage] = useState<string | null>(null);
  const opened = useRef(false);

  useEffect(() => {
    setParams(parse(window.location.hash));
  }, []);

  const pay = useCallback(
    async (p: Params) => {
      setMessage(null);
      setPhase("opening");
      if (!(await loadScript()) || !window.Razorpay) {
        setPhase("failed");
        return setMessage("Couldn't load Razorpay. Check your connection and try again.");
      }
      const rzp = new window.Razorpay({
        key: p.key,
        order_id: p.order,
        amount: p.amount,
        currency: p.currency,
        name: "NotchAI",
        description: p.interval === "yearly" ? "NotchAI Pro, 1 year" : "NotchAI Pro, 1 month",
        theme: { color: "#2b59ff" },
        handler: async (res: { razorpay_payment_id?: string; razorpay_order_id?: string; razorpay_signature?: string }) => {
          setPhase("verifying");
          const r = await api<{ ok: true }>("/v1/billing/verify", { razorpay_payment_id: res.razorpay_payment_id, razorpay_order_id: res.razorpay_order_id, razorpay_signature: res.razorpay_signature });
          if (r.ok) setPhase("paid");
          else {
            setPhase("failed");
            setMessage(`${r.error} If you were charged, don't pay again: your plan will switch on shortly, or contact support with your payment id ${res.razorpay_payment_id ?? ""}.`);
          }
        },
        modal: {
          ondismiss: () => {
            setPhase((cur) => (cur === "opening" ? "ready" : cur));
            setMessage((m) => m ?? "Checkout was closed. You haven't been charged.");
          },
        },
      });
      rzp.on("payment.failed", (r) => {
        setPhase("ready");
        setMessage(r.error?.description ? `Payment failed: ${r.error.description}` : "The payment failed. You haven't been charged. Try again.");
      });
      rzp.open();
    },
    [],
  );

  // Open the payment window straight away once, when arriving from the app.
  useEffect(() => {
    if (params && !opened.current) {
      opened.current = true;
      void pay(params);
    }
  }, [params, pay]);

  if (params === undefined) return <AuthCard title="Checkout" />;
  if (params === null) {
    return (
      <AuthCard focusHeading title="This checkout link isn't valid" subtitle="Open NotchAI, go to Billing and choose Upgrade to start again.">
        <Link href="/" className="btn btn-ghost h-12 w-full text-[15px]">Back to NotchAI</Link>
      </AuthCard>
    );
  }
  if (phase === "paid") {
    return (
      <AuthCard focusHeading title="You're on Pro" subtitle="Payment received. Go back to NotchAI: your plan updates within a few seconds.">
        <Link href="/" className="btn btn-ghost h-12 w-full text-[15px]">Back to NotchAI</Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard
      focusHeading
      title="NotchAI Pro"
      subtitle={`${params.interval === "yearly" ? "1 year" : "1 month"} · ${money(params.amount, params.currency)}`}
      footer={<span className="text-[13px] text-mute">Payments are handled by Razorpay. NotchAI never sees your card details. <Link href="/terms" className={linkCls}>Terms</Link></span>}
    >
      <div className="space-y-3">
        {message && (
          <p role="alert" className="text-center text-[14px] text-mute">
            {message}
          </p>
        )}
        <ActionButton variant="primary" loading={phase === "opening" || phase === "verifying"} onClick={() => void pay(params)}>
          {phase === "verifying" ? "Confirming your payment…" : `Pay ${money(params.amount, params.currency)}`}
        </ActionButton>
      </div>
    </AuthCard>
  );
}
