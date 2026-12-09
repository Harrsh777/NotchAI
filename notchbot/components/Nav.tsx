"use client";

import Link from "next/link";
import { AnimatePresence, motion, useScroll, useSpring } from "framer-motion";
import { Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useSite } from "./Providers";
import { LogoMark, WindowsMark } from "./ui/Icons";
import { Magnetic } from "./ui/Magnetic";

const LINKS = [
  { label: "Product", href: "/#product" },
  { label: "Features", href: "/#features" },
  { label: "How it works", href: "/#how-it-works" },
  { label: "Pricing", href: "/#pricing" },
  { label: "Docs", href: "/docs" },
  { label: "Download", href: "/#download" },
];

export function Nav() {
  const { run, scrollTo } = useSite();
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 200, damping: 30, mass: 0.3 });
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  const go = (e: React.MouseEvent, href: string) => {
    setOpen(false);
    if (window.location.pathname !== "/") return; // navigate home from sub-pages
    e.preventDefault();
    scrollTo(href.replace(/^\//, ""));
  };

  return (
    <>
      {/* scroll progress */}
      <motion.div aria-hidden className="fixed inset-x-0 top-0 z-[60] h-[2px] origin-left bg-gradient-to-r from-volt via-[#3f8cff] to-sky" style={{ scaleX: progress }} />

      <header data-intro="nav" className="fixed inset-x-0 top-3 z-50 px-3 sm:top-4 sm:px-5">
        <nav
          aria-label="Primary"
          className={`mx-auto flex h-14 max-w-[1180px] items-center justify-between rounded-full pl-4 pr-2 transition-all duration-500 ${
            scrolled ? "glass" : "border border-transparent bg-transparent"
          }`}
        >
          <a href="/#top" onClick={(e) => go(e, "/#top")} className="flex items-center gap-2.5" aria-label="NotchAI home">
            <LogoMark animated className="size-8" />
            <span className="display text-[21px] tracking-[-0.04em]">NotchAI</span>
          </a>

          <ul className="hidden items-center gap-1 md:flex">
            {LINKS.map((l) => (
              <li key={l.href}>
                <a href={l.href} onClick={(e) => go(e, l.href)} className="rounded-full px-3.5 py-2 text-[14px] text-ink-2 transition hover:bg-black/5 hover:text-ink">
                  {l.label}
                </a>
              </li>
            ))}
          </ul>

          <div className="flex items-center gap-1.5">
            <Link href="/login" className="hidden rounded-full px-3.5 py-2 text-[14px] text-ink-2 transition hover:bg-black/5 sm:block">
              Sign in
            </Link>
            <Link href="/signup" className="btn btn-ghost hidden h-10 px-4 text-[13.5px] lg:inline-flex">
              Create account
            </Link>
            <div className="hidden sm:block">
              <Magnetic>
                <button onClick={() => run("download")} className="btn btn-primary h-10 px-4 text-[13.5px]">
                  <WindowsMark className="size-3.5" /> Download for Windows
                </button>
              </Magnetic>
            </div>
            <button onClick={() => setOpen((v) => !v)} className="grid size-10 place-items-center rounded-full md:hidden" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open}>
              {open ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </nav>

        <AnimatePresence>
          {open && (
            <motion.div
              initial={{ opacity: 0, y: -10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ type: "spring", stiffness: 400, damping: 32 }}
              className="glass mx-auto mt-2 max-w-[1180px] rounded-3xl p-3 md:hidden"
            >
              {LINKS.map((l) => (
                <a key={l.href} href={l.href} onClick={(e) => go(e, l.href)} className="block rounded-2xl px-4 py-3 text-[17px] font-medium hover:bg-black/5">
                  {l.label}
                </a>
              ))}
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Link href="/login" onClick={() => setOpen(false)} className="btn btn-ghost h-12 text-sm">Sign in</Link>
                <button onClick={() => { setOpen(false); run("download"); }} className="btn btn-primary h-12 text-sm"><WindowsMark className="size-3.5" /> Download</button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>
    </>
  );
}
