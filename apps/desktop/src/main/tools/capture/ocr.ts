import { store } from "../../store";

/** Local OCR for screenshots and pasted images: NotchDrop's Tesseract setup (one warm worker, language data cached once). Nothing is uploaded. */

export interface OcrState {
  phase: "idle" | "loading" | "reading" | "done" | "error";
  text?: string;
  words?: number;
  msg?: string;
  at: number;
}

let state: OcrState = { phase: "idle", at: 0 };
let notify: (ev: string, payload: unknown) => void = () => undefined;
export const bindOcrNotify = (fn: typeof notify) => (notify = fn);
export const ocrState = () => state;
const set = (s: Omit<OcrState, "at">) => {
  state = { ...s, at: Date.now() };
  notify("ocr-state", state);
};

export const countWords = (t: string) => (t.match(/\S+/g) ?? []).length;

export async function recognize(png: Buffer): Promise<OcrState> {
  if (state.phase === "loading" || state.phase === "reading") return { ...state, phase: "error", msg: "Already reading some text. One moment." };
  set({ phase: "loading" });
  try {
    const { ocrImages } = await import("../../drop/processors/ocr");
    const lang = store().getSettings().drop?.ocrLanguages || "eng";
    const ctl = new AbortController();
    const [r] = await ocrImages([png], {
      languages: lang,
      signal: ctl.signal,
      progress: (done) => {
        if (done === 0 && state.phase === "loading") set({ phase: "reading" });
      },
    });
    const text = (r?.text ?? "").trim();
    set({ phase: "done", text, words: countWords(text) });
  } catch (err) {
    set({ phase: "error", msg: String((err as Error)?.message ?? err).slice(0, 240) });
  }
  return state;
}
