"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef } from "react";
import { LogoMark } from "@/components/ui/Icons";

/** Centered account card. When `title` changes (a new screen), focus moves to the heading. */
export function AuthCard({
  title,
  subtitle,
  children,
  footer,
  focusHeading = false,
}: {
  title: string;
  subtitle?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  focusHeading?: boolean;
}) {
  const reduce = useReducedMotion();
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusHeading) h.current?.focus({ preventScroll: true });
  }, [title, focusHeading]);

  return (
    <main className="relative flex min-h-[100svh] items-start justify-center px-4 pb-24 pt-32 sm:items-center sm:pt-28">
      <div className="dots dots-fade pointer-events-none absolute inset-0 -z-10" />
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
        className="card relative w-full max-w-[440px] rounded-[28px] p-6 sm:p-8"
      >
        <LogoMark className="mx-auto size-10" />
        <h1 ref={h} tabIndex={-1} className="display mt-5 text-center text-[32px] leading-[1] outline-none sm:text-[36px]">
          {title}
        </h1>
        {subtitle && <div className="mt-3 text-center text-[15px] leading-relaxed text-mute">{subtitle}</div>}
        {children && <div className="mt-6">{children}</div>}
        {footer && <div className="mt-6 text-center text-[14px] text-mute">{footer}</div>}
      </motion.div>
    </main>
  );
}
