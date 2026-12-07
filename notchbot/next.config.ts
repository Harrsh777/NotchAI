import type { NextConfig } from "next";

// Security headers, applied by Vercel (or any Next.js host). Not available in a static export (NEXT_OUTPUT=export).
const api = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'" + (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""),
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' ${api}${process.env.NODE_ENV === "development" ? " ws:" : ""}`.trim(),
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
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
