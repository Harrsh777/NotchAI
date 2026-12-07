import { apiFetch, isSignedIn, onAuth, setSyncStatus } from "./auth";
import { PORTABLE_SETTINGS, store, type RemoteChanges } from "./store";
import type { Conversation, Note, Script } from "../shared/types";

/**
 * Keeps the signed-in account's scripts, notes, Luma conversations and portable settings in step with the cloud
 * (DynamoDB, partitioned by user id on the server). Local-first: the app always works from its local copy and
 * syncs in the background. Conflicts: last write wins per item, by its updatedAt.
 *
 * Never synced: API keys, calendar links, display placement, startup options (those stay on this PC).
 */

interface SyncState {
  cursor: number;
  /** key -> updatedAt the cloud is known to have (used to detect local edits and deletions). */
  known: Record<string, number>;
  settingsAt: number;
  settingsHash: string;
}

interface Item {
  k: string;
  v?: string;
  updatedAt: number;
  deleted?: boolean;
}

const PULL_EVERY_MS = 2 * 60_000;
const PUSH_DEBOUNCE_MS = 1500;
const BATCH = 50;

let state: SyncState = { cursor: 0, known: {}, settingsAt: 0, settingsHash: "" };
let userId: string | null = null;
let pushTimer: NodeJS.Timeout | null = null;
let pullTimer: NodeJS.Timeout | null = null;
let running: Promise<void> | null = null;
let applyingRemote = false;
let dirty = false;

const portable = () => {
  const s = store().getSettings() as unknown as Record<string, unknown>;
  return Object.fromEntries(PORTABLE_SETTINGS.map((k) => [k, s[k]]));
};

function localItems(): Map<string, Item> {
  const snap = store().snapshot();
  const items = new Map<string, Item>();
  for (const s of snap.scripts) items.set(`SCRIPT#${s.id}`, { k: `SCRIPT#${s.id}`, v: JSON.stringify(s), updatedAt: s.updatedAt });
  for (const n of snap.notes) items.set(`NOTE#${n.id}`, { k: `NOTE#${n.id}`, v: JSON.stringify(n), updatedAt: n.createdAt });
  for (const c of snap.conversations) items.set(`CONV#${c.id}`, { k: `CONV#${c.id}`, v: JSON.stringify(c), updatedAt: c.updatedAt });
  const v = JSON.stringify(portable());
  if (!state.settingsHash) {
    // Never synced on this PC: these are just defaults, so any settings already in the cloud must win.
    state.settingsHash = v;
    state.settingsAt = 1;
  } else if (v !== state.settingsHash) {
    // Changed on this PC since the last sync: stamp them now.
    state.settingsHash = v;
    state.settingsAt = Date.now();
  }
  items.set("SETTINGS", { k: "SETTINGS", v, updatedAt: state.settingsAt });
  return items;
}

async function pull() {
  let more = true;
  while (more) {
    const res = await apiFetch(`/v1/sync?cursor=${state.cursor}`);
    if (!res.ok) throw new Error(`pull ${res.status}`);
    const page = (await res.json()) as { items: (Item & { seq: number })[]; cursor: number; more: boolean };
    const changes: RemoteChanges = { scripts: [], notes: [], conversations: [], deleted: [] };
    let settingsApplied = false;
    const local = localItems();
    for (const it of page.items) {
      const mine = local.get(it.k);
      if (it.k === "SETTINGS") {
        if (!it.deleted && it.v && it.updatedAt > state.settingsAt) {
          try {
            changes.settings = JSON.parse(it.v);
            state.settingsAt = it.updatedAt;
            settingsApplied = true;
          } catch {
            /* ignore a malformed settings blob */
          }
        }
        continue;
      }
      if (it.deleted) {
        if (mine) changes.deleted!.push(it.k);
        delete state.known[it.k];
        continue;
      }
      if (mine && mine.updatedAt >= it.updatedAt) {
        state.known[it.k] = Math.max(state.known[it.k] ?? 0, it.updatedAt);
        continue;
      }
      try {
        const value = JSON.parse(it.v ?? "null");
        if (!value) continue;
        if (it.k.startsWith("SCRIPT#")) changes.scripts!.push(value as Script);
        else if (it.k.startsWith("NOTE#")) changes.notes!.push(value as Note);
        else if (it.k.startsWith("CONV#")) changes.conversations!.push(value as Conversation);
        state.known[it.k] = it.updatedAt;
      } catch {
        /* skip a malformed item rather than failing the whole sync */
      }
    }
    const touched = changes.scripts!.length || changes.notes!.length || changes.conversations!.length || changes.deleted!.length || changes.settings;
    if (touched) {
      applyingRemote = true;
      try {
        store().applyRemote(changes);
        if (settingsApplied) state.settingsHash = JSON.stringify(portable());
      } finally {
        applyingRemote = false;
      }
    }
    state.cursor = page.cursor;
    store().writeSyncState(state);
    more = page.more;
  }
}

async function push() {
  const local = localItems();
  const pending: Item[] = [];
  for (const it of local.values()) if (state.known[it.k] !== it.updatedAt) pending.push(it);
  for (const k of Object.keys(state.known)) if (!local.has(k)) pending.push({ k, deleted: true, updatedAt: Date.now() });
  for (let i = 0; i < pending.length; i += BATCH) {
    const batch = pending.slice(i, i + BATCH);
    const res = await apiFetch("/v1/sync", { method: "POST", body: JSON.stringify({ items: batch }) });
    if (!res.ok) throw new Error(`push ${res.status}`);
    const out = (await res.json()) as { rejected: { k: string; reason: string }[] };
    const rejected = new Map(out.rejected.map((r) => [r.k, r.reason]));
    for (const it of batch) {
      const why = rejected.get(it.k);
      if (why === "stale") continue; // the cloud has something newer; the next pull brings it
      if (why) {
        state.known[it.k] = it.updatedAt; // permanently unsyncable (e.g. too large): don't retry forever
        continue;
      }
      if (it.deleted) delete state.known[it.k];
      else state.known[it.k] = it.updatedAt;
    }
    store().writeSyncState(state);
  }
}

async function cycle() {
  if (!isSignedIn() || !userId) return;
  setSyncStatus({ state: "syncing", lastSync: undefined });
  try {
    await pull();
    await push();
    await pull(); // pick up anything that raced with our push
    if (dirty) {
      dirty = false;
      await push();
    }
    store().seedWelcomeIfEmpty();
    setSyncStatus({ state: "idle", lastSync: Date.now() });
  } catch (err) {
    const msg = (err as Error).message;
    const offline = err instanceof TypeError || /fetch failed|aborted|timeout/i.test(msg);
    setSyncStatus({ state: offline ? "offline" : "error", error: offline ? undefined : "Couldn't sync. We'll retry shortly." });
  }
}

/** Runs a sync now (or after the one in flight). */
export function syncNow(): Promise<void> {
  if (running) {
    dirty = true;
    return running;
  }
  running = cycle().finally(() => (running = null));
  return running;
}

function schedulePush() {
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void syncNow(), PUSH_DEBOUNCE_MS);
}

function start(id: string) {
  userId = id;
  state = store().readSyncState<SyncState>({ cursor: 0, known: {}, settingsAt: 0, settingsHash: "" });
  void syncNow();
  pullTimer = setInterval(() => void syncNow(), PULL_EVERY_MS);
}

function stop() {
  userId = null;
  if (pushTimer) clearTimeout(pushTimer);
  if (pullTimer) clearInterval(pullTimer);
  pushTimer = pullTimer = null;
}

/** Wires sync to the sign-in state and to local edits. Call once at startup. */
export function initSync() {
  let current: string | null = null;
  onAuth((s) => {
    const id = s.status === "signed-in" ? s.user.id : null;
    if (id === current) return;
    current = id;
    stop();
    if (id) start(id);
  });
  store().onChange(() => {
    if (!userId || applyingRemote) return;
    schedulePush();
  });
}
