import { useEffect, useRef, useState } from "react";
import { ClipboardCopy, ScanText } from "lucide-react";
import { copyText, type ToolDef } from "../kit";
import { useNotch } from "../context";
import { cap, onCap, type OcrState, type ShotView } from "./capture-api";
import "../../styles/tiles-capture.css";

const IDLE = "Runs on this device. Nothing is uploaded.";
// Survives closing the view; `applied` makes sure a finished result is only put in the box once.
let lastText = "";
let applied = 0;

function TextGrabView() {
  const { flash } = useNotch();
  const [text, setText] = useState(lastText);
  const [state, setState] = useState<OcrState | null>(null);
  const [over, setOver] = useState(false);
  const [picking, setPicking] = useState(false);
  const started = useRef(false);

  const apply = (s: OcrState | null | undefined) => {
    if (!s) return;
    setState(s);
    if (s.phase === "done" && s.at > applied) {
      applied = s.at;
      lastText = s.text ?? "";
      setText(lastText);
    }
  };
  const busy = state?.phase === "loading" || state?.phase === "reading";

  const readImage = async (f: File) => {
    if (f.size > 40 * 1024 ** 2) return flash("That image is too large (40 MB limit)", "warn");
    apply(await cap<OcrState>("ocr", { bytes: new Uint8Array(await f.arrayBuffer()) }));
  };

  useEffect(() => {
    const off = onCap<OcrState>("ocr-state", apply);
    if (!started.current) {
      started.current = true;
      void cap<OcrState>("ocr-state").then((s) => {
        // A result that finished while the view was closed (Ctrl+Alt+T) is picked up; an old one is not re-applied.
        apply(s?.phase === "done" || s?.phase === "error" ? (s.at > applied ? s : null) : s);
      });
    }
    const onPaste = (e: ClipboardEvent) => {
      const f = Array.from(e.clipboardData?.files ?? []).find((x) => x.type.startsWith("image/"));
      if (f) {
        e.preventDefault();
        void readImage(f);
      }
    };
    document.addEventListener("paste", onPaste);
    return () => {
      off();
      document.removeEventListener("paste", onPaste);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fromScreen = async () => {
    if (busy || picking) return;
    setPicking(true);
    try {
      const s = await cap<ShotView | null>("region");
      if (s) apply(await cap<OcrState>("ocr", { id: s.id }));
    } catch {
      flash("Screen capture isn't available right now", "error");
    } finally {
      setPicking(false);
    }
  };

  const status = busy
    ? state!.phase === "loading"
      ? "Loading text engine…"
      : "Reading…"
    : state?.phase === "error"
      ? (state.msg ?? "Couldn't read that image.")
      : state?.phase === "done" && state.at === applied
        ? state.words
          ? `Found ${state.words} word${state.words === 1 ? "" : "s"}`
          : "No text found"
        : IDLE;

  return (
    <div className="ocr">
      <div
        className={`ocr-l${over ? " over" : ""}`}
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
          const f = Array.from(e.dataTransfer.files).find((x) => x.type.startsWith("image/"));
          e.preventDefault();
          if (f) void readImage(f);
          else flash("Drop an image to read its text", "warn");
        }}
      >
        <button type="button" className="btn primary" disabled={busy || picking} onClick={() => void fromScreen()}>
          <ScanText size={14} />
          Grab from screen
        </button>
        <p>
          Drag over any text on your screen, even text inside images or videos.
          <br />
          <br />
          You can also paste or drop an image here.
        </p>
      </div>
      <div className="ocr-r">
        <textarea
          className="input"
          placeholder="Text you grab appears here"
          spellCheck={false}
          value={text}
          onChange={(e) => {
            lastText = e.target.value;
            setText(e.target.value);
          }}
        />
        <div className="bar">
          <span id="oStat" role="status">
            {status}
          </span>
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              const t = text.trim();
              if (!t) return flash("Nothing to copy yet", "warn");
              void copyText(t).then(() => flash("Text copied", "ok"));
            }}
          >
            <ClipboardCopy size={13} />
            Copy
          </button>
        </div>
      </div>
    </div>
  );
}

export const tool: ToolDef = {
  key: "textgrab",
  name: "Grab text",
  icon: ScanText,
  size: [800, 330],
  View: TextGrabView,
  keywords: "ocr text from image screen copy",
};
