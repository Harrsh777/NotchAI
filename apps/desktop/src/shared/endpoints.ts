// Where the desktop app talks to. Overridable at runtime for development, e.g.
//   NOTCH_API_URL=http://127.0.0.1:8787 NOTCH_SITE_URL=http://localhost:3000 npm run dev
const env = typeof process !== "undefined" ? process.env : ({} as Record<string, string | undefined>);

export const API_URL = (env.NOTCH_API_URL ?? "https://mnn55mpb2ur33whvwebn44c4ly0btjbb.lambda-url.us-east-1.on.aws").replace(/\/+$/, "");
export const SITE_URL = (env.NOTCH_SITE_URL ?? "https://dn996arv8tsx3.cloudfront.net").replace(/\/+$/, "");
