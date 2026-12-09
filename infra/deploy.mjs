// Deploys NotchAI to AWS: the website hosting stack (S3 + CloudFront) and the backend stack
// (Cognito, DynamoDB, Lambda). Idempotent: run again to ship new code. Uses your default AWS credentials.
//   NOTCH_SITE_URL   use this origin for email links instead of the CloudFront URL (custom domain)
//   NOTCH_ALARM_EMAIL subscribe an address to alarm emails
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Pick up the deploy settings from .env.local at the repo root (names in any letter case). Real environment
// variables win. Only the names below are read; the file is never printed or uploaded as a whole.
const DEPLOY_VARS = ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "RAZORPAY_PRO_MONTHLY_PLAN_ID", "RAZORPAY_PRO_YEARLY_PLAN_ID", "NOTCH_SALES_CONTACT", "NOTCH_PUBLIC_BASE_URL", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "MS_CLIENT_ID", "MS_CLIENT_SECRET", "SHARE_MAX_FILE_MB", "SHARE_USER_QUOTA_MB", "NOTCH_ALARM_EMAIL", "NOTCH_SITE_URL"];
const envFile = join(dirname(fileURLToPath(import.meta.url)), "..", ".env.local");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(String.fromCharCode(10))) {
    const m = /^\s*([A-Za-z0-9_]+)\s*=\s*"?([^"\r]*?)"?\s*$/.exec(line);
    const name = m && DEPLOY_VARS.find((v) => v === m[1].toUpperCase());
    if (name && m[2] && !process.env[name]) process.env[name] = m[2];
  }
}

const REGION = process.env.NOTCH_AWS_REGION ?? "us-east-1";
const API_STACK = process.env.NOTCH_STACK ?? "notchai-prod";
const SITE_STACK = `${API_STACK}-site`;
const env = { ...process.env, AWS_REGION: REGION, AWS_DEFAULT_REGION: REGION, MSYS_NO_PATHCONV: "1" };
for (const k of ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"]) delete env[k];

const aws = (args, opts = {}) => {
  try {
    return execFileSync("aws", args, { env, encoding: "utf8", stdio: ["ignore", "pipe", opts.quiet ? "ignore" : "inherit"] }).trim();
  } catch (e) {
    if (opts.allowFail) return null;
    throw e;
  }
};
const output = (stack, key) =>
  aws(["cloudformation", "describe-stacks", "--stack-name", stack, "--query", `Stacks[0].Outputs[?OutputKey=='${key}'].OutputValue`, "--output", "text"], { allowFail: true, quiet: true });
const deploy = (stack, template, params) =>
  aws(["cloudformation", "deploy", "--stack-name", stack, "--template-file", template, "--capabilities", "CAPABILITY_IAM", "--no-fail-on-empty-changeset", "--parameter-overrides", ...params]);

const account = aws(["sts", "get-caller-identity", "--query", "Account", "--output", "text"]);
const bucket = `notchai-deploy-${account}-${REGION}`;
console.log(`Deploying to ${REGION} as account ${account}`);

// 1. Code bucket (private, encrypted).
if (aws(["s3api", "head-bucket", "--bucket", bucket], { allowFail: true, quiet: true }) === null) {
  aws(["s3api", "create-bucket", "--bucket", bucket, ...(REGION === "us-east-1" ? [] : ["--create-bucket-configuration", `LocationConstraint=${REGION}`])]);
  aws(["s3api", "put-public-access-block", "--bucket", bucket, "--public-access-block-configuration", "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true"]);
  aws(["s3api", "put-bucket-encryption", "--bucket", bucket, "--server-side-encryption-configuration", '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}']);
}

// 2. Bundle + upload the API.
if (!process.env.NOTCH_SKIP_BUNDLE) execFileSync("npm", ["run", "bundle", "-w", "apps/server"], { stdio: "inherit", shell: true });
const zip = "apps/server/dist-lambda.zip";
if (!existsSync(zip)) throw new Error("missing " + zip);
const key = `api-${Date.now()}.zip`;
aws(["s3", "cp", zip, `s3://${bucket}/${key}`, "--only-show-errors"]);

// 3. Website hosting (needs the API origin for its CSP; reuse the existing function URL, or a placeholder on the very first run).
const existingApi = output(API_STACK, "ApiUrl");
const apiOrigin = (existingApi ?? "https://placeholder.lambda-url.us-east-1.on.aws").replace(/\/+$/, "");
deploy(SITE_STACK, "infra/site.yaml", [`ApiOrigin=${apiOrigin}`]);
const siteUrl = (process.env.NOTCH_SITE_URL ?? output(SITE_STACK, "SiteUrl")).replace(/\/+$/, "");

// 4. Backend.
// Billing: only values that are set are passed, so a deploy without them keeps what the stack already has.
const BILLING_PARAMS = {
  RazorpayKeyId: "RAZORPAY_KEY_ID",
  RazorpayKeySecret: "RAZORPAY_KEY_SECRET",
  RazorpayWebhookSecret: "RAZORPAY_WEBHOOK_SECRET",
  RazorpayProMonthlyPlanId: "RAZORPAY_PRO_MONTHLY_PLAN_ID",
  RazorpayProYearlyPlanId: "RAZORPAY_PRO_YEARLY_PLAN_ID",
  SalesContact: "NOTCH_SALES_CONTACT",
  // NotchShare / NotchMail
  PublicBaseUrl: "NOTCH_PUBLIC_BASE_URL",
  GoogleClientId: "GOOGLE_CLIENT_ID",
  GoogleClientSecret: "GOOGLE_CLIENT_SECRET",
  MicrosoftClientId: "MS_CLIENT_ID",
  MicrosoftClientSecret: "MS_CLIENT_SECRET",
  ShareMaxFileMb: "SHARE_MAX_FILE_MB",
  ShareUserQuotaMb: "SHARE_USER_QUOTA_MB",
};
const billingParams = Object.entries(BILLING_PARAMS).flatMap(([param, name]) => (process.env[name] ? [`${param}=${process.env[name]}`] : []));
deploy(API_STACK, "infra/template.yaml", [`CodeBucket=${bucket}`, `CodeKey=${key}`, `SiteUrl=${siteUrl}`, `AlarmEmail=${process.env.NOTCH_ALARM_EMAIL ?? ""}`, ...billingParams]);
const apiUrl = output(API_STACK, "ApiUrl").replace(/\/+$/, "");
// First run: the site stack was created with a placeholder CSP origin; point it at the real API.
if (apiUrl !== apiOrigin) deploy(SITE_STACK, "infra/site.yaml", [`ApiOrigin=${apiUrl}`]);

console.log(JSON.stringify({ apiUrl, siteUrl, userPoolId: output(API_STACK, "UserPoolId"), clientId: output(API_STACK, "UserPoolClientId"), siteBucket: output(SITE_STACK, "BucketName"), distributionId: output(SITE_STACK, "DistributionId") }, null, 2));
