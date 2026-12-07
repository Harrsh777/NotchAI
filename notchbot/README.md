# NotchAI — launch website

Next.js 15 · TypeScript · Tailwind CSS 4 · GSAP + ScrollTrigger · Framer Motion · Lenis · Lucide

```bash
npm install
npm run dev        # http://localhost:3000
npm run build && npm start
```

Static export (for any static host): `NEXT_OUTPUT=export npm run build` → `out/`

## Configure links (`.env.local`)

Every outside destination lives in `lib/site.ts`. Leave a value empty and the button opens an honest
"coming soon" dialog instead of a dead or made-up link.

```
NEXT_PUBLIC_SITE_URL=https://notchbot.example        # used for OG/canonical
NEXT_PUBLIC_DOWNLOAD_URL=                            # Windows installer (.exe/.msix)
NEXT_PUBLIC_API_URL=                                 # account API base, no trailing slash (used by /login, /signup, ...)
NEXT_PUBLIC_DOCS_URL=
NEXT_PUBLIC_CONTACT_EMAIL=
NEXT_PUBLIC_SOCIAL_X=
NEXT_PUBLIC_SOCIAL_GITHUB=
NEXT_PUBLIC_SOCIAL_LINKEDIN=
NEXT_PUBLIC_SOCIAL_YOUTUBE=
```

## Structure

```
app/                  layout (SEO/OG), page, /privacy, /terms, OG image, icon
components/
  Providers.tsx       Lenis smooth scroll ↔ GSAP ticker, site actions, dialog
  Laptop.tsx          CSS laptop + Windows desktop (fixed design size, scaled to fit)
  notch/Notch.tsx     The morphing notch: 8 states with live content
  sections/           Hero, Problem, States, Teleprompter, Assistant, Modes, Workflow, Privacy, FinalCTA
  ui/                 Magnetic buttons, rAF waveform (no re-renders), icons
lib/site.ts           ← all URLs / config
```

## Notes

- `prefers-reduced-motion`: Lenis, pins and scrubs are disabled; content shows in its final state.
- Pinned scenes (Problem, States, Modes) use `gsap.matchMedia` and clean up on unmount.
- Demos are simulated (mic, speaker, AI answers) and labelled as such on the page.
- Privacy and Terms pages are honest placeholders — replace with reviewed legal text before launch.
