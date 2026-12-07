import { strict as assert } from "node:assert";
import { test } from "node:test";
import { parseScript, ScriptFollower, wordCount } from "../src/renderer/src/lib/script.ts";

const SCRIPT = `Hi, I'm NotchAI. I live right under your camera, so you can read this and still look your audience in the eye.

Turn on **voice follow** and I'll scroll as you speak. Pause, and I'll wait for you.`;

test("parses emphasis and paragraphs", () => {
  const w = parseScript(SCRIPT);
  const voice = w.find((x) => x.norm === "voice")!;
  const follow = w.find((x) => x.norm === "follow")!;
  assert.equal(voice.emphasis, true);
  assert.equal(follow.emphasis, true);
  assert.equal(w.find((x) => x.norm === "and" && x.paragraph === 1)!.emphasis, false);
  assert.equal(w.filter((x) => x.paragraph === 1)[0].text, "Turn");
  assert.equal(wordCount("**Hello** world, again!"), 3);
});

test("follows partial results, half words and mis-hearings", () => {
  const words = parseScript(SCRIPT);
  const f = new ScriptFollower(words);
  f.update("Hi I'm notch", false);
  assert.ok(f.position >= 2, `pos ${f.position}`);
  f.update("Hi I'm notch AI I live right under your cam", false);
  const idxCamera = words.findIndex((w) => w.norm === "camera");
  assert.equal(f.position, idxCamera); // "cam" is too short to trust; waits on "camera"
  f.update("Hi I'm notch AI I live right under your camera.", true);
  f.update("so you can reed this and still look", false); // "reed" mis-heard
  assert.equal(f.position, words.findIndex((w) => w.norm === "look") + 1);
});

test("skipping a sentence jumps ahead, a single stray word does not", () => {
  const words = parseScript(SCRIPT);
  const f = new ScriptFollower(words);
  f.update("hi I'm notch AI", true);
  const before = f.position;
  f.update("um", false);
  assert.equal(f.position, before);
  f.update("turn on voice follow and I'll scroll", false);
  assert.equal(f.position, words.findIndex((w) => w.norm === "scroll") + 1);
});

test("ad-libs do not move the position", () => {
  const words = parseScript(SCRIPT);
  const f = new ScriptFollower(words);
  f.update("hi I'm notch AI I live right under your camera", true);
  const p = f.position;
  f.update("by the way that is pretty cool honestly", true);
  assert.equal(f.position, p);
  f.update("so you can read this", false);
  assert.equal(f.position, words.findIndex((w) => w.norm === "this") + 1);
});
