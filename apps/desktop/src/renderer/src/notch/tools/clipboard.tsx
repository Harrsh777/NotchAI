import { useCallback, useEffect, useState } from "react";
import "../../styles/tiles-productivity.css";
import { Clipboard, X } from "lucide-react";
import { EmptyState, ToolActions, Toggle, ago, type ToolDef } from "../kit";
import { useNotch } from "../context";

interface ClipItem {
  id: string;
  t: string;
  len: number;
  at: number;
  image?: { thumb: string; w: number; h: number; bytes: number };
}
interface ClipState {
  paused: boolean;
  items: ClipItem[];
}

const invoke = (op: string, ...a: unknown[]) => window.notch.tool.invoke(`productivity:${op}`, ...a) as Promise<any>;

/** Live history from the main-process watcher: initial list plus pushed changes. */
function useClips(): ClipState & { apply(s: ClipState | undefined): void } {
  const [s, setS] = useState<ClipState>({ paused: false, items: [] });
  const apply = useCallback((n: ClipState | undefined) => {
    if (n && Array.isArray(n.items)) setS(n);
  }, []);
  useEffect(() => {
    let live = true;
    invoke("clipboard-list")
      .then((n) => live && apply(n))
      .catch(() => undefined);
    const off = window.notch.tool.on("productivity:clipboard-changed", apply);
    return () => {
      live = false;
      off();
    };
  }, [apply]);
  return { ...s, apply };
}

function ClipFace() {
  const { items, paused } = useClips();
  return (
    <>
      <div className="fh">
        <Clipboard size={13} />
        <span>Clipboard</span>
        <span className="fh-r">{paused ? "Paused" : items.length || ""}</span>
      </div>
      {items.length ? (
        <div className="clip-list">
          {items.slice(0, 4).map((c) => (
            <div className="clip-i" key={c.id}>
              {c.image ? <img className="clip-th" src={c.image.thumb} alt="Copied image" /> : c.t.slice(0, 120)}
            </div>
          ))}
        </div>
      ) : (
        <div className="f-empty">{paused ? "Capturing is paused" : "Copy something"}</div>
      )}
    </>
  );
}

function ClipView() {
  const { items, paused, apply } = useClips();
  const { flash } = useNotch();
  const copy = async (c: ClipItem) => {
    const ok = await invoke("clipboard-copy", c.id).catch(() => false);
    flash(ok ? "Copied" : "That item is gone", ok ? undefined : "warn");
  };
  return (
    <div className="clip-v">
      <ToolActions>
        <label className="pause-sw">
          Pause capturing
          <Toggle small on={paused} title={paused ? "Resume capturing" : "Pause capturing"} onClick={() => void invoke("clipboard-pause", !paused).then(apply)} />
        </label>
        <button type="button" className="btn sm ghost" disabled={!items.length} onClick={() => void invoke("clipboard-clear").then(apply)}>
          Clear
        </button>
      </ToolActions>
      {items.length ? (
        <div className="list">
          {items.map((c) => (
            <div className="li clickable" key={c.id} title="Click to copy" onClick={() => void copy(c)}>
              <div className="li-main">
                {c.image ? (
                  <img className="clip-th" src={c.image.thumb} alt="Copied image" />
                ) : (
                  <div className="clamp2">{c.t.slice(0, 400)}</div>
                )}
                <span className="li-sub">
                  {ago(c.at)} · {c.image ? `Image ${c.image.w}×${c.image.h}` : `${c.len.toLocaleString()} characters`}
                </span>
              </div>
              <button
                type="button"
                className="iconbtn sm"
                aria-label="Remove"
                onClick={(e) => {
                  e.stopPropagation();
                  void invoke("clipboard-remove", c.id).then(apply);
                }}
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="list">
          <EmptyState icon={<Clipboard size={22} />}>
            {paused ? (
              "Capturing is paused."
            ) : (
              <>
                Copy anything and it lands here.
                <br />
                Click an item to copy it again.
              </>
            )}
          </EmptyState>
        </div>
      )}
      <p className="note">Text and images, your 50 latest copies. Kept on this PC and never sent anywhere; obvious passwords and keys are skipped.</p>
    </div>
  );
}

export const tool: ToolDef = {
  key: "clipboard",
  name: "Clipboard",
  icon: Clipboard,
  span: "b",
  size: [800, 330],
  Face: ClipFace,
  View: ClipView,
  keywords: "copy paste history",
};
