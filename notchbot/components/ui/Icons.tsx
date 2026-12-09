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
export function LogoMark({ className = "" }: { animated?: boolean; className?: string }) {
  // The NotchAI app icon (public/logo.png).
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/logo.png" alt="" aria-hidden className={`${className} object-contain`} draggable={false} />;
}
