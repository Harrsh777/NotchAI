"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useSite } from "./Providers";
import { LogoMark } from "./ui/Icons";

export function Footer() {
  const { run, scrollTo, hrefFor } = useSite();

  const anchor = (href: string, label: string) => (
    <a
      href={href}
      onClick={(e) => {
        if (window.location.pathname !== "/") return; // let it navigate home from legal pages
        e.preventDefault();
        scrollTo(href.replace("/", ""));
      }}
      className="transition hover:text-ink"
    >
      {label}
    </a>
  );
  const action = (a: Parameters<typeof run>[0], label: string) => {
    const href = a === "download" ? null : hrefFor(a);
    return href ? (
      <a href={href} target={href.startsWith("mailto:") || href.startsWith("/") ? undefined : "_blank"} rel="noopener noreferrer" className="transition hover:text-ink">{label}</a>
    ) : (
      <button onClick={() => run(a)} className="text-left transition hover:text-ink">{label}</button>
    );
  };

  return (
    <footer className="relative overflow-hidden border-t border-black/5 bg-paper px-5 pt-16">
      <div className="mx-auto grid max-w-[1240px] gap-12 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <a href="/#top" className="inline-flex items-center gap-2.5" aria-label="NotchAI home">
            <LogoMark animated className="size-9" />
            <span className="display text-[24px]">NotchAI</span>
          </a>
          <p className="mt-4 max-w-[280px] text-[14px] leading-relaxed text-mute">Your laptop just got a brain. An AI companion that lives beneath your webcam — for Windows.</p>
        </div>
        <nav aria-label="Product" className="flex flex-col gap-3 text-[14px] text-mute">
          <p className="eyebrow mb-1">Product</p>
          {anchor("/#product", "Product")}
          {anchor("/#features", "Features")}
          {anchor("/#pricing", "Pricing")}
          {anchor("/#how-it-works", "How it works")}
          {action("download", "Download")}
        </nav>
        <nav aria-label="Resources" className="flex flex-col gap-3 text-[14px] text-mute">
          <p className="eyebrow mb-1">Resources</p>
          {action("docs", "Documentation")}
          {action("contact", "Contact")}
          <Link href="/privacy" className="transition hover:text-ink">Privacy Policy</Link>
          <Link href="/terms" className="transition hover:text-ink">Terms</Link>
        </nav>
        <nav aria-label="Social" className="flex flex-col gap-3 text-[14px] text-mute">
          <p className="eyebrow mb-1">Follow</p>
          {(["x", "youtube", "linkedin", "github"] as const).map((s) => {
            const label = { x: "X", youtube: "YouTube", linkedin: "LinkedIn", github: "GitHub" }[s];
            const href = hrefFor(`social:${s}`);
            const cls = "group inline-flex items-center gap-1 transition hover:text-ink";
            return href ? (
              <a key={s} href={href} target="_blank" rel="noopener noreferrer" className={cls}>{label}<ArrowUpRight size={13} className="opacity-0 transition group-hover:opacity-100" /></a>
            ) : (
              <button key={s} onClick={() => run(`social:${s}`)} className={cls}>{label}<ArrowUpRight size={13} className="opacity-0 transition group-hover:opacity-100" /></button>
            );
          })}
        </nav>
      </div>

      <div className="mx-auto mt-14 flex max-w-[1240px] flex-col justify-between gap-3 border-t border-black/5 py-6 text-[12.5px] text-mute sm:flex-row">
        <p>© {new Date().getFullYear()} NotchAI. All rights reserved.</p>
        <p>Made for Windows laptops with a webcam.</p>
      </div>

      {/* giant wordmark with a blinking "eye" */}
      <div aria-hidden className="pointer-events-none relative mx-auto -mb-[3.2vw] max-w-[1400px] select-none text-center">
        <p className="display bg-gradient-to-b from-[#cfcfca] to-[#fbfbf9] bg-clip-text text-[21vw] leading-[0.8] tracking-[-0.06em] text-transparent lg:text-[19vw]">NotchAI</p>
      </div>
    </footer>
  );
}
