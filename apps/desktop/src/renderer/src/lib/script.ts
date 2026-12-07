/**
 * Script parsing and voice-following.
 *
 * Scripts are plain text. Blank lines separate paragraphs; **double asterisks** mark emphasised words.
 * Voice-following aligns the last few spoken words against a window of the script around the reader's
 * current position (a tiny Smith–Waterman local alignment with fuzzy word matching), so it tolerates
 * recognition errors, ad-libs and skipped words, and never jumps on a single coincidental match.
 */

export interface Word {
  text: string; // as displayed, including punctuation
  norm: string; // normalised for matching
  emphasis: boolean;
  paragraph: number;
  sentenceStart: boolean;
}

export function normalize(w: string): string {
  return w
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

export function parseScript(body: string): Word[] {
  const words: Word[] = [];
  const paragraphs = body.replace(/\r\n/g, "\n").split(/\n\s*\n/);
  let emphasis = false;
  let sentenceStart = true;
  paragraphs.forEach((p, pi) => {
    for (const raw of p.split(/\s+/).filter(Boolean)) {
      // Toggle emphasis on ** markers, which may wrap a single word or a phrase.
      let t = raw;
      let startsEm = false;
      let endsEm = false;
      if (t.startsWith("**")) {
        startsEm = true;
        t = t.slice(2);
      }
      const endMatch = /\*\*([^\p{L}\p{N}]*)$/u.exec(t);
      if (endMatch) {
        endsEm = true;
        t = t.slice(0, endMatch.index) + endMatch[1];
      }
      if (startsEm) emphasis = true;
      if (!t) {
        if (endsEm) emphasis = false;
        continue;
      }
      words.push({ text: t, norm: normalize(t), emphasis, paragraph: pi, sentenceStart });
      sentenceStart = /[.!?…]["”')\]]*$/.test(t);
      if (endsEm) emphasis = false;
    }
    sentenceStart = true;
  });
  return words;
}

export function plainText(body: string) {
  return body.replace(/\*\*/g, "");
}

export function wordCount(body: string) {
  return plainText(body).split(/\s+/).filter((w) => normalize(w)).length;
}

export function formatDuration(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "–";
  const s = Math.round(seconds);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

// ---------- fuzzy matching ----------

function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** 1 = same word, 0 = different. Partial results often end with a half word ("telepromp"). */
export function similarity(spoken: string, script: string): number {
  if (!spoken || !script) return 0;
  if (spoken === script) return 1;
  const short = Math.min(spoken.length, script.length);
  if (short >= 4 && (script.startsWith(spoken) || spoken.startsWith(script))) return 0.85;
  const max = short >= 7 ? 2 : short >= 4 ? 1 : 0;
  if (max && editDistance(spoken, script, max) <= max) return 0.75;
  return 0;
}

// ---------- follower ----------

const SPOKEN_WINDOW = 8;
const LOOK_BEHIND = 4;
const LOOK_AHEAD = 45;
const MATCH = 2;
const GAP = -0.7;
const MISMATCH = -0.9;

export class ScriptFollower {
  /** Index of the next word the reader is expected to say. */
  position = 0;
  private committed: string[] = [];
  private partial: string[] = [];

  constructor(private words: Word[]) {}

  reset(position = 0) {
    this.position = position;
    this.committed = [];
    this.partial = [];
  }

  /** Feed a transcript update. Returns the new position if it moved. */
  update(text: string, isFinal: boolean): number | null {
    const tokens = text.split(/\s+/).map(normalize).filter(Boolean);
    if (isFinal) {
      this.committed.push(...tokens);
      if (this.committed.length > 40) this.committed = this.committed.slice(-40);
      this.partial = [];
    } else {
      this.partial = tokens;
    }
    const spoken = [...this.committed, ...this.partial].slice(-SPOKEN_WINDOW);
    const next = this.align(spoken);
    if (next !== null && next !== this.position) {
      this.position = next;
      return next;
    }
    return null;
  }

  private align(spoken: string[]): number | null {
    const n = spoken.length;
    if (!n || !this.words.length) return null;
    const start = Math.max(0, this.position - LOOK_BEHIND);
    const end = Math.min(this.words.length, this.position + LOOK_AHEAD);
    const m = end - start;
    if (m <= 0) return null;

    // H[i][j]: best local alignment score ending at spoken[i-1], script[start+j-1].
    const H: Float32Array[] = Array.from({ length: n + 1 }, () => new Float32Array(m + 1));
    const matches: Uint8Array[] = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
    let best = { score: 0, j: -1, matches: 0 };
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        const sim = similarity(spoken[i - 1], this.words[start + j - 1].norm);
        const diag = H[i - 1][j - 1] + (sim > 0 ? MATCH * sim : MISMATCH);
        const up = H[i - 1][j] + GAP;
        const left = H[i][j - 1] + GAP;
        let v = 0;
        let mc = 0;
        if (diag >= up && diag >= left && diag > 0) {
          v = diag;
          mc = matches[i - 1][j - 1] + (sim > 0 ? 1 : 0);
        } else if (up >= left && up > 0) {
          v = up;
          mc = matches[i - 1][j];
        } else if (left > 0) {
          v = left;
          mc = matches[i][j - 1];
        }
        H[i][j] = v;
        matches[i][j] = mc;
        // The alignment must end at (or one before) the most recent spoken word, i.e. where the reader is now.
        if (i >= n - 1 && sim > 0 && v > 0) {
          const pos = start + j; // next word after the matched one
          const dist = Math.abs(pos - this.position);
          const better = v > best.score + 0.01 || (Math.abs(v - best.score) <= 0.01 && dist < Math.abs(start + best.j - this.position));
          if (better) best = { score: v, j, matches: mc };
        }
      }
    }
    if (best.j < 0) return null;
    const pos = start + best.j;
    const jump = pos - this.position;
    // Confidence gates: need 2 matching words normally, 3 to jump far ahead, and never move back more than a
    // couple of words (re-reading a phrase shouldn't yank the script backwards).
    if (best.matches < 2) return null;
    if (jump > 12 && best.matches < 3) return null;
    if (jump < -2) return null;
    return Math.min(pos, this.words.length);
  }
}
