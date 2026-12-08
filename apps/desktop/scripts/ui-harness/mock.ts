// A stand-in for the preload bridge, used only by the UI screenshot harness. It behaves like the real one
// (events, delays, results) so every screen can be rendered and clicked through without a server or sign-in.
import type { DropFile } from "../../src/shared/drop";
import type { MailAccount, MailInfo, ShareItem } from "../../src/shared/share";

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => Number(q.get(k) ?? d);

const svg = (bg: string, label: string) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" rx="10" fill="${bg}"/><text x="48" y="56" font-family="Segoe UI" font-size="22" font-weight="700" fill="white" text-anchor="middle">${label}</text></svg>`)}`;

const FILES: Record<string, DropFile[]> = {
  pdf: [{ id: "f1", name: "Invoice-March_2024.pdf", ext: "pdf", size: 482_331, kind: "pdf", format: "PDF", mime: "application/pdf", thumb: svg("#b3261e", "PDF"), meta: { pages: 3 } }],
  image: [{ id: "f1", name: "Holiday photo.png", ext: "png", size: 2_845_113, kind: "image", format: "PNG", mime: "image/png", thumb: svg("#2b59ff", "PNG"), meta: { width: 3024, height: 4032 } }],
  multi: [
    { id: "f1", name: "Q3 report.pdf", ext: "pdf", size: 3_412_331, kind: "pdf", format: "PDF", mime: "application/pdf", thumb: svg("#b3261e", "PDF"), meta: { pages: 12 } },
    { id: "f2", name: "Budget.xlsx", ext: "xlsx", size: 88_113, kind: "spreadsheet", format: "XLSX", mime: "application/vnd.ms-excel" },
    { id: "f3", name: "Team photo.jpg", ext: "jpg", size: 1_004_100, kind: "image", format: "JPEG", mime: "image/jpeg", thumb: svg("#17803d", "JPG") },
  ],
  big: [
    { id: "f1", name: "Product demo.mp4", ext: "mp4", size: 18 * 1048576, kind: "video", format: "MP4", mime: "video/mp4", meta: { duration: 94 } },
    { id: "f2", name: "Design files.zip", ext: "zip", size: 14 * 1048576, kind: "archive", format: "ZIP", mime: "application/zip", meta: { entries: 31 } },
  ],
  risky: [
    { id: "f1", name: "Macro budget.xlsm", ext: "xlsm", size: 120_000, kind: "spreadsheet", format: "XLSM", mime: "application/vnd.ms-excel" },
    { id: "f2", name: "setup.exe", ext: "exe", size: 5_000_000, kind: "unknown", format: "EXE", mime: "application/octet-stream" },
  ],
};

const ACTIONS = [
  { id: "pdf.summarize", label: "Summarize", description: "Short, executive and detailed summaries", icon: "Sparkles", cloud: true, multi: false, estimate: "~10 s" },
  { id: "pdf.translate", label: "Translate", description: "Keep the layout, change the language", icon: "Languages", cloud: true, multi: false },
  { id: "pdf.convert", label: "Convert to Word", description: "Editable DOCX from this PDF", icon: "Repeat", cloud: false, multi: false },
  { id: "pdf.compress", label: "Compress", description: "Make the file smaller", icon: "Minimize2", cloud: false, multi: false },
];

const ACCOUNTS: MailAccount[] = [
  { id: "a1", provider: "google", email: "harsh@gmail.com", status: "ok", isDefault: true, connectedAt: Date.now() - 9 * 864e5, lastUsedAt: Date.now() - 36e5 },
  { id: "a2", provider: "microsoft", email: "harsh@company.com", status: "ok", isDefault: false, connectedAt: Date.now() - 3 * 864e5, lastUsedAt: null },
];

const SHARES: ShareItem[] = [
  { id: "s1", name: "Invoice-March_2024.pdf", title: null, kind: "file", mime: "application/pdf", size: 482_331, preview: "pdf", status: "active", allowDownload: true, hasPassword: true, expiresAt: Date.now() + 6 * 864e5, maxDownloads: 5, downloadCount: 2, viewCount: 9, createdAt: Date.now() - 864e5, lastAccessAt: Date.now() - 36e5, url: "https://share.notchai.com/s/a8Kx92LmPq3Tz7WvRb1NcD" },
  { id: "s2", name: "Holiday photo.png", title: "Goa trip", kind: "file", mime: "image/png", size: 2_845_113, preview: "image", status: "active", allowDownload: false, hasPassword: false, expiresAt: null, maxDownloads: null, downloadCount: 0, viewCount: 31, createdAt: Date.now() - 4 * 864e5, lastAccessAt: Date.now() - 6e5, url: "https://share.notchai.com/s/Qm4vP0xYh2Lr8SaJk5TeUw" },
  { id: "s3", name: "Meeting notes.txt", title: null, kind: "text", mime: "text/plain", size: 1204, preview: "text", status: "expired", allowDownload: true, hasPassword: false, expiresAt: Date.now() - 2 * 864e5, maxDownloads: null, downloadCount: 3, viewCount: 5, createdAt: Date.now() - 9 * 864e5, lastAccessAt: null, url: null },
  { id: "s4", name: "Design files.zip", title: null, kind: "file", mime: "application/zip", size: 14 * 1048576, preview: null, status: "revoked", allowDownload: true, hasPassword: false, expiresAt: Date.now() + 864e5, maxDownloads: null, downloadCount: 1, viewCount: 2, createdAt: Date.now() - 12 * 864e5, lastAccessAt: null, url: null },
];

type Cb = (p: any) => void;
const subs = new Map<string, Set<Cb>>();
const on = (ch: string, cb: Cb) => {
  (subs.get(ch) ?? subs.set(ch, new Set()).get(ch)!).add(cb);
  return () => void subs.get(ch)!.delete(cb);
};
const emit = (ch: string, p: unknown) => subs.get(ch)?.forEach((cb) => cb(p));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let job = 0;

export function installMock() {
  const accounts = num("accounts", 2) === 0 ? [] : ACCOUNTS;
  const info: MailInfo = { accounts, providers: { google: true, microsoft: q.get("ms") !== "off" }, limits: { google: 25 * 1048576, microsoft: 20 * 1048576, perFile: 25 * 1048576, maxAttachments: 20, maxRecipients: 50 } };
  const noop = () => undefined;
  const base: any = {
    notch: { focus: noop, shape: () => noop, onBlur: () => noop },
    store: { updateSettings: async () => undefined, addNote: async () => undefined },
    studio: { open: async () => undefined, onNavigate: () => noop },
    drop: {
      provider: async () => "NotchAI (Amazon Bedrock)",
      register: async () => ({ files: FILES[q.get("files") ?? "pdf"], actions: ACTIONS }),
      registerText: async () => ({ files: [{ id: "t1", name: "Meeting at 3pm.txt", ext: "txt", size: 96, kind: "document", format: "TXT", mime: "text/plain" }], actions: [] }),
      onProgress: () => noop, onResult: () => noop, onAsk: () => noop,
      outputDir: async () => "C:\\Users\\Harsh\\Downloads\\NotchAI",
    },
    share: {
      onProgress: (cb: Cb) => on("share:progress", cb),
      onResult: (cb: Cb) => on("share:result", cb),
      create: async (req: any) => {
        const jobId = `j${++job}`;
        void (async () => {
          await wait(150);
          for (const pct of [0, 22, 47, 71, 93]) { emit("share:progress", { jobId, stage: "uploading", text: "Uploading securely…", percent: pct }); await wait(q.get("hold") ? 60_000 : 140); }
          emit("share:progress", { jobId, stage: "finalizing", text: "Creating your link…" });
          await wait(250);
          emit("share:result", { jobId, outcome: { ok: true, url: "https://share.notchai.com/s/a8Kx92LmPq3Tz7WvRb1NcD", share: { ...SHARES[0], name: req.text !== undefined ? "Meeting.txt" : SHARES[0].name, allowDownload: req.options.allowDownload, hasPassword: !!req.options.password, maxDownloads: req.options.maxDownloads ?? null, expiresAt: req.options.expires === "never" ? null : Date.now() + 7 * 864e5 } } });
        })();
        return { jobId };
      },
      cancel: noop, copy: async () => undefined, open: async () => true,
      list: async () => ({ ok: true, shares: num("empty", 0) ? [] : SHARES }),
      update: async (id: string, patch: any) => ({ ok: true, value: { ...SHARES.find((s) => s.id === id)!, ...patch, status: "active" } }),
      revoke: async (id: string) => ({ ok: true, value: { ...SHARES.find((s) => s.id === id)!, status: "revoked" } }),
      remove: async () => ({ ok: true, value: undefined }),
      newLink: async (id: string) => ({ ok: true, value: { ...SHARES.find((s) => s.id === id)!, url: "https://share.notchai.com/s/New0Link1Tok2enAbCdEfG" } }),
      preview: async () => ({ ok: true, value: { kind: "text", text: "Meeting at 3pm\nRoom 4\n\nAgenda\n- Budget\n- Launch plan" } }),
    },
    mail: {
      info: async () => ({ ok: true, value: info }),
      onConnect: (cb: Cb) => on("mail:connect", cb),
      connect: async () => ({ connectId: "c1" }),
      cancel: noop, setDefault: async () => ({ ok: true, value: undefined }), disconnect: async () => ({ ok: true, value: undefined }),
      onProgress: (cb: Cb) => on("mail:progress", cb),
      onResult: (cb: Cb) => on("mail:result", cb),
      send: async (req: any) => {
        const jobId = `m${++job}`;
        void (async () => {
          if (req.fileIds.length) { emit("mail:progress", { jobId, stage: "attachments", text: `Uploading attachment 1 of ${req.fileIds.length}…`, percent: 40 }); await wait(q.get("hold") ? 60_000 : 300); }
          emit("mail:progress", { jobId, stage: "sending", text: "Sending…" });
          await wait(q.get("hold") ? 60_000 : 400);
          const fail = q.get("fail");
          emit("mail:result", { jobId, outcome: fail ? { ok: false, code: fail, error: fail === "auth_expired" ? "Your email connection expired. Reconnect the account." : "The email provider is having problems. Try again shortly." } : { ok: true, provider: "google", from: "harsh@gmail.com", providerMessageId: "18f3a9c2d4e5b601", duplicate: false, note: "Accepted by Google for delivery." } });
        })();
        return { jobId };
      },
      assist: async (a: any) => { await wait(500); return a.action === "compose" ? { ok: true, draft: { subject: "Invoice for your review", body: "Hi,\n\nPlease find the attached invoice for your reference. Let me know if you have any questions.\n\nBest regards," } } : { ok: true, draft: { subject: a.draft.subject, body: a.draft.body.replace(/\n\n/, "\n\n(shorter) ") } }; },
      history: async () => ({ ok: true, value: [
        { id: "h1", at: Date.now() - 36e5, to: ["bob@example.com"], recipientCount: 1, from: "harsh@gmail.com", provider: "google", subject: "Invoice for your review", attachments: [{ name: "Invoice-March_2024.pdf", size: 482_331 }], status: "submitted", providerMessageId: "18f3a9c2d4e5b601", error: null },
        { id: "h2", at: Date.now() - 5 * 36e5, to: ["hr@company.com", "lead@company.com"], recipientCount: 3, from: "harsh@company.com", provider: "microsoft", subject: "Resume: Harsh Srivastava", attachments: [{ name: "Resume.pdf", size: 211_040 }], status: "submitted", providerMessageId: "AAMkAD-draft-1", error: null },
        { id: "h3", at: Date.now() - 26 * 36e5, to: ["bob@example.com"], recipientCount: 1, from: "harsh@gmail.com", provider: "google", subject: "Project report", attachments: [], status: "failed", providerMessageId: null, error: "Your email connection expired. Reconnect the account." },
      ] }),
      clearHistory: async () => ({ ok: true, value: undefined }),
    },
  };
  (window as any).notch = new Proxy(base, { get: (t, k) => t[k as string] ?? new Proxy({}, { get: () => async () => undefined }) });
  (window as any).__emit = emit;
  return { files: q.get("files") ?? "pdf" };
}
