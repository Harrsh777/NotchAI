"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpRight, Check, Download, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { SITE } from "@/lib/site";
import { WindowsMark } from "./ui/Icons";

export type ModalKind = "download" | "docs" | "contact" | "social";

const COPY: Record<Exclude<ModalKind, "download">, { title: string; body: string }> = {
  docs: {
    title: "Docs are being written",
    body: "Setup guides, keyboard shortcuts and privacy settings will be documented here alongside the public release.",
  },
  contact: {
    title: "Say hello soon",
    body: "A contact channel is being set up. Check back shortly — we read everything.",
  },
  social: {
    title: "Socials coming soon",
    body: "Our channels go live with the launch. Follow along then for demos and release notes.",
  },
};

export function Modal({ kind, onClose }: { kind: ModalKind | null; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!kind) return;
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [kind, onClose]);

  return (
    <AnimatePresence>
      {kind && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-end justify-center p-3 sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
        >
          <button aria-label="Close dialog" className="absolute inset-0 bg-ink/30 backdrop-blur-[6px]" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
            className="card relative w-full max-w-[440px] overflow-hidden rounded-[28px] p-7"
            initial={{ y: 40, scale: 0.96, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: 24, scale: 0.98, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
          >
            <div className="dots pointer-events-none absolute inset-0 opacity-40 [mask-image:linear-gradient(to_bottom,black,transparent_60%)]" />
            <button
              ref={closeRef}
              onClick={onClose}
              aria-label="Close"
              className="absolute right-4 top-4 grid size-9 place-items-center rounded-full text-mute transition hover:bg-black/5 hover:text-ink"
            >
              <X size={18} />
            </button>

            {/* mini notch motif */}
            <div className="relative mx-auto mb-6 flex h-9 w-36 items-center justify-center rounded-b-[18px] rounded-t-md notch-shell notch-glow">
              <span className="cam-lens size-2.5 rounded-full" />
            </div>

            {kind === "download" ? <DownloadBody /> : (
              <div className="relative text-center">
                <h2 id="modal-title" className="display text-[34px]">{COPY[kind].title}</h2>
                <p className="mt-3 text-[15px] leading-relaxed text-mute">{COPY[kind].body}</p>
                <button onClick={onClose} className="btn btn-primary mt-6 h-11 px-6 text-sm">Got it</button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function DownloadBody() {
  const ready = Boolean(SITE.downloadUrl);
  return (
    <div className="relative">
      <div className="text-center">
        <span className="chip"><WindowsMark className="size-3.5" /> Windows 10 &amp; 11</span>
        <h2 id="modal-title" className="display mt-4 text-[36px]">
          {ready ? "Get NotchAI" : "Almost here."}
        </h2>
        <p className="mt-3 text-[15px] leading-relaxed text-mute">
          {ready
            ? "Free to download. Install, grant only the permissions you want, and your notch is ready."
            : "The public Windows build is being finalised. The download button appears right here the moment it’s live."}
        </p>
      </div>
      <ul className="mt-6 space-y-2.5 rounded-2xl border border-black/5 bg-canvas/70 p-4 text-sm">
        {SITE.requirements.map((r) => (
          <li key={r} className="flex items-center gap-2.5 text-ink-2">
            <span className="grid size-5 place-items-center rounded-full bg-volt/10 text-volt"><Check size={12} strokeWidth={3} /></span>
            {r}
          </li>
        ))}
      </ul>
      {ready ? (
        <a href={SITE.downloadUrl} className="btn btn-volt mt-6 h-12 w-full text-[15px]" rel="noopener">
          <Download size={18} /> Download for Windows
        </a>
      ) : null}
      {ready ? (
        <p className="mt-3 text-center text-xs leading-relaxed text-mute">
          Beta build. It isn’t code-signed yet, so Windows may show “Windows protected your PC”. Click <b>More info</b>, then <b>Run anyway</b>.
        </p>
      ) : (
        <div className="mt-6 flex flex-col gap-2">
          <button disabled className="btn btn-primary h-12 w-full cursor-not-allowed text-[15px] opacity-50">
            <Download size={18} /> Download — coming soon
          </button>
          {SITE.contactEmail && (
            <a href={`mailto:${SITE.contactEmail}?subject=Notify%20me%20when%20NotchAI%20launches`} className="btn btn-ghost h-11 w-full text-sm">
              Email me at launch <ArrowUpRight size={16} />
            </a>
          )}
        </div>
      )}
    </div>
  );
}
