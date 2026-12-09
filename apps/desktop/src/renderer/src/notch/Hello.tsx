import { useMemo } from "react";

/** The morning greeting: "hello" writes itself, then a line for the day. Clicking it dismisses it. */

function firstName(email: string) {
  const w = (email.split("@")[0] ?? "").replace(/[^a-zA-Z]+/g, " ").trim().split(" ")[0] ?? "";
  return w.length >= 2 ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : "";
}

export function Hello({ email, onDone }: { email: string; onDone: () => void }) {
  const name = useMemo(() => firstName(email), [email]);
  const h = new Date().getHours();
  const part = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  const date = new Date().toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long" });
  return (
    <div className="nx hello" role="status" onClick={onDone}>
      <svg className="hello-ink" viewBox="0 0 320 90" aria-label="hello">
        <defs>
          <linearGradient id="hello-g" x1="0" x2="1">
            <stop offset="0" stopColor="#ff9a56" />
            <stop offset=".5" stopColor="#ff5e8a" />
            <stop offset="1" stopColor="#8b7bff" />
          </linearGradient>
        </defs>
        <text x="160" y="66" textAnchor="middle" className="hello-word">
          hello
        </text>
      </svg>
      <div className="hello-sub">
        <b>
          {part}
          {name ? `, ${name}` : ""}
        </b>
        <span>{date}</span>
      </div>
    </div>
  );
}
