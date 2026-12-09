import { test } from "node:test";
import assert from "node:assert/strict";
import { Camera, ZOOM_LEVEL, type Viewport } from "../src/shared/camera";

const W = 1920;
const H = 1080;
const DT = 1 / 60;

/** Runs the camera for `seconds`, calling `script(t)` every frame. Returns every viewport. */
function run(cam: Camera, from: number, seconds: number, script: (t: number) => void = () => {}) {
  const out: Viewport[] = [];
  for (let t = from; t < from + seconds; t += DT) {
    script(t);
    out.push(cam.update(t, DT));
  }
  return out;
}
const inside = (v: Viewport) => v.x >= -1e-6 && v.y >= -1e-6 && v.x + v.w <= W + 1e-6 && v.y + v.h <= H + 1e-6;

test("a click zooms in on that spot with smooth easing, then eases back out", () => {
  const cam = new Camera(W, H, { smartZoom: true, tracking: true, intensity: "medium" });
  run(cam, 0, 1, (t) => cam.onMove(t, 0.7, 0.4));
  cam.onDown(1, 0.7, 0.4);
  const zin = run(cam, 1, 1.5);
  const peak = zin[zin.length - 1];
  assert.ok(peak.zoom > ZOOM_LEVEL.medium - 0.08 && peak.zoom <= ZOOM_LEVEL.medium + 0.01, `zoom ${peak.zoom}`);
  // the clicked point is inside the viewport
  assert.ok(0.7 * W >= peak.x && 0.7 * W <= peak.x + peak.w && 0.4 * H >= peak.y && 0.4 * H <= peak.y + peak.h);
  // no abrupt jumps: the zoom never changes by more than 4% in a frame
  for (let i = 1; i < zin.length; i++) assert.ok(Math.abs(zin[i].zoom - zin[i - 1].zoom) < 0.04);
  // afterwards it returns to the resting zoom
  const out = run(cam, 2.5, 5);
  assert.ok(out[out.length - 1].zoom < 1.2, `rested at ${out[out.length - 1].zoom}`);
  assert.ok([...zin, ...out].every(inside));
});

test("wandering the pointer around does not trigger zoom", () => {
  const cam = new Camera(W, H, { smartZoom: true, tracking: true, intensity: "high" });
  const frames = run(cam, 0, 8, (t) => cam.onMove(t, 0.5 + 0.45 * Math.sin(t * 3.1), 0.5 + 0.4 * Math.cos(t * 2.3)));
  const rest = 1 + (ZOOM_LEVEL.high - 1) * 0.3;
  assert.ok(Math.max(...frames.map((f) => f.zoom)) < rest + 0.05, "random movement must not zoom in");
  assert.ok(frames.every(inside));
});

test("approaching an element and pausing on it counts as a hover (a gentler zoom)", () => {
  const cam = new Camera(W, H, { smartZoom: true, tracking: false, intensity: "high" });
  // fast approach, then rest
  run(cam, 0, 0.4, (t) => cam.onMove(t, 0.2 + (0.6 * t) / 0.4 / 1.0, 0.5));
  const frames = run(cam, 0.4, 2, (t) => cam.onMove(t, 0.8, 0.5));
  const z = frames[frames.length - 1].zoom;
  assert.ok(z > 1.1 && z < ZOOM_LEVEL.high, `hover zoom ${z}`);
});

test("typing keeps the camera on the field that was clicked", () => {
  const cam = new Camera(W, H, { smartZoom: true, tracking: true, intensity: "medium" });
  cam.onDown(0.5, 0.3, 0.3);
  run(cam, 0.5, 1);
  // pointer parked far away while typing
  const frames = run(cam, 1.5, 3, (t) => {
    cam.onMove(t, 0.9, 0.9);
    if (Math.round(t * 10) % 2 === 0) cam.onKey(t);
  });
  const last = frames[frames.length - 1];
  assert.ok(last.zoom > 1.25, `still zoomed while typing: ${last.zoom}`);
  assert.ok(0.3 * W >= last.x && 0.3 * W <= last.x + last.w, "field stays in view");
});

test("a second interaction elsewhere pans without zooming out in between", () => {
  const cam = new Camera(W, H, { smartZoom: true, tracking: true, intensity: "medium" });
  cam.onDown(0.2, 0.25, 0.3);
  run(cam, 0.2, 1.2);
  cam.onDown(1.4, 0.75, 0.7);
  const frames = run(cam, 1.4, 1.6);
  assert.ok(Math.min(...frames.map((f) => f.zoom)) > 1.2, "kept zoom while moving to the next target");
  const last = frames[frames.length - 1];
  assert.ok(0.75 * W >= last.x && 0.75 * W <= last.x + last.w);
});

test("smart zoom off and tracking off shows the whole screen", () => {
  const cam = new Camera(W, H, { smartZoom: false, tracking: false, intensity: "high" });
  cam.onDown(0.1, 0.5, 0.5);
  const frames = run(cam, 0.1, 3, (t) => cam.onMove(t, 0.9, 0.1));
  assert.ok(frames.every((f) => f.zoom === 1 && f.x === 0 && f.y === 0 && f.w === W));
});

test("tracking alone follows the pointer without zooming on clicks", () => {
  const cam = new Camera(W, H, { smartZoom: false, tracking: true, intensity: "medium" });
  cam.onDown(0.1, 0.9, 0.5);
  const frames = run(cam, 0.1, 4, (t) => cam.onMove(t, 0.95, 0.5));
  const last = frames[frames.length - 1];
  assert.ok(last.zoom < 1.2);
  assert.ok(0.95 * W >= last.x && 0.95 * W <= last.x + last.w, "pointer in view");
  assert.ok(last.x > 0, "camera panned toward the pointer");
});
