import { randomBytes } from "node:crypto";

/** Builds RFC 5322 / MIME messages for the Gmail API. Pure functions: no I/O. */

export interface MimeAttachment {
  name: string;
  mime: string;
  data: Buffer;
}

export interface MimeMessage {
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text: string;
  html?: string;
  attachments?: MimeAttachment[];
  date?: Date;
}

/** Header values can never contain line breaks (header injection). */
export const headerSafe = (s: string) => s.replace(/[\r\n\u0000]+/g, " ").trim();

const wrap76 = (b64: string) => b64.replace(/.{1,76}/g, "$&\r\n").trimEnd();
const b64 = (buf: Buffer) => wrap76(buf.toString("base64"));

/** RFC 2047 encoded-words for non-ASCII header text, split on character boundaries (≤75 chars per word). */
export function encodeHeaderText(value: string) {
  const v = headerSafe(value);
  if (/^[\x20-\x7e]*$/.test(v)) return v;
  const words: string[] = [];
  let cur = "";
  for (const ch of v) {
    if (Buffer.byteLength(cur + ch) > 42) {
      words.push(cur);
      cur = "";
    }
    cur += ch;
  }
  if (cur) words.push(cur);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, "utf8").toString("base64")}?=`).join("\r\n ");
}

const asciiName = (name: string) => headerSafe(name).replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_") || "attachment";
const rfc5987 = (s: string) => encodeURIComponent(s).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

const boundary = (p: string) => `=_${p}_${randomBytes(12).toString("hex")}`;

function textPart(type: "plain" | "html", body: string) {
  return `Content-Type: text/${type}; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(Buffer.from(body.replace(/\r?\n/g, "\r\n"), "utf8"))}`;
}

function attachmentPart(a: MimeAttachment) {
  const fallback = asciiName(a.name);
  const type = /^[\w.+-]+\/[\w.+-]+$/.test(a.mime) ? a.mime : "application/octet-stream";
  return (
    `Content-Type: ${type}; name="${fallback}"\r\n` +
    `Content-Transfer-Encoding: base64\r\n` +
    `Content-Disposition: attachment; filename="${fallback}"${fallback === a.name ? "" : `; filename*=UTF-8''${rfc5987(a.name)}`}\r\n\r\n` +
    b64(a.data)
  );
}

export function buildMime(m: MimeMessage): Buffer {
  const headers = [
    `From: ${headerSafe(m.from)}`,
    `To: ${m.to.map(headerSafe).join(", ")}`,
    ...(m.cc?.length ? [`Cc: ${m.cc.map(headerSafe).join(", ")}`] : []),
    ...(m.bcc?.length ? [`Bcc: ${m.bcc.map(headerSafe).join(", ")}`] : []),
    `Subject: ${encodeHeaderText(m.subject)}`,
    `Date: ${(m.date ?? new Date()).toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${randomBytes(12).toString("hex")}@notchai.mail>`,
    `MIME-Version: 1.0`,
    `X-Mailer: NotchAI`,
  ];

  let bodyPart: string; // headers + body of the text portion
  if (m.html !== undefined) {
    const alt = boundary("alt");
    bodyPart = `Content-Type: multipart/alternative; boundary="${alt}"\r\n\r\n--${alt}\r\n${textPart("plain", m.text)}\r\n--${alt}\r\n${textPart("html", m.html)}\r\n--${alt}--`;
  } else {
    bodyPart = textPart("plain", m.text);
  }

  if (!m.attachments?.length) return Buffer.from(`${headers.join("\r\n")}\r\n${bodyPart}\r\n`, "utf8");

  const mixed = boundary("mix");
  const parts = [`--${mixed}\r\n${bodyPart}`, ...m.attachments.map((a) => `--${mixed}\r\n${attachmentPart(a)}`)];
  return Buffer.from(`${headers.join("\r\n")}\r\nContent-Type: multipart/mixed; boundary="${mixed}"\r\n\r\n${parts.join("\r\n")}\r\n--${mixed}--\r\n`, "utf8");
}

const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Plain text → simple, clean HTML (paragraphs, line breaks, clickable http(s) links). */
export function textToHtml(text: string) {
  const linked = (line: string) => escHtml(line).replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)"']/g, (u) => `<a href="${u}">${u}</a>`);
  const body = text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${p.split("\n").map(linked).join("<br>")}</p>`)
    .join("");
  return `<div style="font-family:Segoe UI,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.55;color:#202124">${body}</div>`;
}

export function htmlToText(html: string) {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
