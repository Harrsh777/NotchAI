"use client";

import Link from "next/link";
import { Check } from "lucide-react";
import { useState } from "react";
import { SITE } from "@/lib/site";
import { useSite } from "../Providers";

type Interval = "monthly" | "yearly";

// Daily limits mirror the server defaults (apps/server/src/config.ts): Pro is 5x Free, Enterprise 20x.
const PLANS = [
  {
    id: "free",
    name: "Free",
    tagline: "Everything NotchAI does, with daily limits.",
    features: [
      "Every tile, the dock, wallpapers, smart screen recording and the system monitor",
      "Mailbox: send email with attachments and see the emails that matter",
      "Shareable links, the morning hello and your pet",
      "Luma assistant: chat, voice and screen context",
      "Voice-follow teleprompter",
      "NotchDrop file tools on your PC",
      "30 AI chats and 1,500 NotchDrop AI requests a day",
      "Scripts, notes and settings synced to your account",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    tagline: "For daily use, long documents and long recordings.",
    features: [
      "Everything in Free",
      "5× the daily limits: 150 AI chats, 7,500 NotchDrop AI requests",
      "Room for long PDFs, meetings and videos",
      "Cancel any time; Pro stays on until the end of the paid period",
    ],
    highlight: true,
  },
  {
    id: "enterprise",
    name: "Enterprise",
    tagline: "For teams and organisations.",
    features: ["Everything in Pro", "20× the Free daily limits", "Volume licensing and invoicing", "Set up with our team"],
  },
] as const;

export function Pricing() {
  const { run } = useSite();
  const [interval, setInterval] = useState<Interval>("monthly");
  const price = interval === "monthly" ? SITE.pricing.proMonthly : SITE.pricing.proYearly;

  return (
    <section id="pricing" className="relative px-5 py-28 sm:py-40" aria-labelledby="price-title">
      <div className="mx-auto max-w-[1240px]">
        <div className="text-center">
          <p className="eyebrow">09 — Plans</p>
          <h2 id="price-title" className="display mt-4 text-[clamp(42px,6vw,92px)]">Start free.<br /><span className="text-chrome">Upgrade when you need more.</span></h2>
          <p className="mx-auto mt-6 max-w-[520px] text-[18px] leading-relaxed text-mute">Every feature is in every plan. Pro and Enterprise raise your daily AI limits.</p>

          <div className="mx-auto mt-8 inline-flex rounded-full border border-black/10 bg-white/70 p-1" role="group" aria-label="Billing interval">
            {(["monthly", "yearly"] as const).map((i) => (
              <button key={i} onClick={() => setInterval(i)} aria-pressed={interval === i} className={`rounded-full px-5 py-2 text-[14px] capitalize transition ${interval === i ? "bg-ink text-white" : "text-ink-2 hover:text-ink"}`}>
                {i}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-12 grid gap-4 lg:grid-cols-3">
          {PLANS.map((p) => (
            <article key={p.id} className={`card relative flex flex-col rounded-[28px] p-7 ${"highlight" in p && p.highlight ? "ring-2 ring-volt" : ""}`}>
              {"highlight" in p && p.highlight && <span className="chip absolute right-5 top-5 !py-0.5 text-[11px] font-medium text-volt">Most popular</span>}
              <h3 className="display text-[34px] leading-none">{p.name}</h3>
              <p className="mt-3 min-h-[44px] text-[14.5px] leading-relaxed text-mute">{p.tagline}</p>

              <p className="display mt-5 text-[44px] leading-none">
                {p.id === "free" && "Free"}
                {p.id === "pro" && (price || "Pro")}
                {p.id === "enterprise" && "Let’s talk"}
                {p.id === "pro" && price && <span className="ml-1 text-[15px] font-normal text-mute">/ {interval === "monthly" ? "month" : "year"}</span>}
              </p>
              {p.id === "pro" && !price && <p className="mt-1 text-[13px] text-mute">Price shown at checkout in the app.</p>}

              <ul className="mt-6 flex-1 space-y-3">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2.5 text-[14.5px] leading-snug text-ink-2">
                    <Check className="mt-0.5 size-4 flex-none text-volt" strokeWidth={2.2} /> {f}
                  </li>
                ))}
              </ul>

              <div className="mt-8">
                {p.id === "free" && <button onClick={() => run("download")} className="btn btn-volt h-12 w-full text-[15px]">Download for Windows</button>}
                {p.id === "pro" && <Link href="/signup" className="btn btn-volt h-12 w-full text-[15px]">Get Pro</Link>}
                {p.id === "enterprise" && <button onClick={() => run("contact")} className="btn btn-ghost h-12 w-full text-[15px]">Contact sales</button>}
              </div>
            </article>
          ))}
        </div>

        <p className="mx-auto mt-8 max-w-[640px] text-center text-[13.5px] leading-relaxed text-mute">
          Payments are handled by Razorpay (cards and UPI). Card details are only ever entered on Razorpay’s secure checkout, never in NotchAI. Sign in to the app and open Account → Plan to upgrade, or cancel any time.
        </p>
      </div>
    </section>
  );
}
