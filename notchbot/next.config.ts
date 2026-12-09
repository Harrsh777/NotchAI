import type { NextConfig } from "next";

// Security headers, applied by Vercel (or any Next.js host). Not available in a static export (NEXT_OUTPUT=export).
const api = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
const csp = [
  "default-src 'self'",
  // Razorpay Standard Checkout (the /checkout page) loads its script and opens its payment window in a frame.
  "script-src 'self' 'unsafe-inline' https://checkout.razorpay.com" + (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""),
  "frame-src https://api.razorpay.com https://checkout.razorpay.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.razorpay.com",
  "font-src 'self' data:",
  `connect-src 'self' ${api} https://api.razorpay.com https://lumberjack.razorpay.com https://checkout.razorpay.com${process.env.NODE_ENV === "development" ? " ws:" : ""}`.trim(),
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https://api.razorpay.com",
  "object-src 'none'",
].join("; ");

const headers = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const isExport = process.env.NEXT_OUTPUT === "export";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Set NEXT_OUTPUT=export to produce a static build in /out (used for the S3/CloudFront fallback).
  ...(isExport ? { output: "export" as const, images: { unoptimized: true } } : { headers: async () => [{ source: "/:path*", headers }] }),
};

export default nextConfig;
