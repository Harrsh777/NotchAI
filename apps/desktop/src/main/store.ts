import { app } from "electron";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { DEFAULT_SETTINGS, type Conversation, type DeepPartial, type Note, type Script, type Settings, type StoreSnapshot } from "../shared/types";

/**
 * Local persistence, one folder per account (multi-tenant on the PC too): %APPDATA%/NotchAI/data/users/<user id>/.
 * The cloud copy (see sync.ts) is kept per account as well. While signed out there is only an empty "guest"
 * state that holds appearance settings, so nobody can see another account's scripts, notes or conversations.
 * Writes are atomic (tmp file + rename) so a crash can't corrupt data.
 */

const WELCOME_SCRIPT = `Hi, I'm NotchAI. I live right under your camera, so you can read this and still look your audience in the eye.

Turn on **voice follow** and I'll scroll as you speak. Pause, and I'll wait for you. Skip a line, and I'll catch up.

Highlight the words that matter with double asterisks, like **this**, and they'll glow while you read.

Press Ctrl + Alt + Space to pause, and Ctrl + Alt + Up or Down to change the pace. When you're done, press Escape.`;

type Listener = (snapshot: StoreSnapshot) => void;
const MAX_CONVERSATIONS = 100;

function deepMerge<T>(base: T, patch: any): T {
  if (typeof base !== "object" || base === null || Array.isArray(base)) return (patch ?? base) as T;
  const out: any = { ...base };
  for (const [k, v] of Object.entries(patch ?? {})) {
    out[k] = v !== null && typeof v === "object" && !Array.isArray(v) && typeof (base as any)[k] === "object" && (base as any)[k] !== null
      ? deepMerge((base as any)[k], v)
      : v;
  }
  return out;
}

/** Settings that follow the account to other PCs. Everything else (display, keys, startup...) is per device. */
export const PORTABLE_SETTINGS = ["theme", "accent", "opacity", "language", "assistantMode", "prompter", "hoverToExpand", "saveHistory", "layout", "tiles", "pulse"] as const;

export interface RemoteChanges {
  scripts?: Script[];
  notes?: Note[];
  conversations?: Conversation[];
  /** Keys such as "SCRIPT#id" removed on another device. */
  deleted?: string[];
  settings?: DeepPartial<Settings>;
}

class Store {
  private base = join(app.getPath("userData"), "data");
  private userId: string | null = null;
  private dir = join(this.base, "guest");
  private settings: Settings = DEFAULT_SETTINGS;
  private scripts: Script[] = [];
  private notes: Note[] = [];
  private conversations: Conversation[] = [];
  private listeners = new Set<Listener>();

  constructor() {
    this.load(null);
  }

  private load(userId: string | null) {
    this.userId = userId;
    this.dir = userId ? join(this.base, "users", userId) : join(this.base, "guest");
    mkdirSync(this.dir, { recursive: true });
    const stored: any = this.read("settings.json", {});
    delete stored.server; // removed: the app talks to the NotchAI cloud with the account's own token
    this.settings = deepMerge(DEFAULT_SETTINGS, stored);
    delete (this.settings as any).server;
    this.scripts = userId ? this.read<Script[]>("scripts.json", []) : [];
    this.notes = userId ? this.read<Note[]>("notes.json", []) : [];
    this.conversations = userId ? this.read<Conversation[]>("conversations.json", []) : [];
  }

  /** Switches to an account's data (or back to the signed-out guest state). */
  switchUser(userId: string | null) {
    if (userId === this.userId) return;
    if (userId) this.claimLegacyData(userId);
    this.load(userId);
    this.emit();
  }

  get currentUser() {
    return this.userId;
  }

  /** Data created before accounts existed (flat files in data/) moves into the first account that signs in. */
  private claimLegacyData(userId: string) {
    const target = join(this.base, "users", userId);
    const marker = join(this.base, ".legacy-claimed");
    if (existsSync(target) || existsSync(marker)) return;
    const legacy = ["scripts.json", "notes.json", "conversations.json", "settings.json"].filter((f) => existsSync(join(this.base, f)));
    if (!legacy.some((f) => f !== "settings.json")) return;
    mkdirSync(target, { recursive: true });
    for (const f of legacy) renameSync(join(this.base, f), join(target, f));
    writeFileSync(marker, new Date().toISOString());
  }

  /** The very first sign-in on an empty account gets the welcome script. */
  seedWelcomeIfEmpty() {
    if (!this.userId || this.scripts.length || this.settings.activeScriptId) return;
    const now = Date.now();
    const welcome: Script = { id: randomUUID(), title: "Welcome to NotchAI", body: WELCOME_SCRIPT, createdAt: now, updatedAt: now };
    this.scripts = [welcome];
    this.settings = { ...this.settings, activeScriptId: welcome.id };
    this.write("scripts.json", this.scripts);
    this.write("settings.json", this.settings);
    this.emit();
  }

  private requireUser() {
    if (!this.userId) throw new Error("Sign in to NotchAI first.");
  }

  private read<T>(file: string, fallback: T): T {
    try {
      return JSON.parse(readFileSync(join(this.dir, file), "utf8")) as T;
    } catch {
      return fallback;
    }
  }

  private write(file: string, data: unknown) {
    const target = join(this.dir, file);
    const tmp = `${target}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
    renameSync(tmp, target);
  }

  /** Per-account sync bookkeeping (cursor, what the cloud already has). */
  readSyncState<T>(fallback: T): T {
    return this.read("sync.json", fallback);
  }
  writeSyncState(data: unknown) {
    if (this.userId) this.write("sync.json", data);
  }

  private emit() {
    const snap = this.snapshot();
    for (const l of this.listeners) l(snap);
  }

  onChange(l: Listener) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  snapshot(): StoreSnapshot {
    return { settings: this.settings, scripts: this.scripts, notes: this.notes, conversations: this.conversations };
  }

  getSettings() {
    return this.settings;
  }

  updateSettings(patch: DeepPartial<Settings>) {
    this.settings = deepMerge(this.settings, patch);
    if (this.userId && patch.saveHistory === false && this.conversations.length) {
      this.conversations = [];
      this.write("conversations.json", this.conversations);
    }
    this.write("settings.json", this.settings);
    this.emit();
    return this.settings;
  }

  upsertScript(input: Partial<Script> & { id?: string }): Script {
    this.requireUser();
    const now = Date.now();
    const existing = input.id ? this.scripts.find((s) => s.id === input.id) : undefined;
    let script: Script;
    if (existing) {
      script = { ...existing, title: input.title ?? existing.title, body: input.body ?? existing.body, updatedAt: now };
      this.scripts = this.scripts.map((s) => (s.id === script.id ? script : s));
    } else {
      script = { id: randomUUID(), title: input.title?.trim() || "Untitled script", body: input.body ?? "", createdAt: now, updatedAt: now };
      this.scripts = [script, ...this.scripts];
    }
    this.write("scripts.json", this.scripts);
    this.emit();
    return script;
  }

  deleteScript(id: string) {
    this.requireUser();
    this.scripts = this.scripts.filter((s) => s.id !== id);
    this.write("scripts.json", this.scripts);
    if (this.settings.activeScriptId === id) this.updateSettings({ activeScriptId: this.scripts[0]?.id ?? null });
    else this.emit();
  }

  saveConversation(c: Conversation) {
    if (!this.userId || !this.settings.saveHistory) return;
    const rest = this.conversations.filter((x) => x.id !== c.id);
    // Newest first, capped so the file stays small.
    this.conversations = [c, ...rest].slice(0, MAX_CONVERSATIONS);
    this.write("conversations.json", this.conversations);
    this.emit();
  }

  deleteConversation(id?: string) {
    this.requireUser();
    this.conversations = id ? this.conversations.filter((c) => c.id !== id) : [];
    this.write("conversations.json", this.conversations);
    this.emit();
  }

  addNote(text: string, source: Note["source"]): Note {
    this.requireUser();
    const note: Note = { id: randomUUID(), text: text.trim(), source, createdAt: Date.now() };
    this.notes = [note, ...this.notes];
    this.write("notes.json", this.notes);
    this.emit();
    return note;
  }

  deleteNote(id: string) {
    this.requireUser();
    this.notes = this.notes.filter((n) => n.id !== id);
    this.write("notes.json", this.notes);
    this.emit();
  }

  /** Applies changes that arrived from the cloud (another device) in one write and one UI update. */
  applyRemote(c: RemoteChanges) {
    if (!this.userId) return;
    const deleted = new Set(c.deleted ?? []);
    const merge = <T extends { id: string }>(local: T[], incoming: T[] | undefined, prefix: string, sort: (a: T, b: T) => number) => {
      const map = new Map(local.map((x) => [x.id, x]));
      for (const x of incoming ?? []) map.set(x.id, x);
      for (const k of deleted) if (k.startsWith(prefix)) map.delete(k.slice(prefix.length));
      return [...map.values()].sort(sort);
    };
    this.scripts = merge(this.scripts, c.scripts, "SCRIPT#", (a, b) => b.updatedAt - a.updatedAt);
    this.notes = merge(this.notes, c.notes, "NOTE#", (a, b) => b.createdAt - a.createdAt);
    this.conversations = merge(this.conversations, c.conversations, "CONV#", (a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CONVERSATIONS);
    if (c.settings) this.settings = deepMerge(this.settings, c.settings);
    if (this.settings.activeScriptId && !this.scripts.some((s) => s.id === this.settings.activeScriptId)) {
      this.settings = { ...this.settings, activeScriptId: this.scripts[0]?.id ?? null };
    }
    this.write("scripts.json", this.scripts);
    this.write("notes.json", this.notes);
    this.write("conversations.json", this.conversations);
    this.write("settings.json", this.settings);
    this.emit();
  }

  /** Privacy control: wipe this account's data on this PC (the deletions then sync to the cloud). */
  deleteAll() {
    this.requireUser();
    this.scripts = [];
    this.notes = [];
    this.conversations = [];
    this.write("conversations.json", this.conversations);
    this.write("scripts.json", this.scripts);
    this.write("notes.json", this.notes);
    this.settings = { ...DEFAULT_SETTINGS, onboarded: true, tourDone: true, activeScriptId: null };
    this.write("settings.json", this.settings);
    this.emit();
  }

  /** Removes everything stored locally for an account (used when the account is deleted). */
  purgeUser(userId: string) {
    if (this.userId === userId) this.switchUser(null);
    rmSync(join(this.base, "users", userId), { recursive: true, force: true });
  }
}

let instance: Store | null = null;
export function store(): Store {
  if (!instance) instance = new Store();
  return instance;
}
