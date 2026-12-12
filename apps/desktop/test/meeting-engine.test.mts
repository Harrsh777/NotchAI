import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { ChatEvent, ChatTurn } from "../src/shared/types";
import type { TranscriberHandlers, AudioSource } from "../src/renderer/src/lib/transcriber";

/**
 * The meeting engine end to end, with a fake transcriber (we drive "what the call said") and a fake chat
 * bridge (we see what would be sent to the model and stream a reply back).
 */

interface Fake {
  source: AudioSource;
  h: TranscriberHandlers;
  started: boolean;
  stopped: boolean;
  aborted: boolean;
}
const fakes: Fake[] = [];
const chats: { id: string; mode: string; turns: ChatTurn[] }[] = [];
const cancelled: string[] = [];
const saved: { text: string; source: string }[] = [];
let chatHandler: (e: ChatEvent) => void = () => {};

(globalThis as any).window = {
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
  notch: {
    store: { addNote: async (text: string, source: string) => void saved.push({ text, source }) },
    ai: {
      chat: (id: string, mode: string, turns: ChatTurn[]) => chats.push({ id, mode, turns }),
      cancel: (id: string) => cancelled.push(id),
      onChat: (cb: (e: ChatEvent) => void) => ((chatHandler = cb), () => {}),
    },
  },
};

const M = await import("../src/renderer/src/lib/meeting");

M.meetingDeps.transcriber = (h, source) => {
  const f: Fake = { source, h, started: false, stopped: false, aborted: false };
  fakes.push(f);
  return {
    start: async () => void (f.started = true),
    stop: () => void (f.stopped = true),
    abort: () => void (f.aborted = true),
  };
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sys = () => [...fakes].reverse().find((f) => f.source === "system")!;
const lastChat = () => chats[chats.length - 1];
const reply = (id: string, ...parts: string[]) => {
  for (const text of parts) chatHandler({ id, type: "delta", text });
  chatHandler({ id, type: "done" });
};

function begin() {
  M.start();
  sys().h.onState?.("listening");
}

beforeEach(() => {
  M.setAnswerMine(false);
  M.stop();
  M.clearMeeting();
  M.setAuto(true);
  M.setMic(false);
  M.setMeetingContext("");
  M.meetingTiming.soft = 50_000;
  M.meetingTiming.hard = 58_000;
  fakes.length = chats.length = cancelled.length = 0;
});

test("Listen starts the system-sound transcriber and goes live once connected", () => {
  M.start();
  assert.equal(M.meetingState().status, "connecting");
  assert.equal(fakes.length, 1);
  assert.equal(sys().source, "system");
  assert.equal(sys().started, true);
  sys().h.onState?.("listening");
  assert.equal(M.meetingState().status, "listening");
});

test("what the other side says appears live, then settles into the transcript", () => {
  begin();
  sys().h.onPartial?.("so today we are going to");
  assert.equal(M.meetingState().partialThem, "so today we are going to");
  sys().h.onFinal?.("So today we are going to talk about search.");
  const s = M.meetingState();
  assert.equal(s.partialThem, "");
  assert.deepEqual(s.lines.map((l) => [l.who, l.text]), [["them", "So today we are going to talk about search."]]);
  assert.equal(chats.length, 0, "a statement is not answered");
});

test("a question in the call is answered, streamed, and the prompt has the question and context", async () => {
  M.setMeetingContext("Backend engineer interviewing for an ML role");
  begin();
  sys().h.onFinal?.("Let's talk about search.");
  sys().h.onFinal?.("What is RAG?");
  const s1 = M.meetingState();
  assert.equal(s1.answers.length, 1);
  assert.equal(s1.answers[0].state, "thinking");
  assert.equal(chats.length, 1);
  const text = lastChat().turns[0].text;
  assert.match(text, /What is RAG\?$/);
  assert.match(text, /Them: Let's talk about search\./);
  assert.match(text, /interviewing for an ML role/);

  await sleep(15);
  chatHandler({ id: lastChat().id, type: "delta", text: "**RAG** is retrieval-augmented generation" });
  const s2 = M.meetingState().answers[0];
  assert.equal(s2.state, "streaming");
  assert.ok((s2.firstWordMs ?? -1) >= 10, "time to first word is recorded");
  reply(lastChat().id, ": it fetches documents first.");
  const s3 = M.meetingState().answers[0];
  assert.equal(s3.state, "done");
  assert.equal(s3.text, "**RAG** is retrieval-augmented generation: it fetches documents first.");
});

test("a question that is still being spoken is answered early, and only once", async () => {
  begin();
  sys().h.onPartial?.("What is RAG?");
  assert.equal(chats.length, 0, "waits a beat in case the speaker keeps going");
  await sleep(380);
  assert.equal(chats.length, 1);
  sys().h.onFinal?.("What is RAG?");
  assert.equal(chats.length, 1, "the final version of the same question is not asked again");
  assert.equal(M.meetingState().answers.length, 1);
});

test("a changing partial restarts the wait instead of answering half a question", async () => {
  begin();
  sys().h.onPartial?.("What is RAG?");
  await sleep(150);
  sys().h.onPartial?.("What is RAG and why do we use it?");
  await sleep(150);
  assert.equal(chats.length, 0);
  await sleep(250);
  assert.equal(chats.length, 1);
  assert.match(lastChat().turns[0].text, /What is RAG and why do we use it\?$/);
});

test("if the speaker keeps going after we started, the fuller question replaces the first", async () => {
  begin();
  sys().h.onPartial?.("What is RAG?");
  await sleep(380);
  assert.equal(chats.length, 1);
  const first = lastChat().id;
  sys().h.onFinal?.("What is RAG and how does it reduce hallucinations?");
  assert.equal(chats.length, 2);
  assert.ok(cancelled.includes(first), "the half-asked answer is cancelled");
  const a = M.meetingState().answers;
  assert.equal(a.length, 1, "and removed, not left beside the new one");
  assert.equal(a[0].question, "What is RAG and how does it reduce hallucinations?");
});

test("chit-chat is ignored; the user's own mic is never answered", () => {
  M.setMic(true);
  begin();
  sys().h.onFinal?.("Can you hear me?");
  sys().h.onFinal?.("Any other questions?");
  const mic = fakes.find((f) => f.source === "mic")!;
  mic.h.onFinal?.("What is RAG?");
  assert.equal(chats.length, 0);
  assert.deepEqual(M.meetingState().lines.map((l) => l.who), ["them", "them", "you"]);
});

test("a second, different question closes the first card instead of leaving it streaming", () => {
  begin();
  sys().h.onFinal?.("What is RAG?");
  const firstId = lastChat().id;
  chatHandler({ id: firstId, type: "delta", text: "RAG is" });
  sys().h.onFinal?.("How does a vector database work?");
  assert.ok(cancelled.includes(firstId));
  const [newer, older] = M.meetingState().answers;
  assert.equal(newer.state, "thinking");
  assert.equal(older.state, "done", "what was written is kept and the card is closed");
  assert.equal(older.text, "RAG is");
  chatHandler({ id: firstId, type: "delta", text: " late" }); // a stray event from the cancelled stream
  assert.equal(M.meetingState().answers[1].text, "RAG is");
});

test("with Auto-answer off nothing is asked until the user presses Answer now", () => {
  M.setAuto(false);
  begin();
  sys().h.onFinal?.("What is RAG?");
  assert.equal(chats.length, 0);
  assert.equal(M.answerNow(), true);
  assert.equal(chats.length, 1);
  assert.match(lastChat().turns[0].text, /What is RAG\?$/);
  assert.equal(M.meetingState().answers[0].auto, false);
});

test("Answer now says so when nothing has been heard", () => {
  begin();
  assert.equal(M.answerNow(), false);
});

test("a typed question is answered even if it repeats the last one", () => {
  begin();
  sys().h.onFinal?.("What is RAG?");
  reply(lastChat().id, "x");
  M.askTyped("What is RAG?");
  assert.equal(chats.length, 2);
});

test("a model error shows on the card and the meeting keeps listening", () => {
  begin();
  sys().h.onFinal?.("What is RAG?");
  chatHandler({ id: lastChat().id, type: "error", message: "Add your API key in Settings → AI model." });
  const a = M.meetingState().answers[0];
  assert.equal(a.state, "error");
  assert.match(a.error!, /API key/);
  assert.equal(M.meetingState().status, "listening");
});

test("a dropped connection reconnects by itself and keeps the transcript", async () => {
  begin();
  sys().h.onFinal?.("Welcome everyone.");
  const before = fakes.length;
  sys().h.onError?.("Lost connection to the speech service.");
  assert.equal(M.meetingState().status, "reconnecting");
  await sleep(1150);
  assert.equal(fakes.length, before + 1, "a new transcriber is started");
  assert.equal(sys().source, "system");
  sys().h.onState?.("listening");
  assert.equal(M.meetingState().status, "listening");
  assert.equal(M.meetingState().lines.length, 1);
});

test("a blocked capture stops with a clear message instead of retrying forever", () => {
  M.start();
  sys().h.onError?.("Couldn't capture the PC's sound. System audio capture isn't available on this device.");
  const s = M.meetingState();
  assert.equal(s.status, "idle");
  assert.match(s.error!, /isn't available/);
});

test("signed-out users get the sign-in message and the session ends", () => {
  M.start();
  sys().h.onError?.("Sign in to use NotchAI.");
  assert.equal(M.meetingState().status, "idle");
});

test("sound is reported once it is heard", () => {
  begin();
  assert.equal(M.meetingState().heard, false);
  sys().h.onLevel?.(0.0005);
  assert.equal(M.meetingState().heard, false);
  sys().h.onLevel?.(0.05);
  assert.equal(M.meetingState().heard, true);
});

test("the mic can be switched on and off during the meeting without touching the call transcript", () => {
  begin();
  assert.equal(fakes.filter((f) => f.source === "mic").length, 0);
  M.setMic(true);
  const mic = fakes.find((f) => f.source === "mic")!;
  assert.equal(mic.started, true);
  mic.h.onPartial?.("yes sure");
  assert.equal(M.meetingState().partialYou, "yes sure");
  M.setMic(false);
  assert.equal(mic.stopped, true);
  assert.equal(M.meetingState().partialYou, "");
  assert.equal(M.meetingState().status, "listening");
});

test("Stop ends listening, closes any unfinished answer and cancels it", () => {
  begin();
  sys().h.onFinal?.("What is RAG?");
  const id = lastChat().id;
  chatHandler({ id, type: "delta", text: "RAG is" });
  M.stop();
  const s = M.meetingState();
  assert.equal(s.status, "idle");
  assert.equal(sys().stopped, true);
  assert.ok(cancelled.includes(id));
  assert.equal(s.answers[0].state, "done");
  M.ask("What is RAG?", false);
  assert.equal(chats.length, 1, "nothing is asked once stopped");
});

test("listeners hear about questions and finished answers (the notch pops open from these)", () => {
  const asked: string[] = [];
  const answered: string[] = [];
  const off1 = M.onMeetingAsk((a) => asked.push(a.question));
  const off2 = M.onMeetingAnswered((a) => answered.push(a.text));
  begin();
  sys().h.onFinal?.("What is RAG?");
  reply(lastChat().id, "Retrieval-augmented generation.");
  off1();
  off2();
  assert.deepEqual(asked, ["What is RAG?"]);
  assert.deepEqual(answered, ["Retrieval-augmented generation."]);
});

// ---------- rolling one-minute sessions ----------

const systems = () => fakes.filter((f) => f.source === "system");

test("after about a minute, a fresh session takes over before the old one is dropped", async () => {
  M.meetingTiming.soft = 60;
  M.meetingTiming.hard = 400;
  begin();
  const first = sys();
  sys().h.onFinal?.("Welcome everyone.");
  await sleep(90);
  assert.equal(systems().length, 2, "a replacement is started at a pause");
  assert.equal(first.aborted, false, "the old session keeps listening while the new one connects");
  const second = systems()[1];
  second.h.onFinal?.("this must be ignored, the old session is still in charge");
  assert.equal(M.meetingState().lines.length, 1);
  first.h.onFinal?.("Still heard by the old session.");
  assert.equal(M.meetingState().lines.length, 2);
  second.h.onState?.("listening");
  assert.equal(first.aborted, true, "only now is the old one dropped");
  assert.equal(M.meetingState().status, "listening");
  second.h.onFinal?.("Now the new session writes the transcript.");
  assert.equal(M.meetingState().lines.length, 3);
});

test("the swap waits for the end of a sentence", async () => {
  M.meetingTiming.soft = 60;
  M.meetingTiming.hard = 5000;
  begin();
  sys().h.onPartial?.("and the third thing we need to cover is");
  await sleep(100);
  assert.equal(systems().length, 1, "mid-sentence: not yet");
  sys().h.onFinal?.("And the third thing we need to cover is pricing.");
  assert.equal(systems().length, 2, "sentence over: swap now");
});

test("if nobody ever pauses, the swap still happens at the hard limit and nothing half-heard is lost", async () => {
  M.meetingTiming.soft = 60;
  M.meetingTiming.hard = 150;
  begin();
  const first = sys();
  first.h.onPartial?.("and we keep talking without a break about");
  await sleep(200);
  assert.equal(systems().length, 2);
  systems()[1].h.onState?.("listening");
  assert.equal(first.aborted, true);
  assert.deepEqual(M.meetingState().lines.map((l) => l.text), ["and we keep talking without a break about"]);
  assert.equal(M.meetingState().partialThem, "");
});

test("a sentence both sessions heard is written once", () => {
  M.meetingTiming.soft = 20;
  M.meetingTiming.hard = 5000;
  begin();
  sys().h.onFinal?.("So retrieval fetches the documents first.");
  return sleep(50).then(() => {
    const second = systems()[1];
    second.h.onState?.("listening");
    second.h.onFinal?.("retrieval fetches the documents first");
    second.h.onFinal?.("Then the model writes the answer.");
    assert.deepEqual(M.meetingState().lines.map((l) => l.text), ["So retrieval fetches the documents first.", "Then the model writes the answer."]);
  });
});

test("the swap keeps happening for as long as the meeting runs", async () => {
  M.meetingTiming.soft = 30;
  M.meetingTiming.hard = 5000;
  begin();
  for (let i = 0; i < 3; i++) {
    const before = systems().length;
    sys().h.onFinal?.(`Sentence number ${i} about something.`);
    await sleep(60);
    assert.equal(systems().length, before + 1, `round ${i}`);
    systems()[systems().length - 1].h.onState?.("listening");
  }
  assert.equal(M.meetingState().status, "listening");
  assert.equal(M.meetingState().lines.length, 3);
});

test("a replacement that can't connect leaves the current session running", async () => {
  M.meetingTiming.soft = 30;
  M.meetingTiming.hard = 5000;
  begin();
  const first = sys();
  first.h.onFinal?.("Hello there everyone.");
  await sleep(60);
  systems()[1].h.onError?.("Lost connection to the speech service.");
  assert.equal(first.aborted, false);
  assert.equal(M.meetingState().status, "listening");
  first.h.onFinal?.("Still working fine.");
  assert.equal(M.meetingState().lines.length, 2);
});

test("stopping during a swap drops the connecting session too", async () => {
  M.meetingTiming.soft = 30;
  M.meetingTiming.hard = 5000;
  begin();
  sys().h.onFinal?.("Hello there everyone.");
  await sleep(60);
  const second = systems()[1];
  M.stop();
  assert.equal(second.aborted, true);
  assert.equal(systems()[0].stopped, true);
  assert.equal(M.meetingState().status, "idle");
});


test("notes mode (started by the detector) keeps the transcript but does not answer questions", () => {
  M.autoStartNotes();
  sys().h.onState?.("listening");
  assert.equal(M.meetingState().auto, false);
  sys().h.onFinal?.("What is RAG?");
  assert.equal(chats.length, 0);
  assert.equal(M.meetingState().lines.length, 1);
});

test("Active meeting hearing turns answering on, both when idle and during a notes session", () => {
  M.setAuto(false);
  M.activate();
  assert.equal(M.meetingState().status, "connecting");
  assert.equal(M.meetingState().auto, true);
  M.stop();
  M.autoStartNotes();
  sys().h.onState?.("listening");
  assert.equal(M.meetingState().auto, false);
  const before = fakes.length;
  M.activate();
  assert.equal(M.meetingState().auto, true);
  assert.equal(fakes.length, before, "no second session is opened");
  sys().h.onFinal?.("What is RAG?");
  assert.equal(chats.length, 1);
});

test("when the detected call ends, a detector-started session stops and notes are written and saved", async () => {
  saved.length = 0;
  M.setDetected({ app: "Google Meet", title: "Meet - abc-defg-hij", since: Date.now() });
  M.autoStartNotes();
  sys().h.onState?.("listening");
  sys().h.onFinal?.("Welcome everyone, today we decide the launch date.");
  sys().h.onFinal?.("We agreed to launch on Friday and Priya will send the invite.");
  M.setDetected(null);
  assert.equal(M.meetingState().status, "idle");
  await sleep(1700);
  assert.equal(M.meetingState().notes.state, "writing");
  const c = lastChat();
  assert.match(c.turns[0].text, /Meeting app: Google Meet/);
  assert.match(c.turns[0].text, /Them: We agreed to launch on Friday/);
  reply(c.id, "## Summary\nLaunch on Friday.", "\n## Action items\n- Priya sends the invite");
  const n = M.meetingState().notes;
  assert.equal(n.state, "done");
  await sleep(10);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].source, "ai");
  assert.match(saved[0].text, /Meeting notes · Google Meet/);
  assert.match(saved[0].text, /Priya sends the invite/);
  assert.equal(M.meetingState().notes.saved, true);
});

test("a call that ends does not stop a session the user started themselves", () => {
  M.setDetected({ app: "Zoom", title: "Zoom Meeting", since: Date.now() });
  begin();
  M.setDetected(null);
  assert.equal(M.meetingState().status, "listening");
});

test("Make notes needs something to summarise", () => {
  assert.equal(M.makeNotes(), false);
  assert.equal(chats.length, 0);
});

test("with Answer me too on (and the mic on), a question the user says out loud is answered; with the mic off it is not", () => {
  M.setAnswerMine(true);
  begin();
  const mic = () => [...fakes].reverse().find((f) => f.source === "mic");
  sys().h.onFinal?.("Welcome everyone.");
  M.setMic(true);
  mic()!.h.onFinal?.("What is RAG?");
  assert.equal(chats.length, 1);
  M.setMic(false);
  mic()!.h.onFinal?.("How does a vector database work?");
  assert.equal(chats.length, 1, "mic off: not asked");
});
