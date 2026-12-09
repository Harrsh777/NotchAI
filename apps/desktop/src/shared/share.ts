// NotchShare (links) and NotchMail (email): types shared by the main process, the preload bridge and the UI,
// plus the small pure helpers both sides use.

export type Expiry = "1h" | "24h" | "7d" | "30d" | "never";

export const EXPIRY_CHOICES: { value: Expiry; label: string }[] = [
  { value: "1h", label: "1 hour" },
  { value: "24h", label: "24 hours" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "never", label: "Never" },
];

export interface ShareOptions {
  /** "Can download" vs. "view only". */
  allowDownload: boolean;
  expires: Expiry;
  password?: string;
  maxDownloads?: number;
  /** Shown as the page title instead of the file name. */
  title?: string;
}

export type ShareStatus = "pending" | "active" | "expired" | "revoked" | "deleted" | "limit" | "held";

export interface ShareItem {
  id: string;
  name: string;
  title: string | null;
  kind: "file" | "text";
  mime: string;
  size: number;
  preview: "image" | "pdf" | "audio" | "video" | "text" | null;
  status: ShareStatus;
  allowDownload: boolean;
  hasPassword: boolean;
  expiresAt: number | null;
  maxDownloads: number | null;
  downloadCount: number;
  viewCount: number;
  createdAt: number;
  lastAccessAt: number | null;
  /** The public link, when this PC still has it. (The server keeps only a hash; use "Get a new link" otherwise.) */
  url: string | null;
}

export interface ShareCreateRequest {
  fileIds?: string[];
  text?: string;
  /** Name for dropped text, or for a multi-file bundle. */
  name?: string;
  options: ShareOptions;
}

export interface ShareProgress {
  stage: "preparing" | "uploading" | "finalizing";
  text: string;
  /** 0..100, only when measurable. */
  percent?: number;
}

export type ShareOutcome = { ok: true; share: ShareItem; url: string } | { ok: false; error: string; signIn?: boolean };

export type SharePreview = { kind: "image"; dataUrl: string } | { kind: "text"; text: string } | { kind: "opened" } | { kind: "none"; reason: string };

// ---------- mail ----------

export type MailProvider = "google" | "microsoft";

export interface MailAccount {
  id: string;
  provider: MailProvider;
  email: string;
  status: "ok" | "reauth";
  isDefault: boolean;
  connectedAt: number;
  lastUsedAt: number | null;
}

export interface MailInfo {
  accounts: MailAccount[];
  /** Whether this NotchAI server has OAuth set up for each provider. */
  providers: Record<MailProvider, boolean>;
  limits: { google: number; microsoft: number; perFile: number; maxAttachments: number; maxRecipients: number; maxAccounts?: number };
}

export type MailConnectEvent =
  | { state: string; status: "pending" }
  | { state: string; status: "done"; account?: MailAccount }
  | { state: string; status: "error" | "expired" | "cancelled"; error: string };

export type MailErrorCode = "auth_expired" | "invalid_recipient" | "attachment_too_large" | "permission_denied" | "rate_limited" | "provider_unavailable" | "failed" | "offline" | "sign_in";

export interface MailSendRequest {
  accountId: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  text: string;
  format: "text" | "html";
  /** Registered NotchDrop file ids. */
  fileIds: string[];
  /** One per user click on Send: the server refuses to send the same id twice. */
  requestId: string;
}

export type MailOutcome =
  | { ok: true; provider: MailProvider; from: string; providerMessageId: string; duplicate: boolean; note: string }
  | { ok: false; code: MailErrorCode; error: string };

export interface MailSendProgress {
  stage: "attachments" | "sending";
  text: string;
  percent?: number;
}

export interface MailHistoryItem {
  id: string;
  at: number;
  to: string[];
  recipientCount: number;
  from: string;
  provider: MailProvider;
  subject: string;
  attachments: { name: string; size: number }[];
  status: "submitted" | "failed";
  providerMessageId: string | null;
  error: string | null;
}

export type MailAssistAction = "compose" | "professional" | "shorter" | "friendlier" | "grammar" | "translate";

export interface MailDraftText {
  subject: string;
  body: string;
}

// ---------- pure helpers ----------

const EMAIL_RE = /^[^\s@<>(),;:"[\]\\]+@[^\s@<>(),;:"[\]\\]+\.[^\s@<>(),;:"[\]\\.]{2,}$/;
export const isEmail = (s: string) => s.length <= 254 && EMAIL_RE.test(s);

/** Splits what a person typed ("a@x.com, b@y.com; c@z.com") into addresses, reporting the ones that aren't valid. */
export function parseAddresses(raw: string): { valid: string[]; invalid: string[] } {
  const parts = raw
    .split(/[\s,;]+/)
    .map((p) => p.trim().replace(/^<|>$/g, ""))
    .filter(Boolean);
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const p of parts) (isEmail(p) ? valid : invalid).push(p);
  return { valid: [...new Set(valid.map((v) => v.toLowerCase()))], invalid };
}

export function formatSize(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

const stem = (name: string) => name.replace(/\.[^.]+$/, "");

/** A subject line suggested from the file name(s): "Invoice-March_2024.pdf" → "Invoice March 2024". */
export function suggestSubject(names: string[]): string {
  if (!names.length) return "";
  const clean = (n: string) =>
    stem(n)
      .replace(/[_\-.]+/g, " ")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/\s+/g, " ")
      .trim();
  if (names.length === 1) return clean(names[0]).slice(0, 120) || names[0];
  return `${clean(names[0]).slice(0, 80)} and ${names.length - 1} more file${names.length === 2 ? "" : "s"}`;
}

const BLOCKED = new Set(["exe", "msi", "bat", "cmd", "com", "scr", "pif", "vbs", "vbe", "js", "jse", "wsf", "wsh", "ps1", "jar", "lnk", "reg", "dll", "hta", "cpl", "msc", "sh", "apk", "app", "dmg", "iso"]);
const RISKY = new Set(["docm", "xlsm", "pptm", "dotm", "xlsb", "html", "htm", "svg", "chm", "7z", "rar", "zipx"]);
const extOf = (n: string) => (/\.([A-Za-z0-9]{1,8})$/.exec(n)?.[1] ?? "").toLowerCase();

export type AttachmentRisk = { level: "blocked" | "warn"; text: string } | null;

/** Mail providers refuse programs; macro documents, web pages and exotic archives are commonly flagged. */
export function attachmentRisk(name: string): AttachmentRisk {
  const e = extOf(name);
  if (BLOCKED.has(e)) return { level: "blocked", text: `.${e} files are blocked by Gmail and Outlook.` };
  if (RISKY.has(e)) return { level: "warn", text: `.${e} files are often flagged as unsafe by mail providers and may be blocked or quarantined.` };
  return null;
}

/** "Subject: …\n\nbody" as produced by the AI email tasks. */
export function parseDraft(raw: string, fallbackSubject = ""): MailDraftText {
  const text = raw.replace(/^\s*```[a-z]*\s*\n?|\n?```\s*$/gi, "").replace(/\r\n/g, "\n").trim();
  const m = /^\s*subject\s*:\s*(.*?)\s*(?:\n+|$)([\s\S]*)$/i.exec(text);
  if (!m) return { subject: fallbackSubject, body: text };
  return { subject: m[1].replace(/^["“]|["”]$/g, "").trim() || fallbackSubject, body: m[2].trim() };
}

export const newRequestId = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
