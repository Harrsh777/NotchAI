import { shell } from "electron";
import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, extname, join } from "node:path";
import { getMediaState, mediaCommand } from "./media";
import type { ActionResult } from "../shared/types";

/**
 * Local actions Luma can take. Deliberately narrow and safe: apps are launched only from existing Start Menu
 * shortcuts or a fixed list of Windows URIs. Nothing here runs arbitrary commands.
 */

export type { ActionResult };

// ---------- apps ----------

const BUILTIN: Record<string, { label: string; open: () => Promise<unknown> }> = {
  calculator: { label: "Calculator", open: () => shell.openExternal("calculator:") },
  settings: { label: "Windows Settings", open: () => shell.openExternal("ms-settings:") },
  "windows settings": { label: "Windows Settings", open: () => shell.openExternal("ms-settings:") },
  camera: { label: "Camera", open: () => shell.openExternal("microsoft.windows.camera:") },
  store: { label: "Microsoft Store", open: () => shell.openExternal("ms-windows-store:") },
  "microsoft store": { label: "Microsoft Store", open: () => shell.openExternal("ms-windows-store:") },
  "file explorer": { label: "File Explorer", open: () => shell.openPath(homedir()) },
  explorer: { label: "File Explorer", open: () => shell.openPath(homedir()) },
  files: { label: "File Explorer", open: () => shell.openPath(homedir()) },
  downloads: { label: "Downloads", open: () => shell.openPath(join(homedir(), "Downloads")) },
  documents: { label: "Documents", open: () => shell.openPath(join(homedir(), "Documents")) },
  notepad: { label: "Notepad", open: () => shell.openPath(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "notepad.exe")) },
  spotify: { label: "Spotify", open: () => openSpotify("") },
};

const ALIASES: Record<string, string> = {
  "vs code": "visual studio code",
  vscode: "visual studio code",
  code: "visual studio code",
  word: "word",
  excel: "excel",
  powerpoint: "powerpoint",
  chrome: "google chrome",
  edge: "microsoft edge",
  teams: "microsoft teams",
  outlook: "outlook",
  terminal: "terminal",
};

let shortcutCache: { at: number; items: { name: string; path: string }[] } | null = null;

async function walk(dir: string, out: { name: string; path: string }[], depth = 0) {
  if (depth > 4) return;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) await walk(p, out, depth + 1);
    else if ([".lnk", ".url", ".appref-ms"].includes(extname(e.name).toLowerCase())) {
      const name = basename(e.name, extname(e.name));
      // Skip uninstallers and help links.
      if (!/uninstall|readme|help|documentation|website/i.test(name)) out.push({ name, path: p });
    }
  }
}

async function shortcuts() {
  if (shortcutCache && Date.now() - shortcutCache.at < 5 * 60_000) return shortcutCache.items;
  const roots = [
    join(process.env.ProgramData ?? "C:\\ProgramData", "Microsoft", "Windows", "Start Menu", "Programs"),
    join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Microsoft", "Windows", "Start Menu", "Programs"),
  ];
  const items: { name: string; path: string }[] = [];
  for (const r of roots) await walk(r, items);
  shortcutCache = { at: Date.now(), items };
  return items;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export async function openApp(rawName: string): Promise<ActionResult> {
  const name = norm(rawName);
  if (!name) return { ok: false, message: "Which app should I open?" };
  const builtin = BUILTIN[name];
  if (builtin) {
    await builtin.open();
    return { ok: true, message: `Opened ${builtin.label}.` };
  }
  const wanted = ALIASES[name] ?? name;
  const items = await shortcuts();
  const scored = items
    .map((it) => {
      const n = norm(it.name);
      const score = n === wanted ? 100 : n.startsWith(wanted) ? 80 : n.includes(wanted) ? 60 : wanted.split(" ").every((w) => n.includes(w)) ? 40 : 0;
      return { ...it, score: score - n.length / 100 };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best) return { ok: false, message: `I couldn't find an app called “${rawName}”.` };
  const err = await shell.openPath(best.path);
  if (err) return { ok: false, message: `Couldn't open ${best.name}.` };
  return { ok: true, message: `Opened ${best.name}.` };
}

// ---------- Spotify ----------

function spotifyInstalled(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile("reg", ["query", "HKCU\\Software\\Classes\\spotify"], { windowsHide: true }, (err) => {
      if (!err) return resolve(true);
      execFile("reg", ["query", "HKCR\\spotify"], { windowsHide: true }, (err2) => resolve(!err2));
    });
  });
}

async function openSpotify(query: string) {
  const q = query.trim();
  if (await spotifyInstalled()) return shell.openExternal(q ? `spotify:search:${encodeURIComponent(q)}` : "spotify:");
  return shell.openExternal(q ? `https://open.spotify.com/search/${encodeURIComponent(q)}` : "https://open.spotify.com/");
}

export async function playOnSpotify(query: string): Promise<ActionResult> {
  await openSpotify(query);
  return { ok: true, message: `Opened “${query}” in Spotify. Press play on the result you want.` };
}

// ---------- media ----------

export function media(action: "toggle" | "pause" | "resume" | "next" | "prev"): ActionResult {
  const state = getMediaState();
  if (!state.active) return { ok: false, message: "Nothing is playing right now." };
  if (action === "next" || action === "prev") {
    mediaCommand(action);
    return { ok: true, message: action === "next" ? "Skipped to the next track." : "Back to the previous track." };
  }
  if (action === "pause" && !state.playing) return { ok: true, message: "Already paused." };
  if (action === "resume" && state.playing) return { ok: true, message: "Already playing." };
  mediaCommand("toggle");
  const nowPlaying = action === "pause" ? false : action === "resume" ? true : !state.playing;
  return { ok: true, message: nowPlaying ? `Playing ${state.title ?? ""}`.trim() + "." : "Paused." };
}
