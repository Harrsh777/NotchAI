// The whole notch (the real <Notch/>) against a Proxy-based stand-in for the preload bridge, so every tile can be
// rendered, clicked and screenshotted without Electron's main process. Tool IPC (window.notch.tool.invoke) resolves
// through window.__toolMock[channel] when set, else undefined.
import { createRoot } from "react-dom/client";
import "../../src/renderer/src/styles/base.css";
import "../../src/renderer/src/styles/notch.css";
import "../../src/renderer/src/styles/notch-share.css";
import "../../src/renderer/src/styles/tiles.css";
import { DEFAULT_SETTINGS } from "../../src/shared/types";
import { Notch } from "../../src/renderer/src/notch/Notch";

const w = window as any;
w.__toolMock = w.__toolMock ?? {};
const snapshot = {
  settings: { ...DEFAULT_SETTINGS, onboarded: true, tourDone: true, hideFromCapture: false },
  scripts: [
    { id: "s1", title: "Welcome to NotchAI", body: "Hi, I'm NotchAI. I live right under your camera so you can read this and still look your audience in the eye.", createdAt: 1, updatedAt: 1 },
    { id: "s2", title: "Product launch", body: "Today we are shipping something we love. **Here is why it matters.**", createdAt: 2, updatedAt: 2 },
  ],
  notes: [{ id: "n1", text: "Call the dentist\nthen groceries", source: "typed", createdAt: Date.now() }],
  conversations: [],
};
const fixed: Record<string, unknown> = {
  "store.snapshot": snapshot,
  "auth.state": { status: "signed-in", user: { id: "u", email: "me@example.com" }, sync: { state: "idle" } },
  "media.state": { active: false },
  "calendar.get": { feeds: [], events: [] },
  "notch.geometry": { display: { x: 0, y: 0, width: 1920, height: 1080 }, window: { x: 530, y: 0, width: 860, height: 560 } },
};
function make(path: string[]): any {
  const fn = (...args: unknown[]) => {
    const p = path.join(".");
    if (p === "tool.invoke") return Promise.resolve(w.__toolMock[args[0] as string]?.(...args.slice(1)));
    if (p === "tool.on") return () => {};
    if (p in fixed) return Promise.resolve(fixed[p]);
    const last = path[path.length - 1];
    if (/^on[A-Z]/.test(last) || last === "shape") return () => {};
    return Promise.resolve(undefined);
  };
  return new Proxy(fn, { get: (_t, k) => (typeof k === "string" ? make([...path, k]) : undefined) });
}
try {
  const m = localStorage.getItem("harness.media");
  if (m) fixed["media.state"] = JSON.parse(m);
} catch {
  /* ignore */
}
w.notch = make([]);
createRoot(document.getElementById("root")!).render(<Notch />);
