import { BrowserWindow, desktopCapturer, ipcMain, nativeImage, screen, type NativeImage } from "electron";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { getNotch } from "../../windows";
import { cropRect, type Rect } from "./crop";

/**
 * Native region capture. Main grabs the display under the cursor at full pixel size, then shows a frameless
 * always-on-top window on that display with the frozen frame, dimmed, where the user drags a rectangle.
 * The overlay page is a generated local file (no remote content) in a sandboxed, context-isolated window whose only
 * power is a one-function preload that reports the selection back. The crop is done here, in main.
 */

export interface Grabbed {
  png: Buffer;
  width: number;
  height: number;
}

let busy = false;
export const grabBusy = () => busy;

const PRELOAD = `const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("cap", { done: (r) => ipcRenderer.send("capture-overlay:done", r) });
`;

function pageHtml(nonce: string) {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src file:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<style>
html,body{margin:0;height:100%;overflow:hidden;background:#000;cursor:crosshair;user-select:none;font:13px "Segoe UI",system-ui,sans-serif;color:#fff}
#bg{position:fixed;inset:0;width:100%;height:100%;display:block}
#dim{position:fixed;inset:0;background:rgba(0,0,0,.45)}
#sel{position:fixed;display:none;box-shadow:0 0 0 100vmax rgba(0,0,0,.45);outline:1.5px solid #fff;outline-offset:-1px}
#lab{position:fixed;display:none;padding:2px 7px;border-radius:6px;background:rgba(20,20,24,.92);font-size:11.5px;font-variant-numeric:tabular-nums;pointer-events:none}
#bar{position:fixed;top:18px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;padding:8px 10px 8px 16px;border-radius:999px;background:rgba(20,20,24,.94);box-shadow:0 6px 24px rgba(0,0,0,.5);cursor:default}
#bar button{border:0;border-radius:999px;padding:6px 12px;background:rgba(255,255,255,.14);color:#fff;font:inherit;cursor:pointer}
#bar button:hover{background:rgba(255,255,255,.24)}#bar button.g{background:none;color:rgba(255,255,255,.7)}
</style></head><body>
<img id="bg" src="shot.jpg" alt=""><div id="dim"></div><div id="sel"></div><div id="lab"></div>
<div id="bar"><span>Drag over the area you want</span><button id="full">Use whole screen</button><button id="cancel" class="g">Cancel (Esc)</button></div>
<script nonce="${nonce}">
const $=(s)=>document.querySelector(s),sel=$("#sel"),lab=$("#lab"),dim=$("#dim");
let st=null,fin=false;
const done=(v)=>{if(fin)return;fin=true;cap.done(v)};
const rect=(e)=>{const x=Math.max(0,Math.min(innerWidth,e.clientX)),y=Math.max(0,Math.min(innerHeight,e.clientY));return{x:Math.min(x,st.x),y:Math.min(y,st.y),w:Math.abs(x-st.x),h:Math.abs(y-st.y)}};
addEventListener("mousedown",(e)=>{if(e.target.closest("#bar"))return;if(e.button!==0){done(null);return}st={x:e.clientX,y:e.clientY};dim.style.display="none";sel.style.display="block";move(e)});
function move(e){if(!st)return;const r=rect(e);Object.assign(sel.style,{left:r.x+"px",top:r.y+"px",width:r.w+"px",height:r.h+"px"});
  const k=devicePixelRatio;lab.textContent=Math.round(r.w*k)+" \\u00d7 "+Math.round(r.h*k);lab.style.display="block";lab.style.left=Math.min(innerWidth-110,r.x)+"px";lab.style.top=Math.max(4,r.y-26)+"px"}
addEventListener("mousemove",move);
addEventListener("mouseup",(e)=>{if(!st)return;const r=rect(e);st=null;if(r.w<6||r.h<6){sel.style.display="none";lab.style.display="none";dim.style.display="block";return}done({sel:r,vw:innerWidth,vh:innerHeight})});
addEventListener("keydown",(e)=>{if(e.key==="Escape"){e.preventDefault();done(null)}else if(e.key==="Enter"){e.preventDefault();done("full")}},true);
addEventListener("contextmenu",(e)=>{e.preventDefault();done(null)});
$("#full").onclick=()=>done("full");$("#cancel").onclick=()=>done(null);
</script></body></html>`;
}

/** Full-resolution capture of the display under the cursor. */
async function captureDisplay(): Promise<{ image: NativeImage; display: Electron.Display } | null> {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const w = Math.round(display.size.width * display.scaleFactor);
  const h = Math.round(display.size.height * display.scaleFactor);
  const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: w, height: h } });
  const src = sources.find((s) => s.display_id === String(display.id)) ?? (sources.length === 1 ? sources[0] : undefined) ?? sources[0];
  if (!src || src.thumbnail.isEmpty()) return null;
  return { image: src.thumbnail, display };
}

/** Lets the user pick a region of the screen; resolves with the cropped PNG, or null if cancelled / unavailable. */
export async function grabRegion(): Promise<Grabbed | null> {
  if (busy) return null;
  busy = true;
  const notch = getNotch();
  const hid = !!notch && notch.isVisible();
  let dir: string | null = null;
  try {
    // Keep the notch out of the shot: hide it (it also has capture protection when "hide from capture" is on).
    if (hid) {
      notch!.hide();
      await new Promise((r) => setTimeout(r, 160));
    }
    const cap = await captureDisplay();
    if (!cap) return null;
    const { image, display } = cap;
    const size = image.getSize();
    dir = await mkdtemp(join(tmpdir(), "notchai-cap-"));
    const nonce = randomBytes(12).toString("hex");
    await Promise.all([
      writeFile(join(dir, "shot.jpg"), image.toJPEG(88)),
      writeFile(join(dir, "index.html"), pageHtml(nonce)),
      writeFile(join(dir, "preload.js"), PRELOAD),
    ]);
    const choice = await selectIn(display, dir);
    if (!choice) return null;
    if (choice === "full") return { png: image.toPNG(), width: size.width, height: size.height };
    const r = cropRect(choice.sel, { w: choice.vw, h: choice.vh }, { w: size.width, h: size.height });
    if (!r) return null;
    const out = image.crop({ x: r.x, y: r.y, width: r.w, height: r.h });
    return { png: out.toPNG(), width: r.w, height: r.h };
  } finally {
    busy = false;
    if (dir) void rm(dir, { recursive: true, force: true }).catch(() => undefined);
    if (hid) {
      const n = getNotch();
      if (n) {
        n.showInactive();
        n.setAlwaysOnTop(true, "screen-saver");
      }
    }
  }
}

type Choice = "full" | { sel: Rect; vw: number; vh: number } | null;

function selectIn(display: Electron.Display, dir: string): Promise<Choice> {
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      ...display.bounds,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      show: false,
      backgroundColor: "#000000",
      title: "NotchAI capture",
      webPreferences: { preload: join(dir, "preload.js"), sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, devTools: false },
    });
    let settled = false;
    const finish = (c: Choice) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ipcMain.removeListener("capture-overlay:done", onDone);
      if (!win.isDestroyed()) win.destroy();
      resolve(c);
    };
    const onDone = (e: Electron.IpcMainEvent, v: unknown) => {
      if (e.sender !== win.webContents) return;
      if (v === "full") return finish("full");
      const o = v as { sel?: Rect; vw?: unknown; vh?: unknown } | null;
      const s = o?.sel;
      if (o && s && [s.x, s.y, s.w, s.h, o.vw, o.vh].every((n) => typeof n === "number" && Number.isFinite(n))) return finish({ sel: s, vw: o.vw as number, vh: o.vh as number });
      finish(null);
    };
    ipcMain.on("capture-overlay:done", onDone);
    const timer = setTimeout(() => finish(null), 5 * 60_000);
    win.webContents.on("will-navigate", (ev) => ev.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.on("closed", () => finish(null));
    win.setAlwaysOnTop(true, "screen-saver", 1);
    win.once("ready-to-show", () => {
      win.setBounds(display.bounds);
      win.show();
      win.focus();
    });
    void win.loadURL(pathToFileURL(join(dir, "index.html")).href).catch(() => finish(null));
  });
}

export const fromPng = (png: Buffer) => nativeImage.createFromBuffer(png);
