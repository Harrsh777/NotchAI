"use client";

import Lenis from "lenis";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { gsap, ScrollTrigger } from "@/lib/gsap";
import { SITE, type SocialKey } from "@/lib/site";
import { Modal, type ModalKind } from "./Modal";

type Action = "download" | "signin" | "docs" | "contact" | `social:${SocialKey}`;

type Ctx = {
  open: (kind: ModalKind) => void;
  /** Resolve a site action to a real href, or null if it isn't configured yet. */
  hrefFor: (a: Action) => string | null;
  /** Run a site action: navigate if configured, otherwise open the honest fallback dialog. */
  run: (a: Action) => void;
  scrollTo: (target: string) => void;
};

const SiteCtx = createContext<Ctx | null>(null);
export const useSite = () => {
  const c = useContext(SiteCtx);
  if (!c) throw new Error("useSite must be used inside <Providers>");
  return c;
};

let lenisInstance: Lenis | null = null;

export function Providers({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [modal, setModal] = useState<ModalKind | null>(null);

  // Smooth scrolling (Lenis) driven by GSAP's ticker so ScrollTrigger stays in sync.
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    const lenis = new Lenis({ duration: 1.1, easing: (t) => 1 - Math.pow(1 - t, 4), smoothWheel: true });
    lenisInstance = lenis;
    lenis.on("scroll", ScrollTrigger.update);
    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    return () => {
      gsap.ticker.remove(tick);
      lenis.destroy();
      lenisInstance = null;
    };
  }, []);

  // Pause smooth scroll while a dialog is open.
  useEffect(() => {
    if (!lenisInstance) return;
    if (modal) lenisInstance.stop();
    else lenisInstance.start();
  }, [modal]);

  const hrefFor = useCallback((a: Action): string | null => {
    if (a === "download") return SITE.downloadUrl || null;
    if (a === "signin") return "/login";
    if (a === "docs") return SITE.docsUrl || "/docs";
    if (a === "contact") return SITE.contactEmail ? `mailto:${SITE.contactEmail}` : null;
    const key = a.split(":")[1] as SocialKey;
    return SITE.social[key] || null;
  }, []);

  const scrollTo = useCallback((target: string) => {
    const el = document.querySelector(target);
    if (!el) return;
    if (lenisInstance) lenisInstance.scrollTo(el as HTMLElement, { offset: -10, duration: 1.4 });
    else el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const run = useCallback(
    (a: Action) => {
      if (a === "download") {
        // The download dialog shows requirements and the real link when one is configured.
        setModal("download");
        return;
      }
      if (a === "signin") {
        router.push("/login");
        return;
      }
      const href = hrefFor(a);
      if (href) {
        window.open(href, href.startsWith("mailto:") ? "_self" : "_blank", "noopener,noreferrer");
        return;
      }
      setModal(a.startsWith("social:") ? "social" : (a as ModalKind));
    },
    [hrefFor, router]
  );

  const value = useMemo(() => ({ open: setModal, hrefFor, run, scrollTo }), [hrefFor, run, scrollTo]);

  return (
    <SiteCtx.Provider value={value}>
      {children}
      <Modal kind={modal} onClose={() => setModal(null)} />
    </SiteCtx.Provider>
  );
}
