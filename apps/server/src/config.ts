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
  },

  bedrock: {
    region: env.BEDROCK_REGION ?? env.AWS_REGION ?? "us-east-1",
    models: [env.BEDROCK_MODEL_ID ?? "mistral.mistral-large-3-675b-instruct", env.BEDROCK_FALLBACK_MODEL_ID, env.BEDROCK_FALLBACK_2_MODEL_ID].filter(
      (m): m is string => !!m,
    ),
    maxTokens: Number(env.BEDROCK_MAX_TOKENS ?? 1024),
  },

  transcribe: {
    region: env.VOICE_AWS_REGION ?? env.AWS_REGION ?? "us-east-1",
    accessKeyId: env.VOICE_AWS_ACCESS_KEY_ID,
    secretAccessKey: env.VOICE_AWS_SECRET_ACCESS_KEY,
    sessionToken: env.VOICE_AWS_SESSION_TOKEN,
  },

  /** [per minute, per day] */
  limits: {
    chat: [Number(env.CHAT_PER_MINUTE ?? 20), Number(env.CHAT_PER_DAY ?? 400)],
    voice: [Number(env.VOICE_PER_MINUTE ?? 20), Number(env.VOICE_PER_DAY ?? 600)],
    sync: [60, 3000],
    login: [10, 200],
    signup: [5, 40],
    mail: [5, 30], // anything that sends an email (resend, forgot)
    token: [20, 300],
  } as Record<string, [number, number]>,
};
