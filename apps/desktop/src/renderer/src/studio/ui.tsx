import { useEffect, useState, type ReactNode } from "react";

/** Small confirmation toast at the bottom of the Studio window. */
export function toast(text: string, bad = false) {
  window.dispatchEvent(new CustomEvent("studio-toast", { detail: { text, bad } }));
}

export function Toaster() {
  const [t, setT] = useState<{ text: string; bad: boolean; n: number } | null>(null);
  useEffect(() => {
    let timer: number | undefined;
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ text: string; bad: boolean }>).detail;
      setT((prev) => ({ ...d, n: (prev?.n ?? 0) + 1 }));
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setT(null), 2600);
    };
    window.addEventListener("studio-toast", on);
    return () => {
      window.removeEventListener("studio-toast", on);
      window.clearTimeout(timer);
    };
  }, []);
  if (!t) return null;
  return (
    <div key={t.n} className={`toast ${t.bad ? "bad" : ""}`} role="status">
      {t.text}
    </div>
  );
}

/**
 * Studio building blocks in the style of macOS System Settings: white glyphs on colourful rounded tiles,
 * grouped rows with hairline separators.
 */

export type Tone = "blue" | "indigo" | "purple" | "pink" | "red" | "orange" | "yellow" | "green" | "teal" | "mint" | "gray" | "graphite";

export function Tile({ tone, children, size = 22 }: { tone: Tone; children: ReactNode; size?: number }) {
  return (
    <span className={`tile tone-${tone}`} style={{ width: size, height: size, borderRadius: Math.round(size * 0.27) }} aria-hidden>
      {children}
    </span>
  );
}

/** A titled group of setting rows (replaces the old card). */
export function Card({ icon, title, tone = "gray", children, id }: { icon: ReactNode; title: string; tone?: Tone; children: ReactNode; id?: string }) {
  return (
    <section className="s-section" id={id}>
      <h2 className="s-section-title">
        <Tile tone={tone} size={20}>
          {icon}
        </Tile>
        {title}
      </h2>
      <div className="s-group">{children}</div>
    </section>
  );
}

export function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="setting-row">
      <div className="setting-label">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

export function Toggle({ on, onChange }: { on: boolean; onChange(v: boolean): void }) {
  return <button role="switch" aria-checked={on} className={`toggle ${on ? "on" : ""}`} onClick={() => onChange(!on)} />;
}

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="s-page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p className="s-sub">{sub}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </header>
  );
}

export function initials(email: string) {
  const name = email.split("@")[0].replace(/[._-]+/g, " ").trim();
  const parts = name.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? parts[0]?.[1] ?? "")).toUpperCase() || "?";
}
