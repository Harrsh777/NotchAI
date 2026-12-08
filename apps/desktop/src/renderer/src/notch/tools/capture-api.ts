/** Thin typed wrappers over the capture:* tool IPC (see src/main/tools/capture.ts). */

export const cap = <T = any>(op: string, ...args: unknown[]): Promise<T> => window.notch.tool.invoke(`capture:${op}`, ...args);
export const onCap = <T = any>(ev: string, cb: (p: T) => void): (() => void) => window.notch.tool.on(`capture:${ev}`, cb);

export interface ShotView {
  id: string;
  width: number;
  height: number;
  preview: string;
}

export interface OcrState {
  phase: "idle" | "loading" | "reading" | "done" | "error";
  text?: string;
  words?: number;
  msg?: string;
  at: number;
}

export interface SpaceItem {
  id: string;
  name: string;
  size: number;
  mime: string;
  added: number;
}
export interface AddResult {
  added: SpaceItem[];
  skipped: { name: string; why: string }[];
}

/** A short human line for an add-to-Space result ("Saved 2 files to Notch Space", "x.iso is bigger than 2 GB"). */
export function addMessage(r: AddResult | null | undefined): { text: string; tone: "ok" | "warn" } {
  if (!r) return { text: "Couldn't reach Notch Space", tone: "warn" };
  if (r.added.length) return { text: `Saved ${r.added.length === 1 ? r.added[0].name.length > 28 ? "1 file" : r.added[0].name : r.added.length + " files"} to Notch Space${r.skipped.length ? `, skipped ${r.skipped.length}` : ""}`, tone: "ok" };
  if (r.skipped.length) return { text: `${r.skipped[0].name} ${r.skipped[0].why}`, tone: "warn" };
  return { text: "Nothing to add", tone: "warn" };
}
