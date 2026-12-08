/**
 * File-type policy for NotchShare and NotchMail: what is allowed, what may be previewed in a browser, and a
 * content check so a file's bytes agree with its name. Names and client-declared types are never trusted for
 * anything that decides how a browser treats a file.
 */

/** Executable / script formats. Never shared publicly and never sent as an attachment without a hard stop. */
export const BLOCKED_EXTENSIONS = new Set([
  "exe", "msi", "msp", "bat", "cmd", "com", "scr", "pif", "vbs", "vbe", "js", "jse", "wsf", "wsh", "ps1", "psm1", "jar", "lnk", "reg", "dll", "hta", "cpl", "msc", "gadget", "appx", "msix", "sh", "apk", "app", "dmg", "iso",
]);

export type PreviewKind = "image" | "pdf" | "audio" | "video" | "text";

/** Extension → the only content type we ever serve inline. Anything else is served as a download. */
const INLINE: Record<string, { mime: string; kind: PreviewKind }> = {
  png: { mime: "image/png", kind: "image" },
  jpg: { mime: "image/jpeg", kind: "image" },
  jpeg: { mime: "image/jpeg", kind: "image" },
  gif: { mime: "image/gif", kind: "image" },
  webp: { mime: "image/webp", kind: "image" },
  avif: { mime: "image/avif", kind: "image" },
  bmp: { mime: "image/bmp", kind: "image" },
  pdf: { mime: "application/pdf", kind: "pdf" },
  mp3: { mime: "audio/mpeg", kind: "audio" },
  wav: { mime: "audio/wav", kind: "audio" },
  m4a: { mime: "audio/mp4", kind: "audio" },
  ogg: { mime: "audio/ogg", kind: "audio" },
  oga: { mime: "audio/ogg", kind: "audio" },
  opus: { mime: "audio/ogg", kind: "audio" },
  flac: { mime: "audio/flac", kind: "audio" },
  aac: { mime: "audio/aac", kind: "audio" },
  mp4: { mime: "video/mp4", kind: "video" },
  m4v: { mime: "video/mp4", kind: "video" },
  webm: { mime: "video/webm", kind: "video" },
  ogv: { mime: "video/ogg", kind: "video" },
  mov: { mime: "video/quicktime", kind: "video" },
  txt: { mime: "text/plain; charset=utf-8", kind: "text" },
  md: { mime: "text/plain; charset=utf-8", kind: "text" },
  csv: { mime: "text/plain; charset=utf-8", kind: "text" },
  log: { mime: "text/plain; charset=utf-8", kind: "text" },
  json: { mime: "text/plain; charset=utf-8", kind: "text" },
};

const DOWNLOAD_ONLY: Record<string, string> = {
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
  rtf: "application/rtf",
  zip: "application/zip",
  "7z": "application/x-7z-compressed",
  rar: "application/vnd.rar",
  tar: "application/x-tar",
  gz: "application/gzip",
  svg: "application/octet-stream", // active content: never rendered from our domain
  html: "application/octet-stream",
  htm: "application/octet-stream",
  xml: "application/octet-stream",
};

export const extOf = (name: string) => {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name.trim());
  return m ? m[1].toLowerCase() : "";
};

export const isBlocked = (name: string) => BLOCKED_EXTENSIONS.has(extOf(name));

/** The content type we will serve, derived from the file name's extension (not from the client). */
export function safeMime(name: string): { mime: string; preview: PreviewKind | null } {
  const e = extOf(name);
  const inline = INLINE[e];
  if (inline) return { mime: inline.mime, preview: inline.kind };
  return { mime: DOWNLOAD_ONLY[e] ?? "application/octet-stream", preview: null };
}

/** Strips path parts and control characters; keeps names short enough for headers and file systems. */
export function cleanFilename(raw: unknown, fallback = "file"): string {
  const s = String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, "_")
    .replace(/^\.+/, "")
    .trim();
  const out = s.length > 150 ? `${s.slice(0, 140)}${extOf(s) ? `.${extOf(s)}` : ""}` : s;
  return out || fallback;
}

type Sig = { ext: string[]; test(b: Buffer): boolean };
const starts = (b: Buffer, s: string | number[], at = 0) => {
  const bytes = typeof s === "string" ? Buffer.from(s, "latin1") : Buffer.from(s);
  return b.length >= at + bytes.length && b.subarray(at, at + bytes.length).equals(bytes);
};
const SIGNATURES: Sig[] = [
  { ext: ["png"], test: (b) => starts(b, [0x89, 0x50, 0x4e, 0x47]) },
  { ext: ["jpg", "jpeg"], test: (b) => starts(b, [0xff, 0xd8, 0xff]) },
  { ext: ["gif"], test: (b) => starts(b, "GIF8") },
  { ext: ["webp"], test: (b) => starts(b, "RIFF") && starts(b, "WEBP", 8) },
  { ext: ["pdf"], test: (b) => starts(b, "%PDF") },
  { ext: ["zip", "docx", "xlsx", "pptx", "odt", "ods", "odp"], test: (b) => starts(b, "PK") },
  { ext: ["bmp"], test: (b) => starts(b, "BM") },
];

/** True for Windows/Linux/mac executables and shell scripts regardless of what the file is called. */
export function looksExecutable(head: Buffer) {
  return starts(head, "MZ") || starts(head, [0x7f, 0x45, 0x4c, 0x46]) || starts(head, "#!") || starts(head, [0xcf, 0xfa, 0xed, 0xfe]) || starts(head, [0xca, 0xfe, 0xba, 0xbe]);
}

/** Returns a user-facing problem, or null when the content is consistent with the name. */
export function checkContent(name: string, head: Buffer): string | null {
  if (head.length === 0) return "This file is empty.";
  if (looksExecutable(head)) return "Executable programs and scripts can't be shared.";
  const e = extOf(name);
  const sig = SIGNATURES.find((s) => s.ext.includes(e));
  if (sig && !sig.test(head)) return `This file's contents don't match its .${e} extension.`;
  return null;
}
