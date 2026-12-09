/**
 * Central site configuration.
 *
 * Every external destination the site links to lives here. Leave a value as an
 * empty string until the real destination exists — the UI then shows an honest
 * "not available yet" dialog instead of a broken or invented link.
 */
export const SITE = {
  name: "NotchAI",
  tagline: "Your laptop just got a brain.",
  description:
    "NotchAI turns the space around your laptop's webcam into an AI-powered notch — a teleprompter, voice assistant and copilot that lives right beneath your camera. For Windows.",
  /** Public URL of the deployed site, used for Open Graph / canonical tags. */
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",

  /** Direct link to the Windows installer (.exe / .msix). */
  downloadUrl: process.env.NEXT_PUBLIC_DOWNLOAD_URL ?? "",
  /** Pro plan prices shown on the landing page, e.g. "₹499". Leave empty to show "price shown at checkout" (the real price comes from Razorpay). */
  pricing: {
    proMonthly: process.env.NEXT_PUBLIC_PRICE_PRO_MONTHLY ?? "",
    proYearly: process.env.NEXT_PUBLIC_PRICE_PRO_YEARLY ?? "",
  },
  /** Base URL of the NotchAI account API (no trailing slash). */
  apiUrl: (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, ""),
  /** Documentation site. */
  docsUrl: process.env.NEXT_PUBLIC_DOCS_URL ?? "",
  /** Contact address, used as a mailto: link. */
  contactEmail: process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? "",

  social: {
    x: process.env.NEXT_PUBLIC_SOCIAL_X ?? "",
    github: process.env.NEXT_PUBLIC_SOCIAL_GITHUB ?? "",
    linkedin: process.env.NEXT_PUBLIC_SOCIAL_LINKEDIN ?? "",
    youtube: process.env.NEXT_PUBLIC_SOCIAL_YOUTUBE ?? "",
  },

  requirements: ["Windows 10 (22H2) or Windows 11", "Laptop with a built-in webcam", "Microphone for voice features"],
} as const;

export type SocialKey = keyof typeof SITE.social;
