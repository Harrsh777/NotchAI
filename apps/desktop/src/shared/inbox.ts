// Email accounts (SMTP/IMAP with an app password) and the inbox "what matters" classifier. Shared by main and the UI.

export type InboxCategory = "reply" | "action" | "meeting" | "money" | "security" | "career" | "orders" | "people" | "updates" | "promo";

export const CATEGORY_LABEL: Record<InboxCategory, string> = {
  reply: "Needs a reply",
  action: "Needs action",
  meeting: "Meetings",
  money: "Money",
  security: "Security",
  career: "Career",
  orders: "Orders & delivery",
  people: "From people",
  updates: "Updates",
  promo: "Promotions",
};

export interface MailPreset {
  id: string;
  name: string;
  smtp: { host: string; port: number };
  imap: { host: string; port: number };
  /** Shown next to the form: how to get an app password. */
  help: string;
  helpUrl?: string;
}

export const PRESETS: MailPreset[] = [
  {
    id: "gmail",
    name: "Gmail",
    smtp: { host: "smtp.gmail.com", port: 465 },
    imap: { host: "imap.gmail.com", port: 993 },
    help: "Turn on 2-Step Verification, then create an App password (16 letters) and paste it here. Your normal Google password won't work.",
    helpUrl: "https://myaccount.google.com/apppasswords",
  },
  {
    id: "outlook",
    name: "Outlook / Hotmail",
    smtp: { host: "smtp-mail.outlook.com", port: 587 },
    imap: { host: "outlook.office365.com", port: 993 },
    help: "Create an App password in your Microsoft account security settings. Some work and school accounts don't allow this.",
    helpUrl: "https://account.live.com/proofs/AppPassword",
  },
  {
    id: "yahoo",
    name: "Yahoo",
    smtp: { host: "smtp.mail.yahoo.com", port: 465 },
    imap: { host: "imap.mail.yahoo.com", port: 993 },
    help: "Generate an App password in Yahoo Account security.",
    helpUrl: "https://login.yahoo.com/account/security",
  },
  {
    id: "icloud",
    name: "iCloud",
    smtp: { host: "smtp.mail.me.com", port: 587 },
    imap: { host: "imap.mail.me.com", port: 993 },
    help: "Create an app-specific password at appleid.apple.com.",
    helpUrl: "https://appleid.apple.com",
  },
  {
    id: "custom",
    name: "Other (SMTP / IMAP)",
    smtp: { host: "", port: 587 },
    imap: { host: "", port: 993 },
    help: "Use the server names and the username and password from your email provider or your company's IT team.",
  },
];

/** What the UI may see about a saved account. The password never leaves the main process. */
export interface InboxAccount {
  id: string;
  label: string;
  email: string;
  preset: string;
  smtpHost: string;
  imapHost: string;
  /** Whether the inbox can be read (IMAP worked when the account was added). */
  canRead: boolean;
}

export interface NewInboxAccount {
  preset: string;
  email: string;
  /** Login name; empty = the email address. */
  username?: string;
  password: string;
  name?: string;
  smtp?: { host: string; port: number };
  imap?: { host: string; port: number };
}

export interface InboxMail {
  id: string; // `${accountId}:${uid}`
  accountId: string;
  from: { name: string; address: string };
  subject: string;
  date: number;
  snippet: string;
  unread: boolean;
  hasAttachments: boolean;
  category: InboxCategory;
  /** 0-100. 60 and above is shown under "Important". */
  score: number;
  reasons: string[];
  needsReply: boolean;
  /** True when an AI model refined this email's category. */
  ai?: boolean;
}

export interface ComposeMail {
  accountId: string;
  to: string;
  cc?: string;
  subject: string;
  body: string;
  /** Ids returned by inbox:pick-files (never raw paths). */
  attachments: string[];
  inReplyTo?: string;
}

export interface PickedFile {
  id: string;
  name: string;
  size: number;
}

export const MAX_ATTACH_TOTAL = 25 * 1024 * 1024;
export const IMPORTANT_AT = 60;

export const BLOCKED_EXT = new Set(["exe", "bat", "cmd", "com", "scr", "pif", "msi", "js", "jse", "vbs", "vbe", "wsf", "ps1", "jar", "lnk", "dll", "reg"]);

const ADDR = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/;
export const isEmail = (s: string) => s.length <= 254 && ADDR.test(s);
/** "a@x.com, b@y.com; c@z.com" -> valid addresses, plus anything that didn't look like an address. */
export function parseRecipients(s: string): { ok: string[]; bad: string[] } {
  const ok: string[] = [];
  const bad: string[] = [];
  for (const part of s.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean)) {
    const m = /<([^>]+)>\s*$/.exec(part);
    const addr = (m ? m[1] : part).trim();
    (isEmail(addr) ? ok : bad).push(addr);
  }
  return { ok: [...new Set(ok)], bad };
}

// ---------------- classifier (runs on this PC; no AI needed) ----------------

export interface MailFacts {
  fromName: string;
  fromAddress: string;
  subject: string;
  text: string;
  /** Addressed to the user directly (not only a list / bcc). */
  direct: boolean;
  bulk: boolean; // List-Unsubscribe / Precedence: bulk / Auto-Submitted
  hasIcs: boolean;
  unread: boolean;
  isReply: boolean;
  ageDays: number;
}

type Rule = { cat: InboxCategory; re: RegExp; add: number; why: string };

const RULES: Rule[] = [
  { cat: "security", re: /\b(security alert|new sign.?in|suspicious|password (reset|changed)|verify (your|it'?s)|verification code|one.?time (code|password)|2fa|unusual activity|login attempt)\b/i, add: 28, why: "Security notice" },
  { cat: "money", re: /\b(invoice|payment (due|failed|received|reminder)|receipt|refund|overdue|bill is|statement|subscription (renew|expire|cancel)|charged|declined|past due|salary|payroll)\b/i, add: 28, why: "About money" },
  { cat: "meeting", re: /\b(meeting|invite|invitation|calendar|call at|zoom|google meet|teams meeting|reschedul|appointment|webinar|interview)\b/i, add: 22, why: "Meeting or event" },
  { cat: "career", re: /\b(interview|application|job offer|offer letter|recruit|hiring|resume|candidate|shortlist)\b/i, add: 24, why: "Career" },
  { cat: "orders", re: /\b(your order|shipped|out for delivery|delivered|tracking (number|id)|package|dispatch|return (request|window))\b/i, add: 8, why: "Order or delivery" },
  { cat: "action", re: /\b(action required|urgent|asap|deadline|due (today|tomorrow|by|on)|please (confirm|review|approve|sign|respond|reply|send)|response needed|reminder:|final notice|expires? (today|soon|in))\b/i, add: 26, why: "Asks for action" },
];

const PROMO = /\b(sale|% off|discount|deal|offer ends|limited time|coupon|promo|unsubscribe|newsletter|webinar|free trial|shop now|exclusive|bestseller)\b/i;
const NOREPLY = /(^|[._-])(no.?reply|donotreply|do.not.reply|notifications?|mailer|newsletter|marketing|alerts?|updates?)@|@(mail|email|e|news|info|updates?)\./i;

export function classifyMail(m: MailFacts): { category: InboxCategory; score: number; reasons: string[]; needsReply: boolean } {
  const hay = `${m.subject}\n${m.text.slice(0, 1500)}`;
  const reasons: string[] = [];
  let score = 30;
  let category: InboxCategory = "updates";
  let best = 0;

  const automated = m.bulk || NOREPLY.test(m.fromAddress);
  const promo = PROMO.test(m.subject) || (m.bulk && PROMO.test(m.text.slice(0, 600)));

  for (const r of RULES) {
    if (!r.re.test(hay)) continue;
    // Order and delivery mails are rarely urgent, newsletters that mention "meeting" even less so.
    const add = automated && r.cat !== "security" && r.cat !== "money" ? Math.round(r.add * 0.5) : r.add;
    reasons.push(r.why);
    score += add;
    if (add > best) {
      best = add;
      category = r.cat;
    }
  }

  const question = /\?/.test(m.subject) || /\?\s*($|\n)/m.test(m.text.slice(0, 1200)) || /\b(can you|could you|would you|let me know|what do you think|are you available|do you have)\b/i.test(m.text.slice(0, 800));
  const person = !automated && m.direct;
  if (person) {
    score += 18;
    reasons.push("Written to you by a person");
    if (category === "updates") category = "people";
  }
  if (m.isReply && person) {
    score += 10;
    reasons.push("Part of a conversation");
  }
  if (m.hasIcs) {
    score += 18;
    category = "meeting";
    reasons.push("Calendar invite attached");
  }
  if (m.unread) score += 6;
  if (m.ageDays < 1) score += 5;
  else if (m.ageDays > 14) score -= 12;
  if (automated) {
    // Automated mail is usually noise, except system notices about your account or your money.
    score -= category === "security" || category === "money" ? 4 : 26;
    if (!reasons.length) reasons.push("Automated message");
  }
  if (promo) {
    score -= 34;
    category = "promo";
    reasons.length = 0;
    reasons.push("Promotion or newsletter");
  }

  const needsReply = person && question && !promo;
  if (needsReply) {
    score += 14;
    reasons.push("Asks you a question");
    if (category === "people" || category === "updates") category = "reply";
  }
  score = Math.max(0, Math.min(100, Math.round(score)));
  return { category, score, reasons: reasons.slice(0, 3), needsReply };
}
