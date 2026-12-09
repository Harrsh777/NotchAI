// Builds the marketing/account website (notchbot/) as a static export and publishes it to S3 + CloudFront.
// Run after `node infra/deploy.mjs` (which creates the hosting). Usage: node infra/deploy-site.mjs
import { execFileSync } from "node:child_process";

const REGION = process.env.NOTCH_AWS_REGION ?? "us-east-1";
const API_STACK = process.env.NOTCH_STACK ?? "notchai-prod";
const env = { ...process.env, AWS_REGION: REGION, AWS_DEFAULT_REGION: REGION, MSYS_NO_PATHCONV: "1" };
for (const k of ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"]) delete env[k];
const aws = (args) => execFileSync("aws", args, { env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const out = (stack, key) => aws(["cloudformation", "describe-stacks", "--stack-name", stack, "--query", `Stacks[0].Outputs[?OutputKey=='${key}'].OutputValue`, "--output", "text"]);

const apiUrl = out(API_STACK, "ApiUrl").replace(/\/+$/, "");
const siteUrl = (process.env.NOTCH_SITE_URL ?? out(`${API_STACK}-site`, "SiteUrl")).replace(/\/+$/, "");
const bucket = out(`${API_STACK}-site`, "BucketName");
const dist = out(`${API_STACK}-site`, "DistributionId");
// Default to the stable "latest" installer that infra/upload-installer.mjs publishes, so a new release never needs a site rebuild.
const downloadUrl = process.env.NOTCH_DOWNLOAD_URL ?? `${siteUrl}/downloads/NotchAI-Setup-latest.exe`;

console.log(`Building site -> ${siteUrl} (API ${apiUrl})`);
execFileSync("npm", ["run", "build"], {
  cwd: "notchbot",
  stdio: "inherit",
  shell: true,
  env: { ...process.env, NEXT_OUTPUT: "export", NEXT_PUBLIC_API_URL: apiUrl, NEXT_PUBLIC_SITE_URL: siteUrl, NEXT_PUBLIC_DOWNLOAD_URL: downloadUrl },
});

// Hashed assets are immutable; pages revalidate every time so a deploy is visible immediately.
aws(["s3", "sync", "notchbot/out", `s3://${bucket}`, "--delete", "--only-show-errors", "--exclude", "downloads/*", "--exclude", "*.html", "--cache-control", "public,max-age=31536000,immutable"]);
aws(["s3", "sync", "notchbot/out", `s3://${bucket}`, "--delete", "--only-show-errors", "--exclude", "*", "--exclude", "downloads/*", "--include", "*.html", "--cache-control", "no-cache", "--content-type", "text/html; charset=utf-8"]);
aws(["cloudfront", "create-invalidation", "--distribution-id", dist, "--paths", "/*", "--query", "Invalidation.Id", "--output", "text"]);
console.log("Site published:", siteUrl);
