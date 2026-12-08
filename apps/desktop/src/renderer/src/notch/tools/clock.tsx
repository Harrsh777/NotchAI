import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import type { ToolDef } from "../kit";

function ClockFace() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // Only runs while the face is on screen (the home grid is mounted).
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = now.getSeconds();
  const m = now.getMinutes() + s / 60;
  const h = (now.getHours() % 12) + m / 60;
  return (
    <div className="clock-f">
      <svg viewBox="0 0 100 100" role="img" aria-label={now.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" })}>
        <circle cx="50" cy="50" r="47" fill="rgba(255,255,255,.03)" stroke="rgba(255,255,255,.08)" />
        {Array.from({ length: 12 }, (_, i) => (
          <line key={i} x1="50" y1={i % 3 ? 9 : 7} x2="50" y2={i % 3 ? 13 : 15} stroke={i % 3 ? "rgba(255,255,255,.3)" : "#fff"} strokeWidth={i % 3 ? 1.5 : 2.2} strokeLinecap="round" transform={`rotate(${i * 30} 50 50)`} />
        ))}
        <line x1="50" y1="50" x2="50" y2="28" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" transform={`rotate(${h * 30} 50 50)`} />
        <line x1="50" y1="50" x2="50" y2="17" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" transform={`rotate(${m * 6} 50 50)`} />
        <line x1="50" y1="58" x2="50" y2="14" style={{ stroke: "var(--accent)" }} strokeWidth="1.2" strokeLinecap="round" transform={`rotate(${s * 6} 50 50)`} />
        <circle cx="50" cy="50" r="2.6" style={{ fill: "var(--accent)" }} />
      </svg>
      <span>{now.toLocaleDateString("en", { weekday: "short", day: "numeric", month: "short" })}</span>
    </div>
  );
}

export const tool: ToolDef = {
  key: "clock",
  name: "Clock",
  icon: Clock,
  span: "b",
  Face: ClockFace,
};
