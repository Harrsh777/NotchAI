import type { PreviewKind } from "./filetypes.js";

/** Server-rendered public pages for NotchShare. One self-contained HTML document each: no external assets. */

export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

const DATE = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
const fmtDate = (ms: number) => `${DATE.format(new Date(ms))} UTC`;

export function expiryText(expiresAt: number | undefined, now = Date.now()) {
  if (expiresAt === undefined) return "Never expires";
  const left = expiresAt - now;
  if (left <= 0) return "Expired";
  const mins = Math.ceil(left / 60_000);
  if (mins < 60) return `Expires in ${mins} minute${mins === 1 ? "" : "s"}`;
  const hours = Math.ceil(left / 3_600_000);
  if (hours < 48) return `Expires in ${hours} hour${hours === 1 ? "" : "s"}`;
  return `Expires in ${Math.ceil(left / 86_400_000)} days`;
}

const CSS = `
:root{color-scheme:light dark;--bg:#f3f3f0;--card:#fff;--ink:#0b0b0c;--mute:#5b5b61;--faint:#8a8a90;--line:#e6e6e1;--accent:#2b59ff;--accent-ink:#fff;--soft:#f6f6f3;--danger:#c2362b;--ok:#17803d}
@media (prefers-color-scheme:dark){:root{--bg:#0c0c0e;--card:#16161a;--ink:#f4f4f5;--mute:#a3a3ab;--faint:#7d7d86;--line:#26262c;--accent:#5b82ff;--accent-ink:#fff;--soft:#1c1c21;--danger:#ff6b5e;--ok:#4ade80}}
*{box-sizing:border-box}
html,body{margin:0}
body{min-height:100vh;background:var(--bg);color:var(--ink);font:15px/1.55 "Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,sans-serif;display:flex;flex-direction:column;align-items:center;padding:28px 16px 40px;-webkit-font-smoothing:antialiased}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;letter-spacing:-.02em;font-size:18px;margin:6px 0 22px;color:var(--ink);text-decoration:none}
.notch{width:30px;height:18px;border-radius:0 0 10px 10px;background:var(--ink);position:relative;top:-6px}
main{width:100%;max-width:720px;background:var(--card);border:1px solid var(--line);border-radius:22px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 18px 50px -24px rgba(0,0,0,.25);overflow:hidden;animation:rise .35s cubic-bezier(.2,.8,.2,1)}
@keyframes rise{from{opacity:0;transform:translateY(8px)}}
@media (prefers-reduced-motion:reduce){main{animation:none}}
.head{display:flex;gap:16px;align-items:center;padding:24px 26px 18px}
.ico{flex:none;width:52px;height:52px;border-radius:14px;background:var(--soft);border:1px solid var(--line);display:grid;place-items:center;color:var(--accent)}
.ico svg{width:26px;height:26px}
.titles{min-width:0}
h1{margin:0;font-size:20px;letter-spacing:-.02em;line-height:1.25;word-break:break-word}
.sub{color:var(--mute);font-size:13px;margin-top:2px;word-break:break-word}
.meta{display:flex;flex-wrap:wrap;gap:8px;padding:0 26px 18px}
.chip{font-size:12.5px;color:var(--mute);background:var(--soft);border:1px solid var(--line);padding:4px 10px;border-radius:999px}
.chip.warn{color:var(--danger)}
.preview{margin:0 26px;border:1px solid var(--line);border-radius:14px;background:var(--soft);overflow:hidden;display:grid;place-items:center;min-height:120px}
.preview img{display:block;max-width:100%;max-height:520px;object-fit:contain}
.preview iframe{display:block;width:100%;height:560px;border:0;background:#fff}
.preview video{display:block;width:100%;max-height:520px;background:#000}
.preview audio{width:calc(100% - 32px);margin:26px 16px}
.preview pre{margin:0;padding:18px 20px;width:100%;max-height:440px;overflow:auto;white-space:pre-wrap;word-break:break-word;font:13.5px/1.6 "Cascadia Mono",Consolas,ui-monospace,monospace;color:var(--ink);text-align:left}
.none{padding:34px 20px;text-align:center;color:var(--mute);font-size:14px}
.actions{display:flex;flex-wrap:wrap;gap:10px;padding:20px 26px 24px;align-items:center}
.btn{appearance:none;border:1px solid var(--line);background:var(--card);color:var(--ink);font:600 14px/1 inherit;padding:12px 20px;border-radius:999px;cursor:pointer;text-decoration:none;display:inline-flex;gap:8px;align-items:center;transition:transform .12s,background .15s}
.btn:hover{background:var(--soft)}
.btn:active{transform:scale(.98)}
.btn:focus-visible,input:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.btn.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.btn.primary:hover{filter:brightness(1.08);background:var(--accent)}
.btn svg{width:16px;height:16px}
.note{color:var(--faint);font-size:13px}
.gate,.err{padding:44px 30px 40px;text-align:center}
.gate .ico,.err .ico{margin:0 auto 16px;width:60px;height:60px}
.gate h1,.err h1{font-size:22px}
.gate p,.err p{color:var(--mute);margin:8px auto 0;max-width:420px}
form{display:flex;gap:10px;justify-content:center;margin-top:22px;flex-wrap:wrap}
input[type=password]{font:inherit;padding:12px 16px;border-radius:999px;border:1px solid var(--line);background:var(--soft);color:var(--ink);min-width:240px}
.bad{color:var(--danger);font-size:13.5px;margin-top:12px}
footer{margin-top:22px;color:var(--faint);font-size:12.5px;text-align:center;max-width:520px}
footer a{color:var(--mute)}
.toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%) translateY(10px);background:var(--ink);color:var(--bg);padding:10px 18px;border-radius:999px;font-size:13.5px;opacity:0;pointer-events:none;transition:.2s}
.toast.on{opacity:1;transform:translateX(-50%)}
@media (max-width:520px){.head{padding:18px 18px 14px}.meta,.actions{padding-left:18px;padding-right:18px}.preview{margin:0 18px}.preview iframe{height:420px}input[type=password]{min-width:0;width:100%}.btn{flex:1;justify-content:center}}
`;

const I = {
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.7"/><path d="m21 16-5-5-8 8"/>',
  pdf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 14h6M9 17h4"/>',
  audio: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  video: '<rect x="3" y="5" width="14" height="14" rx="2"/><path d="m17 10 4-2.5v9L17 14"/>',
  text: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M8.5 13h7M8.5 16.5h7"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  lock: '<rect x="4" y="10.5" width="16" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>',
  down: '<path d="M12 4v11m0 0 4-4m-4 4-4-4M5 20h14"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  gauge: '<path d="M4 16a8 8 0 1 1 16 0"/><path d="m12 16 4-5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
};
const svg = (k: keyof typeof I) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[k]}</svg>`;

function shell(title: string, body: string, nonce: string, script = "", reportToken = "") {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>${esc(title)} · NotchAI</title><style>${CSS}</style></head><body>
<a class="brand" href="https://notchai.com" rel="noopener noreferrer"><span class="notch" aria-hidden="true"></span>NotchAI</a>
${body}
<footer>Shared with NotchAI. Only people with this link can open it. <a href="https://notchai.com" rel="noopener noreferrer">Get NotchAI</a>${reportToken ? ` · <a href="/s/${esc(reportToken)}/report" rel="nofollow">Report this file</a>` : ""}</footer>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
${script ? `<script nonce="${nonce}">${script}</script>` : ""}
</body></html>`;
}

export function pageCsp(nonce: string) {
  return `default-src 'none'; img-src 'self' https://*.amazonaws.com data:; media-src 'self' https://*.amazonaws.com; frame-src 'self' https://*.amazonaws.com; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`;
}

const iconFor = (kind: PreviewKind | null, isText: boolean) => svg(isText ? "text" : kind === "image" ? "image" : kind === "pdf" ? "pdf" : kind === "audio" ? "audio" : kind === "video" ? "video" : kind === "text" ? "text" : "file");

export interface ViewModel {
  token: string;
  name: string;
  title?: string;
  mime: string;
  size: number;
  createdAt: number;
  expiresAt?: number;
  allowDownload: boolean;
  preview: PreviewKind | null;
  isText: boolean;
  text?: string;
  textTruncated?: boolean;
  downloadsLeft?: number;
  hasPassword: boolean;
}

const COPY_SCRIPT = `
var t=document.getElementById('toast');function say(m){t.textContent=m;t.classList.add('on');setTimeout(function(){t.classList.remove('on')},1800)}
document.querySelectorAll('[data-local]').forEach(function(e){var d=new Date(e.getAttribute('datetime'));if(!isNaN(d))e.textContent=d.toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'})});
var b=document.getElementById('copy');if(b){b.addEventListener('click',function(){var s=document.getElementById('txt').textContent;(navigator.clipboard?navigator.clipboard.writeText(s):Promise.reject()).then(function(){say('Copied to clipboard')},function(){var r=document.createRange();r.selectNodeContents(document.getElementById('txt'));var x=getSelection();x.removeAllRanges();x.addRange(r);say('Press Ctrl+C to copy')})})}
`;

export function viewPage(v: ViewModel, nonce: string, now = Date.now()) {
  const base = `/s/${v.token}`;
  const label = v.title ?? v.name;
  const chips = [
    v.isText ? "Text" : (v.name.split(".").pop() ?? "").toUpperCase() || "File",
    formatBytes(v.size),
    `Shared <time datetime="${new Date(v.createdAt).toISOString()}" data-local>${esc(fmtDate(v.createdAt))}</time>`,
  ];
  let previewHtml = "";
  if (v.isText || v.preview === "text") {
    previewHtml = `<div class="preview"><pre id="txt" tabindex="0">${esc(v.text ?? "")}</pre></div>${v.textTruncated ? `<div class="note" style="padding:8px 26px 0">Showing the first part of this file. Download it to read all of it.</div>` : ""}`;
  } else if (v.preview === "image") previewHtml = `<div class="preview"><img src="${base}/preview" alt="${esc(label)}"></div>`;
  else if (v.preview === "pdf") previewHtml = `<div class="preview"><iframe src="${base}/preview#view=FitH" title="${esc(label)}"></iframe></div>`;
  else if (v.preview === "video") previewHtml = `<div class="preview"><video controls playsinline preload="metadata" src="${base}/preview"></video></div>`;
  else if (v.preview === "audio") previewHtml = `<div class="preview"><audio controls preload="metadata" src="${base}/preview"></audio></div>`;
  else previewHtml = `<div class="preview"><div class="none">No preview for this type of file.${v.allowDownload ? " Download it to open it." : ""}</div></div>`;

  const actions: string[] = [];
  if (v.allowDownload) actions.push(`<a class="btn primary" href="${base}/download" download>${svg("down")}${v.isText ? "Download .txt" : "Download"}</a>`);
  if (v.isText) actions.push(`<button class="btn" id="copy" type="button">${svg("copy")}Copy text</button>`);
  const info = [
    expiryText(v.expiresAt, now),
    v.downloadsLeft !== undefined ? `${v.downloadsLeft} download${v.downloadsLeft === 1 ? "" : "s"} left` : "",
    !v.allowDownload && !v.isText ? "Downloads are turned off for this link" : "",
  ].filter(Boolean);

  const body = `<main>
<div class="head"><div class="ico">${iconFor(v.preview, v.isText)}</div><div class="titles"><h1>${esc(label)}</h1>${v.title ? `<div class="sub">${esc(v.name)}</div>` : ""}</div></div>
<div class="meta">${chips.map((c) => `<span class="chip">${c}</span>`).join("")}${v.hasPassword ? `<span class="chip">${"Password protected"}</span>` : ""}</div>
${previewHtml}
<div class="actions">${actions.join("")}<span class="note">${esc(info.join(" · "))}</span></div>
</main>`;
  return shell(label, body, nonce, COPY_SCRIPT, v.token);
}

export function gatePage(token: string, nonce: string, wrong = false, limited = false) {
  const body = `<main><div class="gate"><div class="ico">${svg("lock")}</div><h1>This link is protected</h1><p>Enter the password the sender gave you to open it.</p>
<form method="post" action="/s/${esc(token)}/unlock"><label class="sr" style="position:absolute;left:-9999px" for="pw">Password</label><input id="pw" name="password" type="password" autocomplete="current-password" placeholder="Password" required autofocus maxlength="256"><button class="btn primary" type="submit">Unlock</button></form>
${limited ? `<div class="bad" role="alert">Too many attempts. Please wait a minute and try again.</div>` : wrong ? `<div class="bad" role="alert">That password isn't right. Try again.</div>` : ""}</div></main>`;
  return shell("Protected link", body, nonce, "", token);
}

export type ErrorKind = "expired" | "revoked" | "gone" | "limit" | "notfound" | "busy" | "held" | "quota";
const ERRORS: Record<ErrorKind, { icon: keyof typeof I; title: string; text: string }> = {
  expired: { icon: "clock", title: "This link has expired", text: "The sender set it to stop working after a certain time. Ask them to share it again." },
  revoked: { icon: "ban", title: "This link was turned off", text: "The sender revoked access to this link. Ask them for a new one if you still need it." },
  gone: { icon: "ban", title: "This file is no longer available", text: "The sender deleted this file. Ask them to share it again." },
  limit: { icon: "gauge", title: "Download limit reached", text: "This link could only be downloaded a set number of times, and that limit has been reached." },
  notfound: { icon: "search", title: "We can't find that link", text: "Check that the whole link was copied. Links are case-sensitive." },
  held: { icon: "ban", title: "This file is unavailable", text: "This link was reported and has been switched off while it is reviewed." },
  quota: { icon: "gauge", title: "Too much traffic for today", text: "This link has used its daily download allowance. Please try again tomorrow, or ask the sender to share it another way." },
  busy: { icon: "clock", title: "Slow down a moment", text: "Too many requests came from your connection. Please try again shortly." },
};

/** The "Report this file" form and its confirmation. */
export function reportPage(token: string, nonce: string, state: "form" | "sent" | "limited" = "form") {
  if (state === "sent")
    return shell("Report received", `<main><div class="err"><div class="ico" style="color:var(--ok)">${svg("check")}</div><h1>Thanks, we got your report</h1><p>We review reports and switch off links that break the rules. You can close this page.</p></div></main>`, nonce);
  const opt = (v: string, label: string, checked = false) => `<label style="display:flex;gap:10px;align-items:center;padding:9px 0;cursor:pointer"><input type="radio" name="reason" value="${v}"${checked ? " checked" : ""}> ${label}</label>`;
  const body = `<main><div class="gate"><div class="ico">${svg("ban")}</div><h1>Report this file</h1><p>Tell us what is wrong. Reports are anonymous and the sender isn't told who sent one.</p>
<form method="post" action="/s/${esc(token)}/report" style="text-align:left;margin-top:10px">${opt("malware", "It looks like a virus or a scam")}${opt("illegal", "It is illegal or harmful content")}${opt("private", "It shows my private information")}${opt("spam", "It is spam")}${opt("other", "Something else", true)}
<button class="btn" type="submit" style="margin-top:12px;width:100%">Send report</button></form>${state === "limited" ? `<div class="bad" role="alert">Too many reports from your connection. Please try again later.</div>` : ""}</div></main>`;
  return shell("Report this file", body, nonce);
}

export function errorPage(kind: ErrorKind, nonce: string) {
  const e = ERRORS[kind];
  return shell(e.title, `<main><div class="err"><div class="ico">${svg(e.icon)}</div><h1>${e.title}</h1><p>${e.text}</p></div></main>`, nonce);
}

/** The page the browser lands on after the OAuth consent screen. */
export function oauthResultPage(ok: boolean, title: string, text: string, nonce: string) {
  return shell(
    title,
    `<main><div class="err"><div class="ico" style="color:var(${ok ? "--ok" : "--danger"})">${svg(ok ? "check" : "ban")}</div><h1>${esc(title)}</h1><p>${esc(text)}</p></div></main>`,
    nonce,
  );
}
