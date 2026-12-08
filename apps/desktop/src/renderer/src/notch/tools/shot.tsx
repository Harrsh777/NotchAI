import { useEffect, useRef, useState } from "react";
import { ClipboardCopy, Cloud, Crop, Download, ScanText } from "lucide-react";
import { EmptyState, type ToolDef } from "../kit";
import { useNotch } from "../context";
import { addMessage, cap, onCap, type AddResult, type ShotView } from "./capture-api";
import "../../styles/tiles-capture.css";

// The last capture survives closing the view (the full-size PNG lives in the main process).
let last: ShotView | null = null;

function ShotView() {
  const { flash, openTool } = useNotch();
  const [shot, setShot] = useState<ShotView | null>(last);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  const take = (s: ShotView | null) => {
    if (!s) return;
    last = s;
    setShot(s);
  };
  const go = async () => {
    if (busy) return;
    setBusy(true);
    try {
      take(await cap<ShotView | null>("region"));
    } catch {
      flash("Screen capture isn't available right now", "error");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const off = onCap<ShotView>("shot-pending", (s) => {
      void cap("take-pending");
      take(s);
    });
    if (started.current) return off;
    started.current = true;
    // Opened by Ctrl+Alt+S: the capture is already waiting. Otherwise start one, like the prototype.
    void cap<ShotView | null>("take-pending").then((p) => {
      if (p) take(p);
      else if (!last) void go();
    });
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const copy = async () => flash((await cap<boolean>("shot-copy", shot!.id)) ? "Screenshot copied" : "Couldn't copy that screenshot", "ok");
  const save = async () => {
    if (await cap<string | null>("shot-save", shot!.id)) flash("Screenshot saved", "ok");
  };
  const toSpace = async () => {
    const m = addMessage(await cap<AddResult>("shot-to-space", shot!.id));
    flash(m.text, m.tone);
  };
  const grab = () => {
    void cap("ocr", { id: shot!.id });
    openTool("textgrab");
  };

  return (
    <div className="shot">
      <div className="shot-prev">
        {shot ? (
          <img src={shot.preview} alt="Your screenshot" />
        ) : (
          <EmptyState icon={<Crop size={22} />}>
            Drag over the area you want.
            <br />
            <button type="button" className="btn primary" disabled={busy} onClick={() => void go()}>
              Capture
            </button>
          </EmptyState>
        )}
      </div>
      <div className="shot-side">
        {shot && (
          <>
            <div className="meta">
              {shot.width} × {shot.height}px
            </div>
            <button type="button" className="btn primary" onClick={() => void copy()}>
              <ClipboardCopy size={13} />
              Copy
            </button>
            <button type="button" className="btn" onClick={() => void save()}>
              <Download size={13} />
              Save PNG
            </button>
            <button type="button" className="btn" onClick={() => void toSpace()}>
              <Cloud size={13} />
              Save to Space
            </button>
            <button type="button" className="btn" onClick={grab}>
              <ScanText size={13} />
              Grab text
            </button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => void go()}>
              New capture
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export const tool: ToolDef = {
  key: "shot",
  name: "Screenshot",
  icon: Crop,
  size: [800, 330],
  View: ShotView,
  keywords: "capture screen snip crop",
};
