import { strict as assert } from "node:assert";
import { test } from "node:test";
import { parseIntent } from "../src/renderer/src/lib/intents.ts";

test("notes", () => {
  assert.deepEqual(parseIntent("Hey Luma, save this"), { kind: "note", text: "" });
  assert.deepEqual(parseIntent("save this."), { kind: "note", text: "" });
  assert.deepEqual(parseIntent("Note that the launch moved to Friday"), { kind: "note", text: "the launch moved to Friday" });
  assert.deepEqual(parseIntent("remember to call Sam at 5"), { kind: "note", text: "to call Sam at 5" });
  assert.deepEqual(parseIntent("Take a note: buy milk"), { kind: "note", text: "buy milk" });
});

test("timers", () => {
  assert.deepEqual(parseIntent("Set a timer for 5 minutes."), { kind: "timer", seconds: 300, label: "" });
  assert.deepEqual(parseIntent("timer for twenty five seconds"), { kind: "timer", seconds: 25, label: "" });
  assert.deepEqual(parseIntent("set a 10 minute timer for tea"), { kind: "timer", seconds: 600, label: "tea" });
  assert.deepEqual(parseIntent("Remind me in an hour to stretch"), { kind: "timer", seconds: 3600, label: "stretch" });
  assert.deepEqual(parseIntent("cancel the timer"), { kind: "cancel-timer" });
});

test("media and spotify", () => {
  assert.deepEqual(parseIntent("pause the music"), { kind: "media", action: "pause" });
  assert.deepEqual(parseIntent("next song"), { kind: "media", action: "next" });
  assert.deepEqual(parseIntent("skip"), { kind: "media", action: "next" });
  assert.deepEqual(parseIntent("play"), { kind: "media", action: "resume" });
  assert.deepEqual(parseIntent("Hey Luma, play lofi beats on Spotify"), { kind: "play", query: "lofi beats" });
  assert.deepEqual(parseIntent("play some Taylor Swift"), { kind: "play", query: "Taylor Swift" });
});

test("opening things", () => {
  assert.deepEqual(parseIntent("open notepad"), { kind: "open-app", name: "notepad" });
  assert.deepEqual(parseIntent("Launch Visual Studio Code app"), { kind: "open-app", name: "Visual Studio Code" });
  assert.deepEqual(parseIntent("start the teleprompter"), { kind: "teleprompter" });
  assert.deepEqual(parseIntent("open my notes"), { kind: "studio", section: "notes" });
});

test("questions go to the AI", () => {
  assert.equal(parseIntent("What is the capital of France?"), null);
  assert.equal(parseIntent("Give me three tips to sound confident on camera"), null);
  assert.equal(parseIntent("how do I play guitar"), null);
  assert.equal(parseIntent("remember when the Berlin wall fell"), null);
  assert.equal(parseIntent("play devil's advocate on my pricing idea"), null);
  assert.equal(parseIntent("start a business plan for a bakery"), null);
  assert.equal(parseIntent("show me how to center a div"), null);
  assert.equal(parseIntent("how do I set a timer in Excel?"), null);
  assert.equal(parseIntent("open an email to my boss saying I'm late"), null);
});

test("remember that / write down / short play", () => {
  assert.deepEqual(parseIntent("remember that the wifi password is on the fridge"), { kind: "note", text: "the wifi password is on the fridge" });
  assert.deepEqual(parseIntent("write down buy milk"), { kind: "note", text: "buy milk" });
  assert.deepEqual(parseIntent("play Blinding Lights"), { kind: "play", query: "Blinding Lights" });
});
