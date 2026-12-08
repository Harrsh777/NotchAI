import { app, BrowserWindow, clipboard, ClipboardItem, dialog, nativeImage } from "electron";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getNotch, sendNotchCommand } from "../windows";
import type { Handle, On, ToolArea } from "./types";
import { grabRegion } from "./capture/overlay";
import { bindOcrNotify, ocrState, recognize } from "./capture/ocr";
import * as space from "./capture/space";
import * as voice from "./capture/voice";
import * as search from "./capture/search";
import { sanitizeName } from "../drop/paths";

/** Screenshot + Grab text + Notch Space + voice memos + file search (main-process side). Channels: tool:capture:<op>. */

const send = (ev: string, payload: unknown) => getNotch()?.webContents.send(`tool:capture:${ev}`, payload);
space.bindSpaceNotify(send);
search.bindSearchNotify(send);
bindOcrNotify(send);

const str = (v: unknown, max = 2000) => (typeof v === "string" ? v.slice(0, max) : "");
const id = (v: unknown) => (typeof v === "string" && /^[\w-]{1,64}$/.test(v) ? v : "");
const MAX_IMAGE_BYTES = 40 * 1024 ** 2;

// ---- captured images kept in main (the renderer only gets a preview) ----
interface Shot {
  id: string;
  png: Buffer;
  width: number;
  height: number;
  preview: string;
}
const shots = new Map<string, Shot>();
let shotSeq = 0;
let pending: Shot | null = null;

function remember(g: { png: Buffer; width: number; height: number }): Shot {
  const img = nativeImage.createFromBuffer(g.png);
  const scale = Math.min(1, 1100 / g.width, 600 / g.height);
  const prev = scale < 1 ? img.resize({ width: Math.max(1, Math.round(g.width * scale)), height: Math.max(1, Math.round(g.height * scale)), quality: "good" }) : img;
  const s: Shot = { id: `s${++shotSeq}`, png: g.png, width: g.width, height: g.height, preview: `data:image/png;base64,${prev.toPNG().toString("base64")}` };
  shots.set(s.id, s);
  while (shots.size > 4) shots.delete(shots.keys().next().value as string);
  return s;
}
const view = (s: Shot) => ({ id: s.id, width: s.width, height: s.height, preview: s.preview });
const stamp = () => new Date().toLocaleString("en-GB", { hour12: false }).replace(/[/:,]/g, "-").replace(/\s+/g, " ");

/** Global-shortcut flow: capture first, then bring the right tile forward with the result. */
async function hotkeyShot() {
  const g = await grabRegion();
  if (!g) return;
  pending = remember(g);
  sendNotchCommand({ type: "open-tool", tool: "shot" });
  send("shot-pending", view(pending));
}
async function hotkeyText() {
  const g = await grabRegion();
  if (!g) return;
  sendNotchCommand({ type: "open-tool", tool: "textgrab" });
  void recognize(g.png);
}

export const area: ToolArea = {
  register(handle: Handle, _on: On) {
    // ---------- screenshot / grab text ----------
    handle("tool:capture:region", async () => {
      const g = await grabRegion();
      return g ? view(remember(g)) : null;
    });
    handle("tool:capture:take-pending", () => {
      const p = pending;
      pending = null;
      return p ? view(p) : null;
    });
    handle("tool:capture:shot-copy", async (_e, sid: unknown) => {
      const s = shots.get(id(sid));
      if (!s) return false;
      await clipboard.write([new ClipboardItem({ "image/png": new Blob([new Uint8Array(s.png)], { type: "image/png" }) })]);
      return true;
    });
    handle("tool:capture:shot-save", async (e, sid: unknown) => {
      const s = shots.get(id(sid));
      if (!s) return null;
      const { canceled, filePath } = await dialog.showSaveDialog((BrowserWindow.fromWebContents(e.sender) ?? getNotch())!, {
        title: "Save screenshot",
        defaultPath: join(app.getPath("pictures"), `Screenshot ${stamp()}.png`),
        filters: [{ name: "PNG", extensions: ["png"] }],
      });
      if (canceled || !filePath) return null;
      await writeFile(filePath, s.png);
      return filePath;
    });
    handle("tool:capture:shot-to-space", async (_e, sid: unknown) => {
      const s = shots.get(id(sid));
      if (!s) return { added: [], skipped: [{ name: "Screenshot", why: "is no longer available" }] };
      return space.addBuffer(`Screenshot ${stamp()}.png`, s.png, "image/png");
    });
    handle("tool:capture:ocr-state", () => ocrState());
    handle("tool:capture:ocr", async (_e, src: unknown) => {
      const o = src as { id?: unknown; bytes?: unknown } | null;
      let png: Buffer | null = null;
      if (o && typeof o.id === "string") png = shots.get(id(o.id))?.png ?? null;
      else if (o && (o.bytes instanceof Uint8Array || o.bytes instanceof ArrayBuffer)) {
        const b = Buffer.from(o.bytes instanceof ArrayBuffer ? new Uint8Array(o.bytes) : o.bytes);
        if (b.length > MAX_IMAGE_BYTES) return { phase: "error", msg: "That image is too large (40 MB limit).", at: Date.now() };
        png = b;
      }
      if (!png?.length) return { phase: "error", msg: "That image isn't available any more.", at: Date.now() };
      return recognize(png);
    });

    // ---------- Notch Space ----------
    handle("tool:capture:space-list", async () => {
      const list = await space.list();
      space.warmIcons(list);
      return { items: list, stats: await space.stats() };
    });
    handle("tool:capture:space-thumbs", (_e, ids: unknown) => space.thumbs(Array.isArray(ids) ? ids.map(id).filter(Boolean) : []));
    handle("tool:capture:space-add", (_e, paths: unknown) => space.addPaths(Array.isArray(paths) ? paths.map((p) => str(p, 1000)).filter(Boolean) : []));
    handle("tool:capture:space-add-bytes", (_e, name: unknown, bytes: unknown, mime: unknown) => {
      if (!(bytes instanceof Uint8Array || bytes instanceof ArrayBuffer)) return { added: [], skipped: [{ name: str(name, 100), why: "couldn't be read" }] };
      const b = Buffer.from(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes);
      return space.addBuffer(str(name, 150) || "File", b, str(mime, 100) || undefined);
    });
    handle("tool:capture:space-remove", (_e, sid: unknown) => space.remove(id(sid)));
    handle("tool:capture:space-open", (_e, sid: unknown) => space.open(id(sid)));
    handle("tool:capture:space-reveal", (_e, sid: unknown) => space.reveal(id(sid)));
    handle("tool:capture:space-save-as", (e, sid: unknown) => space.saveAs(e, id(sid)));
    handle("tool:capture:space-drag", (e, sid: unknown) => space.startDrag(e, id(sid)));
    handle("tool:capture:space-pick", async (e) => {
      const { canceled, filePaths } = await dialog.showOpenDialog((BrowserWindow.fromWebContents(e.sender) ?? getNotch())!, { title: "Add files to Notch Space", properties: ["openFile", "multiSelections"] });
      return canceled ? { added: [], skipped: [] } : space.addPaths(filePaths);
    });

    // ---------- voice memos ----------
    handle("tool:capture:voice-save", (_e, bytes: unknown, dur: unknown, ext: unknown) => {
      if (!(bytes instanceof Uint8Array || bytes instanceof ArrayBuffer)) return { error: "The recording couldn't be saved." };
      return voice.saveMemo(bytes, typeof dur === "number" ? dur : 0, str(ext, 8));
    });
    handle("tool:capture:voice-list", () => voice.list());
    handle("tool:capture:voice-read", async (_e, vid: unknown) => {
      const b = await voice.read(id(vid));
      return b ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : null;
    });
    handle("tool:capture:voice-rename", (_e, vid: unknown, name: unknown) => voice.rename_(id(vid), str(name, 80)));
    handle("tool:capture:voice-delete", (_e, vid: unknown) => voice.remove(id(vid)));
    handle("tool:capture:voice-reveal", (_e, vid: unknown) => voice.reveal(id(vid)));
    handle("tool:capture:voice-export", (e, vid: unknown) => voice.exportAs(e, id(vid)));
    handle("tool:capture:voice-to-space", async (_e, vid: unknown) => {
      const f = await voice.memoFile(id(vid));
      const b = await voice.read(id(vid));
      if (!f || !b) return { added: [], skipped: [{ name: "Voice memo", why: "is no longer available" }] };
      return space.addBuffer(f.name, b, "audio/webm");
    });

    // ---------- file search ----------
    handle("tool:capture:search-roots", async () => {
      await search.init();
      void search.refreshStale();
      return search.info();
    });
    handle("tool:capture:search-pick", (e) => search.pickRoot(e));
    handle("tool:capture:search-add-known", async (_e, which: unknown) => {
      const key = which === "documents" || which === "desktop" || which === "downloads" ? which : null;
      return key ? search.addRoot(app.getPath(key)) : null;
    });
    handle("tool:capture:search-remove", (_e, rid: unknown) => search.removeRoot(id(rid)));
    handle("tool:capture:search", (_e, q: unknown, _scope: unknown, prefix: unknown) => search.query(str(q, 200), str(prefix, 1000) || null));
    handle("tool:capture:search-open", (_e, full: unknown, reveal: unknown) => search.openPath(str(full, 1000), reveal === true));
    handle("tool:capture:search-to-space", async (_e, full: unknown) => {
      const p = str(full, 1000);
      return search.insideRoots(p) ? space.addPaths([p]) : { added: [], skipped: [{ name: sanitizeName(p.split(/[\\/]/).pop() ?? "file"), why: "isn't in a folder you search" }] };
    });
  },
  shortcuts: [
    { accelerator: "Control+Alt+S", label: "Screenshot a region", run: () => void hotkeyShot() },
    { accelerator: "Control+Alt+T", label: "Grab text from the screen", run: () => void hotkeyText() },
  ],
};
