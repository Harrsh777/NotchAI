// Central configuration.
// - Local dev: values come from .env.local.
// - AWS Lambda: no long-lived secrets. Bedrock, Transcribe, Cognito and DynamoDB use the function's IAM role.

if (!process.env.AWS_BEARER_TOKEN_BEDROCK && process.env.BEDROCK_API_KEY) {
  process.env.AWS_BEARER_TOKEN_BEDROCK = process.env.BEDROCK_API_KEY;
}

const env = process.env;
export const isLambda = !!env.AWS_LAMBDA_FUNCTION_NAME;

export const config = {
  port: Number(env.NOTCH_SERVER_PORT ?? 8787),
  host: env.NOTCH_SERVER_HOST ?? "127.0.0.1",
  /** Local development only: accepts "Bearer dev" as a fixed test user. Ignored on Lambda. */
  devAuth: !isLambda && env.NOTCH_DEV_AUTH === "1",
  /** Public URL of the website (verification and reset links point here). */
  siteUrl: (env.SITE_URL ?? "http://localhost:3000").replace(/\/+$/, ""),

  cognito: {
    region: env.COGNITO_REGION ?? env.AWS_REGION ?? "us-east-1",
    userPoolId: env.COGNITO_USER_POOL_ID ?? "",
    clientId: env.COGNITO_CLIENT_ID ?? "",
  },

  tables: {
    /** Per-user data (profile, scripts, notes, conversations, settings), partitioned by user id. */
    data: env.DATA_TABLE ?? "",
    /** Append-only audit trail. */
    audit: env.AUDIT_TABLE ?? "",
    /** Rate-limit counters and one-time app sign-in codes (TTL-expired). */
    state: env.RATE_LIMIT_TABLE ?? "",
    /** NotchShare: files, links and the token index (DynamoDB). Empty = in-memory (local development and tests). */
    share: env.SHARE_TABLE ?? "",
    /** NotchMail: connected accounts (encrypted tokens), send history, idempotency keys, OAuth state. */
    mail: env.MAIL_TABLE ?? "",
  },

  /** NotchShare: private S3 bucket for file contents; the public pages and links are served by this API. */
  share: {
    bucket: env.SHARE_BUCKET ?? "",
    region: env.SHARE_REGION ?? env.AWS_REGION ?? "us-east-1",
    /** Public origin for share links and OAuth callbacks (custom domain). Empty = the origin the request arrived on. */
    publicUrl: (env.PUBLIC_BASE_URL ?? "").replace(/\/+$/, ""),
    maxFileBytes: Number(env.SHARE_MAX_FILE_BYTES ?? 500 * 1024 * 1024),
    maxTextBytes: 1024 * 1024,
    /** Active (not deleted) storage per user. */
    userQuotaBytes: Number(env.SHARE_USER_QUOTA_BYTES ?? 2 * 1024 * 1024 * 1024),
    maxActiveShares: Number(env.SHARE_MAX_ACTIVE ?? 500),
    /** What the Free plan gets of the above (Pro gets them in full; Enterprise 4x the storage). */
    freeMaxFileBytes: Number(env.SHARE_FREE_MAX_FILE_BYTES ?? 100 * 1024 * 1024),
    freeQuotaBytes: Number(env.SHARE_FREE_QUOTA_BYTES ?? 1024 * 1024 * 1024),
    freeMaxActiveShares: Number(env.SHARE_FREE_MAX_ACTIVE ?? 50),
    /** Bytes served through a user's links per UTC day (paid plans multiply it). Protects against runaway bandwidth. */
    dailyEgressBytes: Number(env.SHARE_DAILY_EGRESS_BYTES ?? 5 * 1024 * 1024 * 1024),
    /** Lifetime of storage URLs behind a download, and behind an inline preview / media player. */
    downloadUrlSeconds: 60,
    previewUrlSeconds: 900,
    /** How long an expired share's file is kept (so the owner can extend it) before deletion. */
    expiredGraceHours: Number(env.SHARE_EXPIRED_GRACE_HOURS ?? 24),
    /** An upload that was never completed is abandoned after this many hours. */
    pendingHours: 24,
  },

  /** Vault: end-to-end encrypted storage. The server only ever holds ciphertext plus a KMS-sealed per-account secret ("pepper"). */
  vault: {
    freeQuotaBytes: Number(env.VAULT_FREE_QUOTA_BYTES ?? 100 * 1024 * 1024),
    proQuotaBytes: Number(env.VAULT_PRO_QUOTA_BYTES ?? 1024 * 1024 * 1024),
    enterpriseQuotaBytes: Number(env.VAULT_ENTERPRISE_QUOTA_BYTES ?? 4 * 1024 * 1024 * 1024),
    maxItems: 5000,
    /** How long a signed upload URL works. */
    uploadSeconds: 900,
    downloadSeconds: 300,
    /** A started upload that never completed is dropped after this long. */
    pendingMs: 24 * 3600_000,
  },

  /** NotchMail: OAuth clients and token encryption. Without client ids the provider is reported as not configured. */
  mail: {
    google: { clientId: env.GOOGLE_CLIENT_ID ?? "", clientSecret: env.GOOGLE_CLIENT_SECRET ?? "" },
    microsoft: { clientId: env.MS_CLIENT_ID ?? "", clientSecret: env.MS_CLIENT_SECRET ?? "", tenant: env.MS_TENANT ?? "common" },
    /** KMS key for refresh tokens (production). Local development may use MAIL_TOKEN_KEY (base64, 32 bytes). */
    kmsKeyId: env.MAIL_KMS_KEY_ID ?? "",
    localKey: env.MAIL_TOKEN_KEY ?? "",
    stagingPrefix: "mail-staging/",
    maxAccounts: 5,
  },

  bedrock: {
    region: env.BEDROCK_REGION ?? env.AWS_REGION ?? "us-east-1",
    models: [env.BEDROCK_MODEL_ID ?? "mistral.mistral-large-3-675b-instruct", env.BEDROCK_FALLBACK_MODEL_ID, env.BEDROCK_FALLBACK_2_MODEL_ID].filter(
      (m): m is string => !!m,
    ),
    /** Tried first when a request includes a screenshot. */
    visionModel: env.BEDROCK_VISION_MODEL_ID ?? "us.anthropic.claude-sonnet-5-5",
    maxTokens: Number(env.BEDROCK_MAX_TOKENS ?? 1024),
    /** Upper bound for NotchDrop document tasks (summaries, translations). */
    taskMaxTokens: Number(env.BEDROCK_TASK_MAX_TOKENS ?? 6000),
  },

  transcribe: {
    region: env.VOICE_AWS_REGION ?? env.AWS_REGION ?? "us-east-1",
    accessKeyId: env.VOICE_AWS_ACCESS_KEY_ID,
    secretAccessKey: env.VOICE_AWS_SECRET_ACCESS_KEY,
    sessionToken: env.VOICE_AWS_SESSION_TOKEN,
  },

  /** Razorpay subscriptions. Billing is "configured" once the keys and at least one Pro plan id are set. */
  billing: {
    keyId: env.RAZORPAY_KEY_ID ?? "",
    keySecret: env.RAZORPAY_KEY_SECRET ?? "",
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET ?? "",
    proMonthlyPlanId: env.RAZORPAY_PRO_MONTHLY_PLAN_ID ?? "",
    proYearlyPlanId: env.RAZORPAY_PRO_YEARLY_PLAN_ID ?? "",
    /**
     * One-off Pro purchases through Razorpay Standard Checkout (orders), used whenever no subscription plan ids are
     * configured. A purchase buys a fixed period of Pro; it does not renew by itself. Prices are in minor units (cents).
     */
    currency: (env.PRO_CURRENCY ?? "USD").toUpperCase(),
    priceMonthly: Number(env.PRO_PRICE_MONTHLY_CENTS ?? 900),
    priceYearly: Number(env.PRO_PRICE_YEARLY_CENTS ?? 9000),
    /** Enterprise "Contact sales" link (mailto: or https:). Omitted from the plan list when empty. */
    salesContact: env.NOTCH_SALES_CONTACT ?? "",
    /** Limit multipliers for paid plans (chat, NotchDrop tasks, voice). */
    proMultiplier: Number(env.PRO_LIMIT_MULTIPLIER ?? 5),
    enterpriseMultiplier: Number(env.ENTERPRISE_LIMIT_MULTIPLIER ?? 20),
    /** Days a "pending" (failed renewal, retrying) subscription keeps paid limits. */
    graceDays: Number(env.BILLING_GRACE_DAYS ?? 3),
  },

  /**
   * Who may open the admin dashboard: Cognito user ids (subs), comma separated in ADMIN_SUBS. Anyone not listed gets
   * "not found" from every /v1/admin route. Defaults to the owner account listed below; set the variable to change it.
   */
  adminSubs: new Set((env.ADMIN_SUBS ?? "e4c87478-7031-70fc-98b8-ad90fe21524c").split(",").map((x) => x.trim()).filter(Boolean)),

  /** Accounts exempt from rate limits (Cognito subs, comma separated in UNLIMITED_SUBS). */
  unlimitedSubs: new Set((env.UNLIMITED_SUBS ?? "e4c87478-7031-70fc-98b8-ad90fe21524c").split(",").map((x) => x.trim()).filter(Boolean)),

  /** [per minute, per day] */
  limits: {
    chat: [Number(env.CHAT_PER_MINUTE ?? 10), Number(env.CHAT_PER_DAY ?? 30)],
    voice: [Number(env.VOICE_PER_MINUTE ?? 20), Number(env.VOICE_PER_DAY ?? 600)],
    task: [Number(env.TASK_PER_MINUTE ?? 40), Number(env.TASK_PER_DAY ?? 1500)],
    sync: [60, 3000],
    login: [10, 200],
    signup: [5, 40],
    mail: [5, 30], // anything that sends an email (resend, forgot)
    token: [20, 300],
    billing: [5, 30],
    vaultapi: [90, 3000], // vault reads and uploads
    vaultkey: [Number(env.VAULT_KEY_PER_MINUTE ?? 10), Number(env.VAULT_KEY_PER_DAY ?? 300)], // pepper requests: the brake on guessing a PIN with a stolen session (10 million PINs at 300 a day)
    shareapi: [30, 600], // owner actions (create, update, list)
    sharecreate: [10, 100], // new links per user
    sharereport: [3, 20], // abuse reports per visitor
    sharepub: [120, 6000], // public page views, per visitor
    sharemiss: [20, 300], // unknown tokens, per visitor (enumeration guard)
    sharepw: [6, 40], // password attempts, per visitor and link
    mailapi: [30, 600],
    mailsend: [10, 150],
    mailconn: [10, 60],
    billingverify: [10, 60], // checkout confirmations, per visitor
    adminlogin: [5, 30], // admin sign-ins, per visitor and per email
    admin: [30, 600], // admin dashboard reads
  } as Record<string, [number, number]>,
};
