import { test } from "node:test";
import assert from "node:assert/strict";
import { PERSONAS, setupPrompt, speakable, takeSentences } from "../src/renderer/src/lib/rehearse";

test("every persona has a role and opener", () => {
  assert.deepEqual(PERSONAS.map((p) => p.id), ["investor", "client", "audience", "debate"]);
  for (const p of PERSONAS) assert.ok(p.role && p.opener && p.blurb);
});

test("setup prompt carries persona, intensity and context, and ends at the user's words", () => {
  const s = setupPrompt({ persona: "investor", intensity: "brutal", context: "Invoice tool" });
  assert.match(s, /venture investor/);
  assert.match(s, /relentless/);
  assert.match(s, /Invoice tool/);
  assert.ok(s.trimEnd().endsWith("THE USER SPEAKS:"));
  assert.doesNotMatch(setupPrompt({ persona: "client", intensity: "friendly", context: "  " }), /Background the user shared/);
});

test("setup prompt caps very long context", () => {
  const s = setupPrompt({ persona: "debate", intensity: "tough", context: "x".repeat(50_000) });
  assert.ok(s.length < 6000);
});

test("speakable strips markdown, links and stage directions", () => {
  assert.equal(speakable("**Great** point. See [this](http://x.com) now."), "Great point. See this now.");
  assert.equal(speakable("- one\n- two"), "one two");
  assert.equal(speakable("(sighs) Fair enough."), "Fair enough.");
});

test("takeSentences emits complete sentences and keeps the unfinished tail", () => {
  const a = takeSentences("What is your churn? And how do you");
  assert.deepEqual(a.sentences, ["What is your churn?"]);
  assert.equal(a.rest, "And how do you");
  const b = takeSentences(a.rest + " price it?", true);
  assert.deepEqual(b.sentences, ["And how do you price it?"]);
  assert.equal(b.rest, "");
});

test("takeSentences does not split decimals or abbreviations mid-number", () => {
  const r = takeSentences("Growth was 3.5 percent last year. Why so low?", true);
  assert.deepEqual(r.sentences, ["Growth was 3.5 percent last year.", "Why so low?"]);
});

test("takeSentences waits on text with no sentence end, then forces a long run out", () => {
  assert.deepEqual(takeSentences("Tell me more about").sentences, []);
  const long = "word ".repeat(80);
  const r = takeSentences(long);
  assert.ok(r.sentences.length === 1 && r.rest.length < long.length);
});
