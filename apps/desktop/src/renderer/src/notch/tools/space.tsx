import { useRef, useState, useSyncExternalStore } from "react";
import { Cloud, Download, Plus, Trash2 } from "lucide-react";
import { EmptyState, fmtB, Ring, ToolActions, type ToolDef } from "../kit";
import { useNotch } from "../context";
import { addMessage, cap, onCap, type AddResult, type SpaceItem } from "./capture-api";
import "../../styles/tiles-capture.css";

/* ---- shared state: the shelf is loaded once from main and refreshed on its change event ---- */

interface SpaceStats {
  count: number;
  bytes: number;
  free: number;
  cap: number;
}
interface SpaceSnap {
  loaded: boolean;
  items: SpaceItem[];
  stats: SpaceStats;
  thumbs: Record<string, string>;
}
let snap: SpaceSnap = { loaded: false, items: [], stats: { count: 0, bytes: 0, free: 0, cap: 0 }, thumbs: {} };
const subs = new Set<() => void>();
let started = false;
const emit = () => subs.forEach((f) => f());

async function refresh() {
  try {
    const r = await cap<{ items: SpaceItem[]; stats: SpaceStats } | undefined>("space-list");
    if (!r) return;
    snap = { ...snap, loaded: true, items: r.items, stats: r.stats };
    emit();
    const need = r.items.filter((i) => i.mime.startsWith("image/") && !(i.id in snap.thumbs)).map((i) => i.id);
    if (need.length) {
      const t = await cap<Record<string, string> | undefined>("space-thumbs", need.slice(0, 60));
      if (t) {
        snap = { ...snap, thumbs: { ...snap.thumbs, ...t } };
        emit();
      }
    }
  } catch {
    /* main not ready; the next event retries */
  }
}

function useSpace(): SpaceSnap {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      if (!started) {
        started = true;
        onCap("space-changed", () => void refresh());
        void refresh();
      }
      return () => void subs.delete(cb);
    },
    () => snap,
  );
}

/**
 * Copy files into Notch Space. Accepts disk paths and/or File objects (dropped, picked or pasted). Files without a disk
 * path (a pasted image) are sent as bytes. Resolves with what was added and what was skipped (and why).
 */
export async function addToSpace(items: (File | string)[]): Promise<AddResult> {
  const paths: string[] = [];
  const files = items.filter((i): i is File => typeof i !== "string");
  const known = files.length ? window.notch.tool.pathsFor(files) : [];
  const result: AddResult = { added: [], skipped: [] };
  const merge = (r: AddResult | undefined) => {
    if (!r) return;
    result.added.push(...r.added);
    result.skipped.push(...r.skipped);
  };
  for (const i of items) if (typeof i === "string") paths.push(i);
  for (let k = 0; k < files.length; k++) {
    if (known[k]) paths.push(known[k]);
    else if (files[k].size > 100 * 1024 ** 2) result.skipped.push({ name: files[k].name, why: "is too big to add this way" });
    else merge(await cap<AddResult>("space-add-bytes", files[k].name || "Pasted file", new Uint8Array(await files[k].arrayBuffer()), files[k].type));
  }
  if (paths.length) merge(await cap<AddResult>("space-add", paths));
  return result;
}

const extOf = (n: string) => (n.includes(".") ? n.split(".").pop()!.slice(0, 4).toUpperCase() : "FILE");

/* ---- tile face ---- */

function SpaceFace() {
  const { items, stats } = useSpace();
  const n = items.length;
  return (
    <div className="ring-row">
      <Ring fraction={Math.min(1, n / 24)} label={n} />
      <div className="ring-t">
        <b>Notch Space</b>
        <span>{n ? `${n} file${n > 1 ? "s" : ""} · ${fmtB(stats.bytes)}` : "Drop files to keep them here"}</span>
      </div>
    </div>
  );
}

/* ---- view ---- */

function SpaceView() {
  const { flash } = useNotch();
  const { items, stats, thumbs, loaded } = useSpace();
  const [over, setOver] = useState(false);
  const busy = useRef(false);

  const say = (r: AddResult | null | undefined) => {
    const m = addMessage(r);
    flash(m.text, m.tone);
  };
  const add = async (src: (File | string)[]) => {
    if (busy.current || !src.length) return;
    busy.current = true;
    try {
      say(await addToSpace(src));
    } catch {
      flash("Couldn't add that to Notch Space", "error");
    } finally {
      busy.current = false;
    }
  };
  const pick = async () => say(await cap<AddResult>("space-pick"));

  return (
    <>
      <ToolActions>
        <span className="v-meta">
          {items.length} file{items.length === 1 ? "" : "s"} · {fmtB(stats.bytes)}
        </span>
        <button type="button" className="btn sm primary" onClick={() => void pick()}>
          <Plus size={13} />
          Add files
        </button>
      </ToolActions>
      <div
        className={`space${over ? " over" : ""}`}
        data-drop-zone
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          setOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
        }}
        onDrop={(e) => {
          setOver(false);
          const fs = Array.from(e.dataTransfer.files);
          if (!fs.length) return;
          e.preventDefault();
          void add(fs);
        }}
      >
        {items.length ? (
          <div className="sp-grid">
            {items.map((f) => (
              <div
                key={f.id}
                className="fcard"
                draggable
                title={`${f.name}\nDrag it out to save it anywhere`}
                onDragStart={(e) => {
                  e.preventDefault();
                  void cap("space-drag", f.id);
                }}
                onClick={() => void cap("space-open", f.id).then((ok) => ok || flash("Couldn't open that file", "warn"))}
                onContextMenu={(e) => {
                  e.preventDefault();
                  void cap("space-reveal", f.id);
                }}
              >
                <div className="fthumb" style={thumbs[f.id] ? { backgroundImage: `url(${thumbs[f.id]})` } : undefined}>
                  {thumbs[f.id] ? "" : extOf(f.name)}
                </div>
                <div className="nm">{f.name}</div>
                <div className="sz">{fmtB(f.size)}</div>
                <div className="acts">
                  <button
                    type="button"
                    title="Save a copy…"
                    onClick={(e) => {
                      e.stopPropagation();
                      void cap<string | null>("space-save-as", f.id).then((p) => p && flash("Saved a copy", "ok"));
                    }}
                  >
                    <Download size={12} />
                  </button>
                  <button
                    type="button"
                    title="Remove from Notch Space"
                    onClick={(e) => {
                      e.stopPropagation();
                      void cap("space-remove", f.id);
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState icon={<Cloud size={26} />}>
            {loaded ? (
              <>
                Drop anything here and it stays in your notch.
                <br />
                Images, PDFs, zips, anything.
              </>
            ) : (
              "Loading…"
            )}
          </EmptyState>
        )}
      </div>
      <div className="sp-foot">
        <span>{stats.free ? `Stored on this device · ${fmtB(stats.free)} free` : "Stored on this device"}</span>
        <span>Drag a file out to save it anywhere</span>
      </div>
    </>
  );
}

export const tool: ToolDef = {
  key: "space",
  name: "Notch Space",
  icon: Cloud,
  span: "w",
  size: [800, 330],
  Face: SpaceFace,
  View: SpaceView,
  keywords: "files shelf stash drop tray",
};

/** Used by useEffect-free callers (search results) that only need the current item list. */
export const getSpaceItems = () => snap.items;
export { useSpace };
