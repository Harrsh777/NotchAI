import { app, BrowserWindow, clipboard, ClipboardItem, dialog, nativeImage, net, protocol, type IpcMainInvokeEvent } from "electron";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ToolArea } from "./types";
import { getBilling } from "../billing";
import type { PlanId } from "../../shared/billing";
import { TILE_SCHEME, TileDocs } from "./insight/tiledoc";
import { VAULT_SCHEME_PRIVILEGE } from "../vault/scheme";
import { PNG_DATA_URL, parseRegWallpaper, safeFileName, validCoords } from "./insight/util";

/**
 * Weather, colour, QR, wallpaper, pets, custom tiles: main-process side.
 * `notchai-tile:` must be registered as a scheme before the app is ready; this module is imported at startup, so the call below runs in time.
 */
protocol.registerSchemesAsPrivileged([{ scheme: TILE_SCHEME, privileges: { standard: true, secure: true } }, VAULT_SCHEME_PRIVILEGE]);

const tiles = new TileDocs(() => randomUUID());

async function getJson(url: string, ms = 10_000): Promise<any> {
  const r = await net.fetch(url, { signal: AbortSignal.timeout(ms), headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

const str = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : null);

async function weather(lat: unknown, lon: unknown) {
  if (!validCoords(lat, lon)) throw new Error("Bad location");
  const u =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day` +
    `&hourly=temperature_2m,weather_code,precipitation_probability,is_day` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max&timezone=auto&forecast_days=6`;
  const d = await getJson(u);
  if (!d?.current || !d?.daily || !d?.hourly) throw new Error("Unexpected weather response");
  return { current: d.current, daily: d.daily, hourly: d.hourly };
}

async function geocode(q: unknown) {
  const s = str(q, 80)?.trim();
  if (!s || s.length < 2) return [];
  const d = await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(s)}&count=6&language=en`);
  const rows: any[] = Array.isArray(d?.results) ? d.results : [];
  return rows
    .filter((x) => typeof x?.name === "string" && validCoords(x.latitude, x.longitude))
    .map((x) => ({ name: String(x.name), admin1: x.admin1 ? String(x.admin1) : "", country: x.country ? String(x.country) : "", lat: x.latitude as number, lon: x.longitude as number }));
}

/** Approximate location from this machine's public IP (keyless HTTPS services). Only runs when the user clicks "use my location". */
async function locate() {
  const tries: (() => Promise<{ name: string; lat: number; lon: number }>)[] = [
    async () => {
      const d = await getJson("https://ipwho.is/");
      if (!d?.success) throw new Error("no fix");
      return { name: String(d.city || d.region || ""), lat: Number(d.latitude), lon: Number(d.longitude) };
    },
    async () => {
      const d = await getJson("https://get.geojs.io/v1/ip/geo.json");
      return { name: String(d.city || d.region || ""), lat: Number(d.latitude), lon: Number(d.longitude) };
    },
  ];
  for (const t of tries) {
    try {
      const r = await t();
      if (!validCoords(r.lat, r.lon)) continue;
      let name = r.name;
      if (!name) {
        try {
          const g = await getJson(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${r.lat}&longitude=${r.lon}&localityLanguage=en`, 6000);
          name = g.city || g.locality || g.principalSubdivision || "";
        } catch {
          /* label is optional */
        }
      }
      return { name: name || "My location", lat: r.lat, lon: r.lon };
    } catch {
      /* try the next service */
    }
  }
  throw new Error("Could not find your location");
}

function regQuery(): Promise<string> {
  return new Promise((resolve) => {
    execFile("reg", ["query", "HKCU\\Control Panel\\Desktop", "/v", "WallPaper"], { windowsHide: true, timeout: 5000 }, (_e, out) => resolve(out ?? ""));
  });
}

/** The current desktop wallpaper as a downscaled JPEG data URL (Windows), or null when it can't be read. */
async function desktopWallpaper(): Promise<string | null> {
  if (process.platform !== "win32") return null;
  const candidates: string[] = [];
  const p = parseRegWallpaper(await regQuery());
  if (p) candidates.push(p);
  const appData = process.env.APPDATA;
  if (appData) candidates.push(join(appData, "Microsoft", "Windows", "Themes", "TranscodedWallpaper"));
  for (const file of candidates) {
    try {
      const img = nativeImage.createFromBuffer(await readFile(file));
      if (img.isEmpty()) continue;
      const { width } = img.getSize();
      const small = width > 1280 ? img.resize({ width: 1280, quality: "good" }) : img;
      return `data:image/jpeg;base64,${small.toJPEG(82).toString("base64")}`;
    } catch {
      /* next candidate */
    }
  }
  return null;
}

/* ---------- bundled wallpapers ---------- */

const WALL_RE = /^wallpaper(\d{1,3})\.png$/;
const wallDir = () => (app.isPackaged ? join(process.resourcesPath, "wallpapers") : join(app.getAppPath(), "resources", "wallpapers"));
const jpegUrl = (img: Electron.NativeImage, width: number, q: number) => {
  const { width: w } = img.getSize();
  const small = w > width ? img.resize({ width, quality: "good" }) : img;
  return `data:image/jpeg;base64,${small.toJPEG(q).toString("base64")}`;
};
let wallThumbs: { id: string; name: string; thumb: string }[] | null = null;

/** The first two bundled wallpapers are free; the rest are for Pro and Enterprise. */
const FREE_WALLPAPERS = 2;
const PLAN_TTL = 2 * 60_000;
let plan: { at: number; id: PlanId } = { at: 0, id: "free" };

/** The signed-in user's plan. Remembers the last answer when the server can't be reached, so a Pro user offline keeps Pro. */
async function currentPlan(force = false): Promise<PlanId> {
  if (!force && Date.now() - plan.at < PLAN_TTL) return plan.id;
  const b = await getBilling();
  // On an error, keep the last known plan and try again in about a minute.
  plan = b.error ? { at: Date.now() - PLAN_TTL + 60_000, id: plan.id } : { at: Date.now(), id: b.plan };
  return plan.id;
}
const isPaid = (p: PlanId) => p === "pro" || p === "enterprise";

async function listWallpapers() {
  const base = await listWallpaperFiles();
  const paid = isPaid(await currentPlan());
  return base.map((w, i) => ({ ...w, locked: !paid && i >= FREE_WALLPAPERS }));
}

async function listWallpaperFiles() {
  if (wallThumbs) return wallThumbs;
  let names: string[] = [];
  try {
    names = (await readdir(wallDir())).filter((f) => WALL_RE.test(f)).sort((a, b) => Number(a.match(WALL_RE)![1]) - Number(b.match(WALL_RE)![1]));
  } catch {
    return [];
  }
  const out: { id: string; name: string; thumb: string }[] = [];
  for (const f of names) {
    const img = nativeImage.createFromBuffer(await readFile(join(wallDir(), f)));
    if (img.isEmpty()) continue;
    out.push({ id: f.replace(/\.png$/, ""), name: `Wallpaper ${f.match(WALL_RE)![1]}`, thumb: jpegUrl(img, 360, 78) });
  }
  return (wallThumbs = out);
}

/** Sets one of the bundled wallpapers as the Windows desktop picture; returns a downscaled copy so the notch can match its colours. */
async function applyWallpaper(id: unknown) {
  if (typeof id !== "string" || !WALL_RE.test(`${id}.png`)) throw new Error("Unknown wallpaper");
  const files = await listWallpaperFiles();
  const index = files.findIndex((w) => w.id === id);
  if (index >= FREE_WALLPAPERS && !isPaid(await currentPlan())) {
    // The plan may have just changed (the user just upgraded): check once more with the server before refusing.
    if (!isPaid(await currentPlan(true))) throw new Error("PRO_ONLY: This wallpaper is part of NotchAI Pro.");
  }
  const src = join(wallDir(), `${id}.png`);
  const buf = await readFile(src); // throws if it doesn't exist
  const img = nativeImage.createFromBuffer(buf);
  if (img.isEmpty()) throw new Error("Could not read the wallpaper");
  let desktop = false;
  if (process.platform === "win32") {
    // Copy out of the install folder so the desktop keeps its picture even if the app is updated or removed.
    const dir = join(app.getPath("userData"), "wallpapers");
    await mkdir(dir, { recursive: true });
    const dest = join(dir, `${id}.png`);
    await copyFile(src, dest);
    const script =
      `Set-ItemProperty 'HKCU:\\Control Panel\\Desktop' WallpaperStyle '10'; Set-ItemProperty 'HKCU:\\Control Panel\\Desktop' TileWallpaper '0'; ` +
      `Add-Type -MemberDefinition '[DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern bool SystemParametersInfo(int a,int b,string c,int d);' -Name W -Namespace N; ` +
      `if([N.W]::SystemParametersInfo(20,0,$env:NOTCH_WALL,3)){'ok'}`;
    desktop = await new Promise<boolean>((resolve) =>
      execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, timeout: 10_000, env: { ...process.env, NOTCH_WALL: dest } }, (_e, out) => resolve(/ok/.test(out ?? ""))),
    );
  }
  return { desktop, data: jpegUrl(img, 1600, 80) };
}

async function saveFile(e: IpcMainInvokeEvent, arg: unknown) {
  const a = arg as { kind?: unknown; name?: unknown; data?: unknown };
  if (a?.kind !== "png" && a?.kind !== "svg") throw new Error("Unsupported file type");
  const kind = a.kind;
  let data: Buffer;
  if (kind === "png") {
    if (typeof a.data !== "string" || a.data.length > 30_000_000 || !PNG_DATA_URL.test(a.data)) throw new Error("Not a PNG image");
    data = Buffer.from(a.data.slice("data:image/png;base64,".length), "base64");
  } else {
    if (typeof a.data !== "string" || a.data.length > 2_000_000 || !/^<svg[\s>]/.test(a.data)) throw new Error("Not an SVG image");
    data = Buffer.from(a.data, "utf8");
  }
  const win = BrowserWindow.fromWebContents(e.sender);
  const opts = {
    title: "Save QR code",
    defaultPath: join(app.getPath("pictures"), safeFileName(a.name, kind)),
    filters: [{ name: kind.toUpperCase(), extensions: [kind] }],
  };
  const { canceled, filePath } = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
  if (canceled || !filePath) return { saved: false };
  const target = filePath.toLowerCase().endsWith(`.${kind}`) ? filePath : `${filePath}.${kind}`;
  await writeFile(target, data);
  return { saved: true, path: target };
}

export const area: ToolArea = {
  register(handle) {
    handle("tool:insight:weather", (_e, lat: unknown, lon: unknown) => weather(lat, lon));
    handle("tool:insight:geocode", (_e, q: unknown) => geocode(q));
    handle("tool:insight:locate", () => locate());
    handle("tool:insight:copy-image", async (_e, dataUrl: unknown) => {
      if (typeof dataUrl !== "string" || dataUrl.length > 30_000_000 || !PNG_DATA_URL.test(dataUrl)) throw new Error("Not a PNG image");
      const png = Buffer.from(dataUrl.slice("data:image/png;base64,".length), "base64");
      if (nativeImage.createFromBuffer(png).isEmpty()) throw new Error("Could not read the image");
      await clipboard.write([new ClipboardItem({ "image/png": new Blob([new Uint8Array(png)], { type: "image/png" }) })]);
      return true;
    });
    handle("tool:insight:save-file", (e, arg: unknown) => saveFile(e, arg));
    handle("tool:insight:desktop-wallpaper", () => desktopWallpaper());
    handle("tool:insight:wallpapers", () => listWallpapers());
    handle("tool:insight:wallpaper-apply", (_e, id: unknown) => applyWallpaper(id));

    handle("tool:insight:tile-doc", (_e, code: unknown) => {
      if (typeof code !== "string") throw new Error("Bad tile");
      const id = tiles.put(code);
      return { id, url: tiles.url(id) };
    });
    handle("tool:insight:tile-drop", (_e, id: unknown) => {
      if (typeof id === "string" && id.length < 80) tiles.drop(id);
    });

    app.whenReady().then(() => {
      protocol.handle(TILE_SCHEME, (req) => tiles.respond(req.url));
    });
  },
  shortcuts: [],
};
