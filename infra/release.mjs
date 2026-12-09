#!/usr/bin/env node
// One command to ship the newest NotchAI to AWS.
//   node infra/release.mjs              bump the patch version, build the installer, upload it, check the download
//   node infra/release.mjs --no-bump    keep the current version number
//   node infra/release.mjs --skip-build upload the newest installer already in apps/desktop/release
//   node infra/release.mjs --api        also deploy the backend (Lambda, Cognito, Google keys from .env.local)
//   node infra/release.mjs --site       also redeploy the website stack download link (infra/deploy-site.mjs)
// Credentials: the "deploy" AWS profile (override with AWS_PROFILE). Keys in your shell environment are ignored.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const args = new Set(process.argv.slice(2));
const REGION = process.env.NOTCH_AWS_REGION ?? "us-east-1";
const STACK = process.env.NOTCH_STACK ?? "notchai-prod";
const env = { ...process.env, AWS_PROFILE: process.env.AWS_PROFILE ?? "deploy", AWS_REGION: REGION, AWS_DEFAULT_REGION: REGION, AWS_MAX_ATTEMPTS: "10", AWS_RETRY_MODE: "adaptive", MSYS_NO_PATHCONV: "1" };
for (const k of ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"]) delete env[k];

const step = (t) => console.log(`\n=== ${t}`);
const run = (cmd, a, opts = {}) => {
  const r = spawnSync(cmd, a, { stdio: "inherit", shell: process.platform === "win32", env, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${a.join(" ")} failed`);
};
const aws = (a) => execFileSync("aws", a, { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

try {
  const pkgPath = resolve("apps/desktop/package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));

  step("Who am I in AWS");
  console.log(`account ${aws(["sts", "get-caller-identity", "--query", "Account", "--output", "text"])}, profile ${env.AWS_PROFILE}`);

  if (!args.has("--skip-build")) {
    if (!args.has("--no-bump")) {
      const [x, y, z] = pkg.version.split(".").map(Number);
      pkg.version = `${x}.${y}.${z + 1}`;
      writeFileSync(pkgPath, readFileSync(pkgPath, "utf8").replace(/"version":\s*"[^"]+"/, `"version": "${pkg.version}"`));
      console.log(`version -> ${pkg.version}`);
    }
    step("Typecheck");
    run("npm", ["run", "typecheck"]);
    step(`Build installer ${pkg.version}`);
    run("npm", ["run", "dist", "-w", "apps/desktop"]);
  }

  if (args.has("--api")) {
    step("Deploy backend");
    // Google and Razorpay keys live in .env.local (any letter case); pass them to the stack without printing them.
    const f = resolve(".env.local");
    if (existsSync(f)) {
      for (const line of readFileSync(f, "utf8").split(/\r?\n/)) {
        const m = /^\s*(google_client_id|google_client_secret|razorpay_key_id|razorpay_key_secret|razorpay_webhook_secret|notch_sales_contact)\s*=\s*"?([^"\r\n]*)"?\s*$/i.exec(line);
        if (m && m[2]) env[m[1].toUpperCase()] = m[2];
      }
    }
    run("node", ["infra/deploy.mjs"]);
  }

  step("Upload installer");
  let ok = false;
  for (let i = 1; i <= 5 && !ok; i++) {
    const r = spawnSync("node", ["infra/upload-installer.mjs"], { stdio: "inherit", env });
    ok = r.status === 0;
    if (!ok && i < 5) console.log(`\nUpload attempt ${i} failed (usually a dropped connection). Retrying in ${i * 5}s...`);
    if (!ok && i < 5) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, i * 5000);
  }
  if (!ok) throw new Error("Upload kept failing. Check your internet connection and run the script again.");

  if (args.has("--site")) {
    step("Deploy website download link");
    run("node", ["infra/deploy-site.mjs"]);
  }

  step("Verify the public download");
  const dir = resolve("apps/desktop/release");
  const ver = (f) => f.match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1, 4).map(Number) ?? [0, 0, 0];
  const newest = readdirSync(dir).filter((f) => /setup.*\.exe$/i.test(f)).sort((a, b) => { const x = ver(a), y = ver(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; }).pop();
  const local = statSync(join(dir, newest)).size;
  const site = aws(["cloudformation", "describe-stacks", "--stack-name", `${STACK}-site`, "--query", "Stacks[0].Outputs[?OutputKey=='SiteUrl'].OutputValue", "--output", "text"]).replace(/\/+$/, "");
  const res = await fetch(`${site}/downloads/NotchAI-Setup-latest.exe?check=${Date.now()}`, { method: "HEAD" });
  const remote = Number(res.headers.get("content-length"));
  if (res.ok && remote === local) console.log(`OK: ${newest} is live (${(local / 1048576).toFixed(1)} MB)\n${site}/downloads/NotchAI-Setup-latest.exe`);
  else {
    console.error(`MISMATCH: local ${local} bytes, live ${remote} bytes (HTTP ${res.status}). CloudFront may still be refreshing; run the script with --skip-build in a minute.`);
    process.exitCode = 1;
  }
} catch (e) {
  console.error(`\nRelease failed: ${e.message}`);
  process.exitCode = 1;
}
