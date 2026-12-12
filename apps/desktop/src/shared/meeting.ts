import type { ChatTurn } from "./types";

/**
 * Meeting copilot logic that needs no Electron or DOM: deciding whether something said in a call is a question
 * worth answering, de-duplicating it, and building the prompt. Kept pure so it is unit-tested.
 */

export interface MeetingLine {
  id: string;
  who: "them" | "you";
  text: string;
  at: number;
}

const FILLER = /^(?:so|and|okay|ok|right|well|um+|uh+|hmm+|now|alright|actually|just|then|but|yeah|yes|sure|great|thanks|thank you)\b[\s,.-]*/i;
const WH = /^(?:what|what's|whats|why|how|how's|when|where|who|whom|whose|which)\b/i;
const AUX = /^(?:is|are|am|was|were|do|does|did|can|could|would|will|should|shall|has|have|had|may|might)\b/i;
const ASK = /^(?:explain|define|describe|tell me|walk me through|give me|compare|summari[sz]e|elaborate|clarify|differentiate|list|name)\b/i;

/** Chit-chat that sounds like a question but is not for an assistant. */
const SMALL_TALK: RegExp[] = [
  /\b(?:can|could) (?:you|everyone|anyone|u) (?:all )?(?:hear|see) (?:me|us|my|the|that|this|it)\b/i,
  /\b(?:can|could) (?:you|everyone|anyone|u) (?:hear|see)\b/i,
  /\bare you (?:there|here|still there|muted|with us|ready)\b/i,
  /\bhow(?:'s| is| are) (?:it going|everyone|you|u|things|your day|your week)\b/i,
  /\bis everyone (?:here|in|ready|on)\b/i,
  /\b(?:am i|are we|is it) (?:audible|visible|muted|recording)\b/i,
  /\b(?:does|do) (?:that|this|it|everything) (?:make|look|sound|work)s? (?:sense|good|fine|ok|okay|right)\b/i,
  /\bmake sense\b/i,
  /\b(?:any|does anyone have|do you have|got any|are there any) (?:other |more |further )?questions\b/i,
  /\b(?:should we|shall we|can we|could we|may we) (?:start|begin|get started|continue|move on|proceed|wrap up|take a break|call it)\b/i,
  /\b(?:do you|would you) mind\b/i,
  /\bhow (?:was|is|did) your (?:weekend|day|night|trip|holiday|vacation)\b/i,
  /\bwho(?:'s| is) (?:next|here|joining|missing)\b/i,
  /\bwhat(?:'s| is) (?:your name|up)\b/i,
  /\bwhere are you (?:from|based|located)\b/i,
];

const TAG_END = /\b(?:right|okay|ok|yeah|correct|yes|no|huh|isn't it|aren't you|don't you|doesn't it)\s*\?+\s*$/i;

const clean = (text: string) => text.replace(/\s+/g, " ").trim();

function stripFillers(text: string): string {
  let t = clean(text);
  for (let i = 0; i < 4; i++) {
    const next = t.replace(FILLER, "");
    if (next === t) break;
    t = next;
  }
  return t;
}

const wordCount = (t: string) => (t.match(/[\p{L}\p{N}']+/gu) ?? []).length;

/** True when `text` (one utterance) reads like a question or request for an explanation. */
export function looksLikeQuestion(text: string): boolean {
  const t = stripFillers(text);
  const words = wordCount(t);
  if (words < 3) return false;
  if (SMALL_TALK.some((r) => r.test(t))) return false;
  const marked = /\?\s*$/.test(t);
  if (marked) {
    // "That works, right?" is a tag, not a question for the assistant.
    if (TAG_END.test(t) && words <= 6) return false;
    return true;
  }
  // Speech-to-text does not always add the question mark, so recognise the usual openings.
  if (WH.test(t)) return true; // "what is rag": three words are enough
  return words >= 4 && (AUX.test(t) || ASK.test(t));
}

/** The question inside an utterance: "Okay thanks. So what is RAG?" -> "what is RAG?". */
export function extractQuestion(text: string): string | null {
  const t = clean(text);
  if (!t) return null;
  const parts = t.split(/(?<=[.!?])\s+/).filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    if (!looksLikeQuestion(parts[i])) continue;
    return stripFillers(parts[i]);
  }
  return null;
}

const norm = (t: string) => (t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");

/** Same question, ignoring punctuation and case; a partial result matches the final one it grew into. */
export function sameQuestion(a: string, b: string): boolean {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return long.startsWith(short) && short.length / long.length >= 0.8;
}

/** `longer` is `shorter` plus more words (the speaker kept going after we already started answering). */
export function extendsQuestion(shorter: string, longer: string): boolean {
  const x = norm(shorter);
  const y = norm(longer);
  return !!x && y.length > x.length && y.startsWith(x);
}

/**
 * True when `text` only repeats what the last couple of lines already say. Used right after one speech session
 * hands over to the next, which both heard the same last second of audio.
 */
export function repeatsRecent(text: string, lines: MeetingLine[], count = 3): boolean {
  const x = norm(text);
  if (!x) return true;
  return lines
    .filter((l) => l.who === "them")
    .slice(-count)
    .some((l) => {
      const y = norm(l.text);
      return !!y && y.includes(x); // the new text is (part of) a line we already have
    });
}

export interface TranscriptOptions {
  maxChars?: number;
  maxLines?: number;
  maxAgeMs?: number;
  now?: number;
}

/** The last stretch of the call, oldest first, as "Them: ..." / "You: ..." lines. */
export function recentTranscript(lines: MeetingLine[], o: TranscriptOptions = {}): string {
  const { maxChars = 1400, maxLines = 14, maxAgeMs = 3 * 60_000, now = Date.now() } = o;
  const out: string[] = [];
  let size = 0;
  for (let i = lines.length - 1; i >= 0 && out.length < maxLines; i--) {
    const l = lines[i];
    if (now - l.at > maxAgeMs) break;
    const row = `${l.who === "you" ? "You" : "Them"}: ${l.text}`;
    if (size + row.length > maxChars && out.length) break;
    out.push(row);
    size += row.length + 1;
  }
  return out.reverse().join("\n");
}

/** Everything the other side said in the last `seconds`, for the "Answer now" button. */
export function lastSpoken(lines: MeetingLine[], seconds = 30, now = Date.now()): string {
  const out: string[] = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (l.who !== "them") continue;
    if (now - l.at > seconds * 1000) break;
    out.push(l.text);
  }
  return out.reverse().join(" ").trim();
}

const RULES = [
  "You are a live meeting copilot. The user is on a video call and glances at a tiny display, so they need the answer at once.",
  "Answer the question directly, as something the user could say out loud. No greeting, no restating the question, no sign-off.",
  "Length: 1 to 3 short sentences, at most 45 words. Put the key term in **bold**. Add at most 3 very short bullets only if the question asks for steps or a list.",
  "The transcript comes from speech recognition and may contain errors or mis-heard terms: silently use the most likely meaning (for example 'rag' in a tech call is RAG, retrieval-augmented generation).",
  "If the question depends on facts you cannot know (the company's own numbers, private documents), say so in one short sentence and give the most useful general answer.",
];

/** The single user turn sent to the model for one detected question. */
export function buildMeetingTurns(o: { question: string; transcript: string; context?: string }): ChatTurn[] {
  const ctx = (o.context ?? "").trim().slice(0, 600);
  const parts = [
    RULES.join("\n"),
    ctx ? `About the user and this meeting:\n${ctx}` : "",
    o.transcript ? `Recent conversation (oldest first):\n${o.transcript}` : "",
    `The question to answer now:\n${clean(o.question)}`,
  ].filter(Boolean);
  return [{ role: "user", text: parts.join("\n\n") }];
}

export const MEETING_LIMITS = { lines: 240, answers: 40 } as const;
