import { Camera } from "../../../shared/camera";
import type { RecInput, RecorderOptions } from "../../../shared/recorder";

/**
 * The hidden recorder page. Two separate things happen here:
 *   1. capture: getDisplayMedia() gives the untouched screen stream, recorded as-is ("original");
 *   2. virtual camera: every frame, a Camera (shared/camera.ts) picks a viewport of that stream, which is drawn
 *      to an output canvas (with eased motion, light motion blur and the cursor highlight) and recorded too.
 * The main process feeds it pointer / click / key / scroll input and writes the chunks to disk.
 */

interface Config {
  opts: RecorderOptions;
  outH: number;
  native: { w: number; h: number };
}

const tool = window.notch.tool;
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
const q = new URLSearchParams(location.search).get("o") ?? "";
const cfg = JSON.parse(atob(q.replace(/-/g, "+").replace(/_/g, "/"))) as Config;

const CANDIDATES: [string, "mp4" | "webm"][] = [
  ["video/mp4;codecs=avc1", "mp4"],
  ["video/mp4", "mp4"],
  ["video/webm;codecs=vp9", "webm"],
  ["video/webm;codecs=vp8", "webm"],
  ["video/webm", "webm"],
];

async function main() {
  const { opts, outH, native } = cfg;
  const needCamera = opts.smartZoom || opts.cursorTracking || opts.cursorHighlight;
  const fps = outH >= 2160 ? 30 : 60;
  // Capture a little above the output size when zooming, so zoomed-in shots stay sharp.
  const capH = Math.min(native.h, Math.round(outH * (opts.smartZoom ? 1.6 : 1)));
  const capW = Math.round((capH * native.w) / native.h);

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { width: { ideal: capW }, height: { ideal: capH }, frameRate: { ideal: fps } }, audio: false });
  } catch (e) {
    await tool.invoke("recorder:error", `Screen capture was refused: ${(e as Error).message}`);
    return;
  }
  const video = document.getElementById("v") as HTMLVideoElement;
  video.srcObject = stream;
  await video.play();
  const W = video.videoWidth;
  const H = video.videoHeight;

  const found = CANDIDATES.find(([m]) => MediaRecorder.isTypeSupported(m));
  if (!found) {
    await tool.invoke("recorder:error", "This PC can't record video.");
    return;
  }
  const [mime, ext] = found;

  const OH = even(Math.min(outH, H));
  const OW = even((OH * W) / H);
  const canvas = document.getElementById("c") as HTMLCanvasElement;
  canvas.width = OW;
  canvas.height = OH;
  const ctx = canvas.getContext("2d", { alpha: false, desynchronized: true })!;
  ctx.imageSmoothingQuality = "high";

  const bits = (w: number, h: number) => Math.round(Math.min(60e6, Math.max(6e6, w * h * fps * 0.07)));

  // chunks go to the main process strictly in order
  let chain: Promise<unknown> = Promise.resolve();
  const sink = (kind: "cin" | "raw") => (e: BlobEvent) => {
    if (!e.data.size) return;
    chain = chain.then(async () => tool.invoke("recorder:chunk", kind, await e.data.arrayBuffer()));
  };

  // With every effect off, the one file is simply the capture.
  const outStream = needCamera ? canvas.captureStream(fps) : stream;
  const cinRec = new MediaRecorder(outStream, { mimeType: mime, videoBitsPerSecond: needCamera ? bits(OW, OH) : bits(W, H) });
  cinRec.ondataavailable = sink("cin");
  const rawRec = needCamera ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bits(W, H) }) : null;
  if (rawRec) rawRec.ondataavailable = sink("raw");

  const cam = new Camera(W, H, { smartZoom: opts.smartZoom, tracking: opts.cursorTracking, intensity: opts.intensity });
  const ripples: { t0: number; u: number; v: number }[] = [];
  const origin = performance.now();
  const now = () => (performance.now() - origin) / 1000;

  const offInput = tool.on("recorder:input", (e: RecInput) => {
    const t = now();
    if (e.k === "m") cam.onMove(t, e.u, e.v);
    else if (e.k === "d") {
      cam.onDown(t, e.u, e.v);
      ripples.push({ t0: t, u: e.u, v: e.v });
    } else if (e.k === "w") cam.onWheel(t, e.u, e.v);
    else if (e.k === "k") cam.onKey(t);
  });

  // ---- drawing ----
  const S = OH / 1080; // sizes below are designed at 1080p
  let prev = { x: 0, y: 0, w: W, h: H };
  const view = (v: { x: number; y: number; w: number; h: number }) => ctx.drawImage(video, v.x, v.y, v.w, v.h, 0, 0, OW, OH);

  function highlight(vp: { x: number; y: number; w: number; h: number; zoom: number }, t: number) {
    const toOut = (u: number, v: number) => ({ x: ((u * W - vp.x) / vp.w) * OW, y: ((v * H - vp.y) / vp.h) * OH });
    const p = cam.pointer;
    const c = toOut(p.x / W, p.y / H);
    const r = 26 * S * Math.sqrt(vp.zoom);
    const g = ctx.createRadialGradient(c.x, c.y, r * 0.2, c.x, c.y, r);
    g.addColorStop(0, "rgba(255,214,10,0.30)");
    g.addColorStop(1, "rgba(255,214,10,0.06)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,214,10,0.85)";
    ctx.lineWidth = 2 * S;
    ctx.stroke();
    for (let i = ripples.length - 1; i >= 0; i--) {
      const age = t - ripples[i].t0;
      if (age > 0.7) {
        ripples.splice(i, 1);
        continue;
      }
      const k = age / 0.7;
      const rc = toOut(ripples[i].u, ripples[i].v);
      ctx.strokeStyle = `rgba(255,255,255,${0.9 * (1 - k)})`;
      ctx.lineWidth = (3 - 2 * k) * S;
      ctx.beginPath();
      ctx.arc(rc.x, rc.y, (r * 0.6 + k * 70 * S) * Math.sqrt(vp.zoom), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  let raf = 0;
  let last = performance.now();
  const frame = (ts: number) => {
    raf = requestAnimationFrame(frame);
    const dt = (ts - last) / 1000;
    last = ts;
    const t = now();
    const vp = cam.update(t, dt);

    // Light motion blur: when the framing moves fast, blend a few steps between last frame's viewport and this one.
    const disp = (Math.hypot(vp.x - prev.x, vp.y - prev.y) * OW) / vp.w + (Math.abs(vp.w - prev.w) * OW) / vp.w;
    if (disp > 5) {
      const n = Math.min(5, Math.max(2, Math.round(disp / 7)));
      for (let i = 0; i < n; i++) {
        const f = (i + 1) / n;
        ctx.globalAlpha = 1 / (i + 1);
        view({ x: prev.x + (vp.x - prev.x) * f, y: prev.y + (vp.y - prev.y) * f, w: prev.w + (vp.w - prev.w) * f, h: prev.h + (vp.h - prev.h) * f });
      }
      ctx.globalAlpha = 1;
    } else {
      view(vp);
    }
    prev = { x: vp.x, y: vp.y, w: vp.w, h: vp.h };
    if (opts.cursorHighlight) highlight(vp, t);
  };

  await tool.invoke("recorder:ready", ext, needCamera);
  cinRec.start(1000);
  rawRec?.start(1000);
  if (needCamera) raf = requestAnimationFrame(frame);

  const stopped = (r: MediaRecorder | null) => (r && r.state !== "inactive" ? new Promise<void>((res) => ((r.onstop = () => res()), r.stop())) : Promise.resolve());
  tool.on("recorder:stop", async () => {
    cancelAnimationFrame(raf);
    offInput();
    await Promise.all([stopped(cinRec), stopped(rawRec)]);
    await chain;
    stream.getTracks().forEach((t) => t.stop());
    await tool.invoke("recorder:done");
  });
}

main().catch((e) => void tool.invoke("recorder:error", String((e as Error)?.message ?? e)));
