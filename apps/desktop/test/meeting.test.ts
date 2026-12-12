import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMeetingTurns, extendsQuestion, extractQuestion, lastSpoken, looksLikeQuestion, recentTranscript, repeatsRecent, sameQuestion, type MeetingLine } from "../src/shared/meeting";

test("real questions are detected, with or without a question mark", () => {
  for (const q of [
    "What is RAG?",
    "what is rag",
    "Can you explain how vector databases work?",
    "How does retrieval augmented generation reduce hallucinations",
    "Why did we choose Postgres over Mongo?",
    "Explain the difference between TCP and UDP",
    "Is it better to use Redis or Memcached here?",
    "Okay, so what's the time complexity of quicksort?",
  ]) {
    assert.equal(looksLikeQuestion(q), true, q);
  }
});

test("chit-chat and statements are not answered", () => {
  for (const q of [
    "Can you hear me?",
    "Can everyone see my screen?",
    "Are you there?",
    "How are you doing today?",
    "Is everyone here?",
    "That makes sense, right?",
    "Does that make sense?",
    "Any other questions?",
    "Should we start?",
    "Okay thanks",
    "I think we should ship on Friday.",
    "What?",
    "Yeah right?",
  ]) {
    assert.equal(looksLikeQuestion(q), false, q);
  }
});

test("the question is pulled out of a longer utterance", () => {
  assert.equal(extractQuestion("Okay thanks. So what is RAG?"), "what is RAG?");
  assert.equal(extractQuestion("We shipped the thing last week."), null);
  assert.equal(extractQuestion("Quick one. What is RAG and why use it?"), "What is RAG and why use it?");
  assert.equal(extractQuestion("What is RAG? Also, can you hear me?"), "What is RAG?");
});

test("a partial result matches the final one it grew into", () => {
  assert.equal(sameQuestion("what is rag", "What is RAG?"), true);
  assert.equal(sameQuestion("What is RAG?", "What is a transformer?"), false);
  assert.equal(extendsQuestion("what is rag", "What is RAG and how does it work?"), true);
  assert.equal(extendsQuestion("What is RAG and how does it work?", "what is rag"), false);
});

const L = (who: "them" | "you", text: string, at: number): MeetingLine => ({ id: `${at}`, who, text, at });

test("the transcript context is recent, ordered and bounded", () => {
  const now = 1_000_000;
  const lines = [L("them", "ancient", now - 10 * 60_000), L("them", "Let's talk about search.", now - 20_000), L("you", "Sure.", now - 10_000), L("them", "What is RAG?", now - 1000)];
  assert.equal(recentTranscript(lines, { now }), "Them: Let's talk about search.\nYou: Sure.\nThem: What is RAG?");
  assert.equal(recentTranscript(lines, { now, maxLines: 1 }), "Them: What is RAG?");
  assert.equal(recentTranscript([], { now }), "");
});

test("'answer now' uses what the other side just said, not the user's own words", () => {
  const now = 1_000_000;
  const lines = [L("them", "Old news.", now - 120_000), L("them", "We need a way to", now - 8000), L("you", "Mm-hm.", now - 6000), L("them", "search our docs semantically", now - 4000)];
  assert.equal(lastSpoken(lines, 30, now), "We need a way to search our docs semantically");
});

test("the prompt carries the rules, context, transcript and the question", () => {
  const [t] = buildMeetingTurns({ question: "  what is   rag? ", transcript: "Them: what is rag?", context: "I'm a backend engineer." });
  assert.equal(t.role, "user");
  assert.match(t.text, /live meeting copilot/);
  assert.match(t.text, /backend engineer/);
  assert.match(t.text, /Recent conversation/);
  assert.ok(t.text.endsWith("what is rag?"));
});

test("text the next speech session re-hears is recognised as a repeat, new text is not", () => {
  const now = 1000;
  const lines = [L("them", "So the retrieval step fetches documents first.", now), L("you", "Right.", now)];
  assert.equal(repeatsRecent("the retrieval step fetches documents first", lines), true);
  assert.equal(repeatsRecent("Retrieval step fetches documents first.", lines), true);
  assert.equal(repeatsRecent("What is a vector database?", lines), false);
  assert.equal(repeatsRecent("Yes, so what is RAG?", [L("them", "Yes", now)]), false, "a longer new line is never dropped");
});
