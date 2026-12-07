import type { SVGProps } from "react";

/** Generic four-pane window glyph used as a "for Windows" compatibility hint. */
export function WindowsMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden {...props}>
      <rect x="1" y="1" width="6.4" height="6.4" rx="1" />
      <rect x="8.6" y="1" width="6.4" height="6.4" rx="1" />
      <rect x="1" y="8.6" width="6.4" height="6.4" rx="1" />
      <rect x="8.6" y="8.6" width="6.4" height="6.4" rx="1" />
    </svg>
  );
}

/** NotchAI mark: a notch silhouette with a living "eye" (the webcam). */
export function LogoMark({ animated = false, className = "" }: { animated?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect x="1" y="1" width="30" height="30" rx="9" fill="#0b0b0c" />
      <path d="M7 9h18v3.2a6.8 6.8 0 0 1-6.8 6.8h-4.4A6.8 6.8 0 0 1 7 12.2V9Z" fill="#fbfbf9" />
      <circle cx="16" cy="12.5" r="2.4" fill="#2b59ff">
        {animated && <animate attributeName="r" values="2.4;2.4;0.4;2.4;2.4" keyTimes="0;0.9;0.94;0.98;1" dur="4s" repeatCount="indefinite" />}
      </circle>
      <rect x="10" y="23" width="12" height="2" rx="1" fill="#fbfbf9" opacity=".35" />
    </svg>
  );
}
