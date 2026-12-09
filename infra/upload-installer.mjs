#!/usr/bin/env node
// Uploads the NEWEST desktop installer to S3 (served through CloudFront) for distribution.
// Usage: node infra/upload-installer.mjs
//
// It publishes two objects under /downloads/:
//   NotchAI-Setup-<version>.exe  immutable, kept for rollbacks
//   NotchAI-Setup-latest.exe     the stable link the website uses (never cached)
// so shipping a new version never requires rebuilding the website.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const REGION = process.env.NOTCH_AWS_REGION ?? "us-east-1";
const API_STACK = process.env.NOTCH_STACK ?? "notchai-prod";
const env = { ...process.env, AWS_REGION: REGION, AWS_DEFAULT_REGION: REGION, MSYS_NO_PATHCONV: "1" };

const aws = (args) => execFileSync("aws", args, { env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const out = (stack, key) => aws(["cloudformation", "describe-stacks", "--stack-name", stack, "--query", `Stacks[0].Outputs[?OutputKey=='${key}'].OutputValue`, "--output", "text"]);

// Find the NEWEST installer (highest version), not just the first file in the folder.
const dir = resolve("apps/desktop/release");
const verOf = (f) => f.match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1, 4).map(Number) ?? [0, 0, 0];
const cmp = (a, b) => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
};
const files = existsSync(dir) ? readdirSync(dir).filter((f) => /setup.*\.exe$/i.test(f)).sort((x, y) => cmp(verOf(x), verOf(y))) : [];
if (!files.length) {
  console.error("No installer found in apps/desktop/release/. Run: npm run dist -w apps/desktop");
  process.exit(1);
}
const newest = files[files.length - 1];
const installerFile = join(dir, newest);
const version = verOf(newest).join(".");
const fileName = `NotchAI-Setup-${version}.exe`; // "NotchAI Setup 0.2.1.exe" -> URL-friendly
const LATEST = "NotchAI-Setup-latest.exe";
console.log(`Found installer: ${newest} (${(statSync(installerFile).size / 1048576).toFixed(1)} MB) -> ${fileName}`);

let bucket;
try {
  bucket = process.env.NOTCH_BUCKET ?? out(`${API_STACK}-site`, "BucketName");
  console.log(`Target bucket: ${bucket}`);
} catch {
  console.error("Could not find the S3 bucket. Deploy the infrastructure (node infra/deploy.mjs) or set NOTCH_BUCKET.");
  process.exit(1);
}

const put = (key, cacheControl) =>
  aws(["s3", "cp", installerFile, `s3://${bucket}/downloads/${key}`, "--content-type", "application/vnd.microsoft.portable-executable", "--cache-control", cacheControl, "--metadata", `version=${version}`]);

try {
  console.log(`Uploading ${fileName} and ${LATEST} ...`);
  put(fileName, "public,max-age=31536000,immutable");
  // "latest" is a server-side copy of the file just uploaded, so the 200+ MB only travels once.
  aws(["s3", "cp", `s3://${bucket}/downloads/${fileName}`, `s3://${bucket}/downloads/${LATEST}`, "--metadata-directive", "REPLACE", "--content-type", "application/vnd.microsoft.portable-executable", "--cache-control", "no-cache", "--metadata", `version=${version}`]);

  // Auto-update feed: latest.yml names the installer above and carries its checksum, so the installed apps
  // can find, verify and download it. Uploaded last, so nobody is pointed at a file that isn't there yet.
  const yml = join(dir, "latest.yml");
  const blockmap = `${installerFile}.blockmap`;
  let feed = false;
  if (existsSync(yml) && readFileSync(yml, "utf8").split("\n").some((l) => l.trim() === `version: ${version}`)) {
    if (existsSync(blockmap)) aws(["s3", "cp", blockmap, `s3://${bucket}/downloads/${fileName}.blockmap`, "--content-type", "application/octet-stream", "--cache-control", "public,max-age=31536000,immutable"]);
    aws(["s3", "cp", yml, `s3://${bucket}/downloads/latest.yml`, "--content-type", "text/yaml", "--cache-control", "no-cache"]);
    feed = true;
    console.log(`Update feed published: latest.yml -> ${version}`);
  } else {
    console.warn(`latest.yml for ${version} not found in ${dir}. Installed apps will NOT be offered this version. Rebuild with: npm run dist -w apps/desktop`);
  }

  let site = "";
  try {
    // The site is served through CloudFront: drop any cached copy of the "latest" file.
    aws(["cloudfront", "create-invalidation", "--distribution-id", out(`${API_STACK}-site`, "DistributionId"), "--paths", `/downloads/${LATEST}`, ...(feed ? ["/downloads/latest.yml"] : []), "--query", "Invalidation.Id", "--output", "text"]);
    site = out(`${API_STACK}-site`, "SiteUrl").replace(/\/+$/, "");
  } catch {
    console.warn("Could not invalidate CloudFront; the stable link may serve a stale file for a while.");
  }

  console.log("\nUpload complete.");
  console.log(`Stable download URL: ${site ? `${site}/downloads/${LATEST}` : `https://<site>/${"downloads/" + LATEST}`}`);
  console.log(`Versioned copy:      ${site ? `${site}/downloads/${fileName}` : fileName}`);
  console.log("The website links to the stable URL by default (see infra/deploy-site.mjs), so redeploy the site once to switch over.");
} catch {
  console.error("\nUpload failed. Check your AWS credentials (aws sso login) and S3 permissions.");
  process.exit(1);
}
