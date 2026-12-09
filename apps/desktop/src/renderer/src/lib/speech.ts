/**
 * Luma's voice: the Windows voices built into Chromium (speechSynthesis). Free, offline, no account needed.
 * Text is queued sentence by sentence (long utterances get cut off by Chromium), and `onIdle` fires once
 * everything queued has been spoken so the caller can hand the turn back to the microphone.
 */

export interface SpeakerOptions {
  /** BCP-47 language such as "en-US"; the best matching voice is chosen. */
  lang?: string;
  rate?: number;
  pitch?: number;
}

function pickVoice(lang: string): SpeechSynthesisVoice | null {
  const all = speechSynthesis.getVoices();
  if (!all.length) return null;
  const base = lang.toLowerCase().split("-")[0];
  const inLang = all.filter((v) => v.lang.toLowerCase().startsWith(base));
  const pool = inLang.length ? inLang : all;
  // Prefer the neural voices Windows 11 ships ("Natural", "Online"), then an exact regional match.
  const score = (v: SpeechSynthesisVoice) => (/natural|online/i.test(v.name) ? 4 : 0) + (v.lang.toLowerCase() === lang.toLowerCase() ? 2 : 0) + (v.localService ? 1 : 0);
  return [...pool].sort((a, b) => score(b) - score(a))[0] ?? null;
}

export const speechAvailable = () => typeof speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance !== "undefined";

export class Speaker {
  private pending = 0;
  /** Bumped by stop(); events from utterances cancelled earlier are ignored. */
  private gen = 0;
  private closed = false;
  private idleCb: (() => void) | null = null;
  speaking = false;

  constructor(private opts: SpeakerOptions = {}) {}

  onIdle(cb: () => void) {
    this.idleCb = cb;
  }

  say(text: string) {
    const t = text.trim();
    if (!t || this.closed || !speechAvailable()) return;
    const u = new SpeechSynthesisUtterance(t);
    const lang = this.opts.lang ?? "en-US";
    const v = pickVoice(lang);
    if (v) u.voice = v;
    u.lang = v?.lang ?? lang;
    u.rate = this.opts.rate ?? 1.02;
    u.pitch = this.opts.pitch ?? 1;
    this.pending++;
    this.speaking = true;
    const gen = this.gen;
    const done = () => {
      if (gen !== this.gen) return;
      this.pending = Math.max(0, this.pending - 1);
      if (!this.pending) {
        this.speaking = false;
        if (!this.closed) this.idleCb?.();
      }
    };
    u.onend = done;
    u.onerror = done;
    speechSynthesis.speak(u);
  }

  /** Stop talking now (the user interrupted, or the session ended). Does not fire onIdle. */
  stop() {
    this.gen++;
    this.pending = 0;
    this.speaking = false;
    if (speechAvailable()) speechSynthesis.cancel();
  }

  close() {
    this.closed = true;
    this.stop();
  }
}
