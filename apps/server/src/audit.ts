import { PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { randomBytes } from "node:crypto";
import { config } from "./config.js";
import { doc } from "./db.js";
import { hashId } from "./security.js";

/**
 * Append-only audit trail. Records who did what, when and from where. It never records passwords, tokens,
 * prompts, answers, notes or any other content. Retained for 400 days (DynamoDB TTL).
 */

export type AuditEvent =
  | "signup" | "signup_confirmed" | "confirm_failed" | "resend_confirmation"
  | "login" | "login_failed" | "login_unverified" | "app_authorized" | "app_token_issued" | "app_token_failed"
  | "token_refresh_failed" | "logout"
  | "password_reset_requested" | "password_reset" | "password_reset_failed"
  | "chat" | "task" | "voice_session" | "sync_push" | "sync_pull" | "data_deleted" | "account_deleted" | "account_delete_failed"
  | "billing_subscribe" | "billing_cancel" | "billing_webhook" | "billing_paid" | "billing_payment_failed"
  | "share_created" | "share_viewed" | "share_downloaded" | "share_password_failed" | "share_updated" | "share_revoked" | "share_deleted" | "share_cleanup" | "share_reported" | "share_held"
  | "vault_created" | "vault_key" | "vault_deleted" | "vault_cleanup"
  | "mail_connected" | "mail_disconnected" | "mail_sent" | "mail_failed"
  | "admin_login" | "admin_login_failed" | "admin_view" | "admin_denied"
  | "rate_limited" | "unauthorized";

export interface AuditInput {
  event: AuditEvent;
  ip: string;
  ua?: string;
  sub?: string;
  email?: string;
  ok?: boolean;
  detail?: Record<string, string | number | boolean | undefined>;
}

const RETENTION_SECONDS = 400 * 86_400;

export async function audit(a: AuditInput): Promise<void> {
  const now = new Date();
  const owner = a.sub ? `U#${a.sub}` : a.email ? `E#${hashId(a.email)}` : `IP#${hashId(a.ip)}`;
  const item = {
    pk: owner,
    sk: `${now.toISOString()}#${randomBytes(3).toString("hex")}`,
    gsi1pk: `D#${now.toISOString().slice(0, 10)}`,
    event: a.event,
    ok: a.ok ?? true,
    ip: a.ip,
    ua: a.ua?.slice(0, 200),
    detail: a.detail,
    expiresAt: Math.floor(now.getTime() / 1000) + RETENTION_SECONDS,
  };
  // One structured log line per event as well (CloudWatch), with no sensitive fields.
  console.log(JSON.stringify({ audit: a.event, ok: item.ok, owner: owner.slice(0, 2), ...a.detail }));
  if (!config.tables.audit) return;
  try {
    await doc.send(new PutCommand({ TableName: config.tables.audit, Item: { ...item, gsi1sk: item.sk } }));
  } catch (err) {
    console.error(JSON.stringify({ route: "audit", error: (err as Error).name }));
  }
}

/** A user's own recent security activity, newest first. */
export async function listAudit(sub: string, limit = 50) {
  if (!config.tables.audit) return [];
  const out = await doc.send(
    new QueryCommand({
      TableName: config.tables.audit,
      KeyConditionExpression: "pk = :pk",
      ExpressionAttributeValues: { ":pk": `U#${sub}` },
      ScanIndexForward: false,
      Limit: Math.min(limit, 100),
    }),
  );
  return (out.Items ?? []).map((i) => ({ at: String(i.sk).split("#")[0], event: i.event, ok: i.ok, ip: i.ip, ua: i.ua, detail: i.detail }));
}
