import { useSyncExternalStore } from "react";
import { MEETING_LIMITS, buildMeetingTurns, extendsQuestion, extractQuestion, lastSpoken, recentTranscript, repeatsRecent, sameQuestion, type MeetingLine } from "../../../shared/meeting";
import { Transcriber, type AudioSource, type TranscriberHandlers } from "./transcriber";
import { uid } from "./hooks";

/**
 * Meeting copilot engine. One session lives at module level, so it keeps listening when the tile is closed and the
 * notch is collapsed. It listens to the PC's sound (the people on the call), optionally to the microphone too,
 * shows the live transcript, spots questions and streams an answer from the user's AI model.
 *
 *   system sound ─► Transcriber ─► partial/final text ─► question detector ─► chat (streamed) ─► answer cards
 */

export type MeetingStatus = "idle" | "connecting" | "listening" | "reconnecting";

export interface Answer {
  id: string;
  question: string;
  text: string;
  state: "thinking" | "streaming" | "done" | "error";
  error?: string;
  at: number;
  /** Milliseconds from asking to the first word. */
  firstWordMs?: number;
  /** Detected on its own (true) or asked by the user (false). */
  auto: boolean;
}

export interface MeetingState {
  status: MeetingStatus;
  error: string | null;
  lines: MeetingLine[];
  partialThem: string;
  partialYou: string;
  answers: Answer[];
  mic: boolean;
  /** Also answer questions the user says out loud (off by default: in a real call you ask other people, not the assistant). */
  answerMine: boolean;
  auto: boolean;
  /** True once any sound has come through, so the UI can tell "nothing playing" from "not capturing". */
  heard: boolean;
  startedAt: number | null;
  /** The call the detector sees right now (only while "Meeting detection" is on in Settings). */
  detected: DetectedMeeting | null;
  /** The notes written from the transcript. */
  notes: { state: "idle" | "writing" | "done" | "error"; text: string; error?: string; saved: boolean };
}

export interface DetectedMeeting {
  app: string;
  title: string;
  since: number;
}

const NO_NOTES: MeetingState["notes"] = { state: "idle", text: "", saved: false };

let state: MeetingState = {
  status: "idle",
  error: null,
  lines: [],
  partialThem: "",
  partialYou: "",
  answers: [],
  mic: false,
  answerMine: false,
  auto: true,
  heard: false,
  startedAt: null,
  detected: null,
  notes: NO_NOTES,
};
const subs = new Set<() => void>();
const set = (patch: Partial<MeetingState>) => {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
};

export const meetingState = () => state;
export function useMeeting(): MeetingState {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
    () => state,
  );
}

/** Fired when a question is picked up, so the notch can pop open to show the answer. */
const askListeners = new Set<(a: Answer) => void>();
export const onMeetingAsk = (fn: (a: Answer) => void) => {
  askListeners.add(fn);
  return () => void askListeners.delete(fn);
};
const doneListeners = new Set<(a: Answer) => void>();
export const onMeetingAnswered = (fn: (a: Answer) => void) => {
  doneListeners.add(fn);
  return () => void doneListeners.delete(fn);
};

/** Minimal surface the engine needs from a transcriber, so tests can inject a fake one. */
export interface TranscriberLike {
  start(): Promise<void>;
  stop(): void;
  abort(): void;
}
export const meetingDeps = {
  transcriber: (h: TranscriberHandlers, source: AudioSource): TranscriberLike => new Transcriber("dictation", h, source),
};

let context = "";
export const setMeetingContext = (text: string) => void (context = text);

// ---------- audio -> text ----------

let wanted = false;
let mic: TranscriberLike | null = null;
let retries = 0;
let retryTimer: number | undefined;
let micRetryTimer: number | undefined;
let stableTimer: number | undefined;

/**
 * Speech sessions are short on purpose. The call's sound goes through one session for about a minute; then a fresh
 * session is started *before* the old one is dropped, at a pause in the talk when possible, so nothing is lost and
 * no single session can hit a server-side time limit. A meeting can run for hours.
 */
export const SESSION_SOFT_MS = 50_000;
export const SESSION_HARD_MS = 58_000;
export const meetingTiming = { soft: SESSION_SOFT_MS, hard: SESSION_HARD_MS };

interface Segment {
  t: TranscriberLike | null;
}
let cur: Segment | null = null; // the session whose text we are using
let warm: Segment | null = null; // its replacement, connecting
let softTimer: number | undefined;
let hardTimer: number | undefined;
let rotateReady = false;
let overlapUntil = 0;

/** Errors that retrying won't fix. */
const FATAL = /blocked|denied|permission|isn't available|No system audio|sign in|plan|limit|quota|not signed/i;

function clearRotation() {
  window.clearTimeout(softTimer);
  window.clearTimeout(hardTimer);
  rotateReady = false;
}

function failed(message: string) {
  if (!wanted) return;
  if (FATAL.test(message) || retries >= 6) {
    stop();
    set({ error: message });
    return;
  }
  retries++;
  set({ status: "reconnecting", error: null });
  clearRotation();
  window.clearTimeout(retryTimer);
  retryTimer = window.setTimeout(() => wanted && launchSystem(), Math.min(1000 * retries, 5000));
}

function makeSegment(): Segment {
  const seg: Segment = { t: null };
  seg.t = meetingDeps.transcriber(
    {
      // Only the session in use writes the transcript; its replacement, still connecting, hears the same audio.
      onPartial: (text) => seg === cur && onPartial("them", text),
      onFinal: (text) => seg === cur && onFinal("them", text),
      onLevel: (v) => {
        if (v > 0.004 && !state.heard && (seg === cur || seg === warm)) set({ heard: true });
      },
      onState: (st) => {
        if (!wanted || st !== "listening") return;
        if (seg === warm) return handOver(seg);
        if (seg === cur) {
          retries = 0;
          set({ status: "listening", error: null });
          scheduleRotation();
        }
      },
      onError: (message) => {
        if (seg === warm) {
          // The replacement couldn't connect: keep the current session and try again shortly.
          warm = null;
          if (wanted && cur) {
            clearRotation();
            softTimer = window.setTimeout(() => ((rotateReady = true), beginRotation()), 3000);
          }
          return;
        }
        if (seg === cur) failed(message);
      },
    },
    "system",
  );
  return seg;
}

function launchSystem() {
  clearRotation();
  cur?.t?.abort();
  warm?.t?.abort();
  warm = null;
  cur = makeSegment();
  void cur.t!.start();
}

function scheduleRotation() {
  clearRotation();
  softTimer = window.setTimeout(() => {
    rotateReady = true;
    if (!state.partialThem) beginRotation(); // already between sentences
  }, meetingTiming.soft);
  hardTimer = window.setTimeout(beginRotation, meetingTiming.hard);
}

function beginRotation() {
  if (!wanted || !cur || warm) return;
  warm = makeSegment();
  void warm.t!.start();
}

/** The replacement is connected: switch over, keeping whatever the old session had half-heard. */
function handOver(next: Segment) {
  clearRotation(); // before the flush below, which must not start yet another rotation
  const old = cur;
  const pending = state.partialThem.trim();
  cur = next;
  warm = null;
  if (pending) onFinal("them", pending);
  old?.t?.abort();
  // The new session also heard the last second or two the old one already wrote down; skip those repeats.
  overlapUntil = Date.now() + 6000;
  scheduleRotation();
}

function launchMic() {
  mic?.abort();
  const t = meetingDeps.transcriber(
    {
      onPartial: (text) => onPartial("you", text),
      onFinal: (text) => onFinal("you", text),
      onError: (message) => {
        if (!wanted || !state.mic) return;
        // The mic is optional: a failure there never ends the meeting, it just turns the mic off.
        if (FATAL.test(message)) set({ mic: false, error: message });
        else {
          window.clearTimeout(micRetryTimer);
          micRetryTimer = window.setTimeout(() => wanted && state.mic && launchMic(), 2000);
        }
      },
    },
    "mic",
  );
  mic = t;
  void t.start();
}

function onPartial(who: "them" | "you", text: string) {
  if (who === "you") return set({ partialYou: text });
  set({ partialThem: text });
  // Speed: a question that has gone quiet is answered before the recogniser closes the sentence.
  window.clearTimeout(stableTimer);
  if (!state.auto) return;
  const q = extractQuestion(text);
  if (!q) return;
  const marked = /\?\s*$/.test(q);
  if (!marked && q.split(/\s+/).length < 4) return; // "what is the" could be the start of anything
  stableTimer = window.setTimeout(() => ask(q, true), marked ? 300 : 1100);
}

function onFinal(who: "them" | "you", text: string) {
  const t = text.trim();
  if (!t) return;
  if (who === "them" && Date.now() < overlapUntil && repeatsRecent(t, state.lines)) return set({ partialThem: "" });
  const line: MeetingLine = { id: uid(), who, text: t, at: Date.now() };
  const lines = [...state.lines, line].slice(-MEETING_LIMITS.lines);
  set(who === "them" ? { lines, partialThem: "" } : { lines, partialYou: "" });
  if (who === "you") {
    // Only when the user chose "Answer me too" (handy to try it alone); otherwise their own voice is just transcribed.
    const mine = state.auto && state.mic && state.answerMine ? extractQuestion(t) : null;
    if (mine) ask(mine, true);
    return;
  }
  if (rotateReady) beginRotation(); // a sentence just ended: a good moment to swap sessions
  window.clearTimeout(stableTimer);
  if (!state.auto) return;
  const q = extractQuestion(t);
  if (q) ask(q, true);
}

// ---------- questions -> answers ----------

const chatToAnswer = new Map<string, string>(); // chat id -> answer id
let subscribed = false;
let inflight: string | null = null;

function ensureChatSubscription() {
  if (subscribed) return;
  subscribed = true;
  window.notch.ai.onChat((ev) => {
    if (ev.id === notesChatId) {
      const patchNotes = (p: Partial<MeetingState["notes"]>) => set({ notes: { ...state.notes, ...p } });
      if (ev.type === "delta") patchNotes({ text: state.notes.text + ev.text });
      else if (ev.type === "error") {
        notesChatId = null;
        patchNotes({ state: "error", error: ev.message });
      } else if (ev.type === "done") {
        notesChatId = null;
        if (!state.notes.text.trim()) return patchNotes({ state: "error", error: "No notes came back. Try again." });
        patchNotes({ state: "done" });
        void saveNotes();
      }
      return;
    }
    const answerId = chatToAnswer.get(ev.id);
    if (!answerId) return;
    const patch = (fn: (a: Answer) => Answer) => set({ answers: state.answers.map((a) => (a.id === answerId ? fn(a) : a)) });
    if (ev.type === "delta") {
      patch((a) => ({ ...a, text: a.text + ev.text, state: "streaming", firstWordMs: a.firstWordMs ?? Date.now() - a.at }));
    } else if (ev.type === "error") {
      chatToAnswer.delete(ev.id);
      if (inflight === ev.id) inflight = null;
      patch((a) => ({ ...a, state: "error", error: ev.message }));
    } else if (ev.type === "done") {
      chatToAnswer.delete(ev.id);
      if (inflight === ev.id) inflight = null;
      let finished: Answer | undefined;
      patch((a) => (finished = { ...a, state: a.text ? "done" : "error", error: a.text ? undefined : "No answer came back. Try Answer now." }));
      if (finished) doneListeners.forEach((f) => f(finished!));
    }
  });
}

/** Stops the answer being written. What was already written stays, closed off, so no card hangs on "streaming". */
function cancelInflight() {
  if (!inflight) return;
  const answerId = chatToAnswer.get(inflight);
  window.notch.ai.cancel(inflight);
  chatToAnswer.delete(inflight);
  inflight = null;
  if (!answerId) return;
  set({
    answers: state.answers.map((a) =>
      a.id === answerId && (a.state === "thinking" || a.state === "streaming") ? { ...a, state: a.text ? "done" : "error", error: a.text ? undefined : "Replaced by a newer question." } : a,
    ),
  });
}

/** Ask the model. Used for detected questions and for the user's own "Answer now". */
export function ask(question: string, auto: boolean) {
  const q = question.trim();
  if (!q || state.status === "idle") return;
  const prev = state.answers[0];
  let replace = false;
  if (auto && prev && Date.now() - prev.at < 12_000) {
    // The same question (a partial result and then its final version) is answered once. If the speaker kept
    // going, the fuller question replaces the half-asked one.
    if (sameQuestion(prev.question, q) && !extendsQuestion(prev.question, q)) return;
    replace = extendsQuestion(prev.question, q) && prev.state !== "error";
  }
  ensureChatSubscription();
  cancelInflight();
  const answers = replace ? state.answers.slice(1) : state.answers;
  const answer: Answer = { id: uid(), question: q, text: "", state: "thinking", at: Date.now(), auto };
  const chatId = uid();
  chatToAnswer.set(chatId, answer.id);
  inflight = chatId;
  set({ answers: [answer, ...answers].slice(0, MEETING_LIMITS.answers) });
  askListeners.forEach((f) => f(answer));
  const turns = buildMeetingTurns({ question: q, transcript: recentTranscript(state.lines), context });
  window.notch.ai.chat(chatId, "general", turns);
}

/** "Answer now": answer what the other side said in the last half minute, even if it wasn't phrased as a question. */
export function answerNow(): boolean {
  const spoken = lastSpoken(state.lines, 30) || state.partialThem.trim();
  if (!spoken) return false;
  ask(extractQuestion(spoken) ?? spoken, false);
  return true;
}

/** Typed question during the call. */
export const askTyped = (text: string) => ask(text, false);

// ---------- control ----------

/** True when the current session was started by the meeting detector rather than by the user. */
let autoStarted = false;

/**
 * Must be called from a user gesture: capturing the PC's sound needs one (the detector runs it through the main
 * process with a gesture). "assist" answers questions as they are asked; "notes" only keeps the transcript.
 */
export function start(mode: "assist" | "notes" = "assist") {
  if (state.status !== "idle") return;
  wanted = true;
  retries = 0;
  autoStarted = false;
  // A new session starts a new set of notes (the old transcript stays until cleared).
  set({ status: "connecting", error: null, heard: false, startedAt: Date.now(), partialThem: "", partialYou: "", ...(mode === "notes" ? { auto: false } : {}), notes: NO_NOTES });
  launchSystem();
  if (state.mic) launchMic();
}

export function stop() {
  wanted = false;
  window.clearTimeout(retryTimer);
  window.clearTimeout(micRetryTimer);
  window.clearTimeout(stableTimer);
  clearRotation();
  warm?.t?.abort();
  warm = null;
  cur?.t?.stop(); // kept as `cur` until it closes, so the last words it flushes still land in the transcript
  mic?.stop();
  mic = null;
  cancelInflight();
  // Anything still being written is closed off, so no card stays "thinking" forever.
  set({
    status: "idle",
    partialThem: "",
    partialYou: "",
    startedAt: null,
    answers: state.answers.map((a) => (a.state === "thinking" || a.state === "streaming" ? { ...a, state: a.text ? "done" : "error", error: a.text ? undefined : "Stopped." } : a)),
  });
}

export function setMic(on: boolean) {
  set({ mic: on, ...(on ? {} : { partialYou: "" }) });
  if (state.status === "idle") return;
  if (on) launchMic();
  else {
    window.clearTimeout(micRetryTimer);
    mic?.stop();
    mic = null;
  }
}

export const setAuto = (on: boolean) => set({ auto: on });
export const setAnswerMine = (on: boolean) => set({ answerMine: on, ...(on && !state.mic && state.status !== "idle" ? {} : {}) });
export const clearMeeting = () => set({ lines: [], answers: [], partialThem: "", partialYou: "", error: null, notes: NO_NOTES });

/**
 * "Active meeting hearing": start listening to the PC's sound and answer questions as they are asked. If a
 * notes-only session is already running (started by the detector), it switches to answering.
 */
export function activate() {
  if (state.status === "idle") start("assist");
  set({ auto: true });
}

// ---------- notes ----------

let notesChatId: string | null = null;
let lastApp = "";

const NOTES_RULES = [
  "You write meeting notes from a speech-recognition transcript of a call. 'Them' is the other people on the call, 'You' is the user (when present).",
  "The transcript may contain recognition errors: silently use the most likely meaning.",
  "Output Markdown only, no preface. Use exactly these sections, skipping any that have nothing: ## Summary (2-3 sentences), ## Key points (bullets), ## Decisions (bullets), ## Action items (bullets, with who if said), ## Questions raised (bullets).",
  "Be faithful: do not invent names, numbers or commitments that are not in the transcript. Keep it short enough to read in 30 seconds.",
].join("\n");

/** The whole call as text, newest part kept when it is very long. */
export function fullTranscript(lines: MeetingLine[], maxChars = 14_000): string {
  const rows = lines.map((l) => `${l.who === "you" ? "You" : "Them"}: ${l.text}`);
  let out = rows.join("\n");
  if (out.length > maxChars) out = "(earlier part of the call omitted)\n" + out.slice(out.length - maxChars);
  return out;
}

/** Writes notes from the transcript so far (also works mid-call). Saved to Notes when done. */
export function makeNotes(): boolean {
  if (state.lines.length < 2 || state.notes.state === "writing") return false;
  ensureChatSubscription();
  const id = uid();
  notesChatId = id;
  const ctx = context.trim().slice(0, 600);
  const text = [NOTES_RULES, ctx ? `About the user and this meeting:\n${ctx}` : "", state.detected || lastApp ? `Meeting app: ${state.detected?.app ?? lastApp}` : "", `Transcript:\n${fullTranscript(state.lines)}`].filter(Boolean).join("\n\n");
  set({ notes: { state: "writing", text: "", saved: false } });
  window.notch.ai.chat(id, "general", [{ role: "user", text }]);
  return true;
}

async function saveNotes() {
  const body = state.notes.text.trim();
  if (!body || state.notes.saved) return;
  const when = new Date(state.startedAt ?? state.lines[0]?.at ?? Date.now());
  const head = `**Meeting notes${state.detected || lastApp ? ` · ${state.detected?.app ?? lastApp}` : ""} · ${when.toLocaleDateString("en", { day: "numeric", month: "short" })} ${when.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" })}**`;
  try {
    await window.notch.store.addNote(`${head}\n\n${body}`, "ai");
    set({ notes: { ...state.notes, saved: true } });
  } catch {
    // Notes need a signed-in account; the text stays on screen so it can still be copied.
    set({ notes: { ...state.notes, saved: false, error: "Couldn't save to Notes. Sign in to keep them. You can still copy the text." } });
  }
}

// ---------- detection ----------

const detectListeners = new Set<(m: DetectedMeeting | null) => void>();
export const onMeetingDetected = (fn: (m: DetectedMeeting | null) => void) => {
  detectListeners.add(fn);
  return () => void detectListeners.delete(fn);
};

/** The detector says a call started or ended (null). */
export function setDetected(m: DetectedMeeting | null) {
  const prev = state.detected;
  if (m) lastApp = m.app;
  set({ detected: m });
  if (!prev && m) detectListeners.forEach((f) => f(m));
  if (prev && !m) {
    // The call ended. A session the detector started ends with it, and the notes get written.
    if (autoStarted && state.status !== "idle") {
      stop();
      window.setTimeout(() => void makeNotes(), 1500); // let the last words land in the transcript first
    }
    detectListeners.forEach((f) => f(null));
  }
}

/** Called by the main process (with a user gesture) when a call begins and "Take notes automatically" is on. */
export function autoStartNotes() {
  if (state.status !== "idle") return;
  start("notes");
  autoStarted = true;
}
