import { test } from "node:test";
import assert from "node:assert/strict";
import { detectMeeting, MeetingTracker, parseSnapshot } from "../src/shared/meetwatch";

const snap = (windows: [string, string][], mic: string[] = []) => ({ windows: windows.map(([proc, title]) => ({ proc, title })), mic });

test("nothing open: no meeting", () => {
  assert.equal(detectMeeting(snap([["chrome", "Inbox - Gmail - Google Chrome"]])), null);
});

test("Google Meet tab with a meeting code", () => {
  const m = detectMeeting(snap([["chrome", "Meet - abc-defg-hij - Google Chrome"]]));
  assert.equal(m?.app, "Google Meet");
});

test("Meet landing page is not a meeting", () => {
  assert.equal(detectMeeting(snap([["chrome", "Google Meet - Google Chrome"]])), null);
});

test("Meet in a background tab is found through the microphone", () => {
  const m = detectMeeting(snap([["msedge", "YouTube - Microsoft Edge"]], ["msedge.exe"]));
  assert.equal(m?.app, "Call");
});

test("Teams desktop: open but idle is not a meeting; mic in use is", () => {
  assert.equal(detectMeeting(snap([["ms-teams", "Chat | Microsoft Teams"]])), null);
  assert.equal(detectMeeting(snap([["ms-teams", "Chat | Microsoft Teams"]], ["MSTeams_8wekyb3d8bbwe"]))?.app, "Microsoft Teams");
});

test("Teams meeting window by title", () => {
  const m = detectMeeting(snap([["ms-teams", "Weekly sync | Microsoft Teams meeting"]]));
  assert.equal(m?.app, "Microsoft Teams");
});

test("Zoom home window vs meeting window", () => {
  assert.equal(detectMeeting(snap([["Zoom", "Zoom Workplace"]])), null);
  assert.equal(detectMeeting(snap([["Zoom", "Zoom Meeting"]]))?.app, "Zoom");
});

test("Teams on the web needs the mic", () => {
  assert.equal(detectMeeting(snap([["chrome", "Chat | Microsoft Teams - Google Chrome"]])), null);
  assert.equal(detectMeeting(snap([["chrome", "Chat | Microsoft Teams - Google Chrome"]], ["chrome.exe"]))?.app, "Microsoft Teams");
});

test("tracker needs two sightings to start and three misses to end", () => {
  const t = new MeetingTracker();
  const m = { app: "Zoom" as const, title: "Zoom Meeting" };
  assert.equal(t.update(m, 1), false);
  assert.equal(t.update(m, 2), true);
  assert.equal(t.current?.since, 2);
  assert.equal(t.update(m, 3), false);
  assert.equal(t.update(null, 4), false);
  assert.equal(t.update(null, 5), false);
  assert.equal(t.update(m, 6), false); // came back: still the same call
  assert.equal(t.update(null, 7), false);
  assert.equal(t.update(null, 8), false);
  assert.equal(t.update(null, 9), true);
  assert.equal(t.current, null);
});

test("parseSnapshot copes with single objects and bad output", () => {
  const s = parseSnapshot('{"w":{"n":"chrome","t":"Meet - abc-defg-hij"},"mic":"chrome"}');
  assert.deepEqual(s, { windows: [{ proc: "chrome", title: "Meet - abc-defg-hij" }], mic: ["chrome"] });
  assert.equal(parseSnapshot("nope"), null);
  assert.deepEqual(parseSnapshot('{"w":[],"mic":[]}'), { windows: [], mic: [] });
});
