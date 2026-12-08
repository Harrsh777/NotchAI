#!/usr/bin/env node
// Uploads the desktop installer to S3 for distribution
// Usage: node infra/upload-installer.mjs

import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";

const REGION = process.env.NOTCH_AWS_REGION ?? "us-east-1";
const API_STACK = process.env.NOTCH_STACK ?? "notchai-prod";
const env = { ...process.env, AWS_REGION: REGION, AWS_DEFAULT_REGION: REGION };

const aws = (args) => {
  try {
    return execFileSync("aws", args, { env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
  } catch (err) {
    console.error("AWS CLI error:", err.message);
    throw err;
  }
};

const out = (stack, key) => {
  try {
    return aws(["cloudformation", "describe-stacks", "--stack-name", stack, "--query", `Stacks[0].Outputs[?OutputKey=='${key}'].OutputValue`, "--output", "text"]);
  } catch (err) {
    console.error(`Failed to get ${key} from stack ${stack}`);
    throw err;
  }
};

// Find installer
const installerPath = resolve("apps/desktop/release");
const installerFiles = execFileSync("find", [installerPath, "-maxdepth", "1", "-name", "*.exe"], { encoding: "utf8" })
  .trim()
  .split("\n")
  .filter(Boolean);

if (installerFiles.length === 0) {
  console.error("❌ No installer found in apps/desktop/release/");
  console.error("Run: npm run dist -w apps/desktop");
  process.exit(1);
}

const installerFile = installerFiles[0];
const fileName = installerFile.split(/[/\\]/).pop();
const fileSize = (statSync(installerFile).size / (1024 * 1024)).toFixed(2);

console.log(`📦 Found installer: ${fileName} (${fileSize} MB)`);

// Get bucket name
let bucket;
try {
  bucket = out(`${API_STACK}-site`, "BucketName");
  console.log(`☁️  Target bucket: ${bucket}`);
} catch (err) {
  console.error("\n❌ Could not find S3 bucket.");
  console.error("Make sure the infrastructure is deployed:");
  console.error("  node infra/deploy.mjs");
  console.error("\nOr set the bucket name manually:");
  console.error("  NOTCH_BUCKET=your-bucket-name node infra/upload-installer.mjs");
  process.exit(1);
}

// Upload to S3
const s3Path = `s3://${bucket}/downloads/${fileName}`;
console.log(`\n⬆️  Uploading to ${s3Path}...`);

try {
  aws([
    "s3",
    "cp",
    installerFile,
    s3Path,
    "--content-type",
    "application/x-msdownload",
    "--metadata",
    `version=${fileName.match(/[\d.]+/)?.[0] || "0.1.0"}`,
    "--acl",
    "public-read",
  ]);

  const url = `https://${bucket}.s3.${REGION}.amazonaws.com/downloads/${fileName}`;

  console.log("\n✅ Upload complete!");
  console.log(`\n📥 Download URL: ${url}`);
  console.log(`\nUpdate your website with this URL in:`);
  console.log(`  - notchbot/ (download button)`);
  console.log(`  - Set NEXT_PUBLIC_DOWNLOAD_URL=${url}`);
  console.log(`\nThen redeploy the website:`);
  console.log(`  node infra/deploy-site.mjs`);
} catch (err) {
  console.error("\n❌ Upload failed");
  console.error("Check AWS credentials and S3 permissions");
  process.exit(1);
}
