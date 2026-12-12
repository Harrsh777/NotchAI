/** Vault (secret space): types and rules shared by the main process and the notch. Pure, no Electron imports. */

export const PIN_LENGTH = 7;
export const VAULT_SCHEME = "notchai-vault";

export type VaultKind = "file" | "note" | "card" | "login";

export interface VaultItemMeta {
  id: string;
  kind: VaultKind;
  name: string;
  /** Files only. */
  mime?: string;
  /** Plain size in bytes (files) or text length. */
  size: number;
  /** Non-secret one-liner shown on the tile (card: "•••• 4242", login: the username). The index is encrypted too. */
  sub?: string;
  createdAt: number;
  updatedAt: number;
}

export interface CardData {
  holder: string;
  number: string;
  expiry: string;
  cvv: string;
  pin: string;
  notes: string;
}
export interface LoginData {
  site: string;
  username: string;
  password: string;
  notes: string;
}
export interface NoteData {
  text: string;
}
export type VaultData = CardData | LoginData | NoteData;

export interface VaultStatus {
  exists: boolean;
  unlocked: boolean;
  /** Present only while unlocked: authorises media requests to the notchai-vault: scheme for this unlock session. */
  token: string | null;
  helloAvailable: boolean;
  helloEnrolled: boolean;
  /** Milliseconds until PIN entry is allowed again (0 = allowed). */
  wait: number;
  failed: number;
  autoLockSec: number;
  count: number;
  /** Set when the cloud can't be reached or the user isn't signed in: a message for the lock screen. */
  offline: string | null;
  signIn: boolean;
  /** Cloud storage in use and allowed (bytes), and the plan that sets the limit. */
  usedBytes: number;
  quotaBytes: number;
  plan: string;
}

export type UnlockResult =
  | { ok: true; recovery?: string }
  | { ok: false; error: "wrong" | "wait" | "missing" | "hello" | "cancelled" | "unsupported" | "invalid" | "offline"; message: string; wait?: number };

export type FileGroup = "image" | "video" | "audio" | "doc";

/** Why a PIN is rejected, or null when it is fine. */
export function validatePin(pin: unknown): string | null {
  if (typeof pin !== "string" || !new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin)) return `The PIN is exactly ${PIN_LENGTH} digits.`;
  if (/^(\d)\1+$/.test(pin)) return "That PIN is too easy to guess. Avoid repeating one digit.";
  let up = true;
  let down = true;
  for (let i = 1; i < pin.length; i++) {
    const d = Number(pin[i]) - Number(pin[i - 1]);
    if (d !== 1) up = false;
    if (d !== -1) down = false;
  }
  if (up || down) return "That PIN is too easy to guess. Avoid a run like 1234567.";
  return null;
}

/** Wrong-PIN penalty: nothing for the first four tries, then growing waits. */
export function lockoutMs(failed: number): number {
  if (failed < 5) return 0;
  return [30_000, 60_000, 300_000, 900_000, 3_600_000][Math.min(failed - 5, 4)];
}

const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", avif: "image/avif", svg: "image/svg+xml", heic: "image/heic",
  mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska", avi: "video/x-msvideo",
  mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", ogg: "audio/ogg", flac: "audio/flac", aac: "audio/aac",
  pdf: "application/pdf", txt: "text/plain", md: "text/markdown", csv: "text/csv", json: "application/json",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  zip: "application/zip",
};

export function mimeFor(name: string): string {
  const ext = /\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1]?.toLowerCase() ?? "";
  return MIME[ext] ?? "application/octet-stream";
}

export function groupOf(mime: string | undefined): FileGroup {
  if (mime?.startsWith("image/")) return "image";
  if (mime?.startsWith("video/")) return "video";
  if (mime?.startsWith("audio/")) return "audio";
  return "doc";
}

/** Only these are ever shown inline (through <img>/<video>/<audio>, which cannot run scripts); everything else is download-only. */
export const INLINE_MIME = /^(image\/(png|jpeg|gif|webp|bmp|avif|svg\+xml)|video\/(mp4|webm|quicktime)|audio\/(mpeg|wav|mp4|ogg|flac|aac))$/;

export const cardSub = (number: string) => {
  const d = number.replace(/\D/g, "");
  return d.length >= 4 ? `•••• ${d.slice(-4)}` : "Card";
};
