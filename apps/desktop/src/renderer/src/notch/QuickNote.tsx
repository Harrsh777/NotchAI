import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Mic, NotebookPen, Square, X } from "lucide-react";
import { Transcriber, type TranscriberState } from "../lib/transcriber";
import { useBus, useNotch } from "./context";

export function QuickNote() {
  const { close, flash, setLevel, setListening, autoListen } = useNotch();
  const [text, setText] = useState("");
  const [partial, setPartial] = useState("");
  const [micState, setMicState] = useState<TranscriberState>("idle");
  const [usedVoice, setUsedVoice] = useState(false);
  const t = useRef<Transcriber | null>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  const stop = useCallback(() => {
    t.current?.stop();
    t.current = null;
    setListening(false);
  }, [setListening]);

  const start = useCallback(() => {
    if (t.current) return;
    const tr = new Transcriber("dictation", {
      onPartial: setPartial,
      onFinal: (s) => {
        setPartial("");
        setText((cur) => (cur && !/\s$/.test(cur) ? `${cur} ${s}` : cur + s));
      },
      onLevel: setLevel,
      onState: (s) => {
        setMicState(s);
        if (s === "idle" || s === "error") setLevel(0);
      },
      onError: (m) => {
        flash(m, "error");
        t.current = null;
        setListening(false);
      },
    });
    t.current = tr;
    setUsedVoice(true);
    setListening(true);
    void tr.start();
  }, [flash, setLevel, setListening]);

  useBus("toggle-mic", () => (t.current ? stop() : start()));

  useEffect(() => {
    if (autoListen) start();
    else areaRef.current?.focus();
    return () => {
      t.current?.abort();
      t.current = null;
      setListening(false);
      setLevel(0);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async () => {
    const body = [text, partial].filter(Boolean).join(" ").trim();
    t.current?.abort();
    t.current = null;
    setListening(false);
    if (!body) return close();
    await window.notch.store.addNote(body, usedVoice ? "voice" : "typed");
    close();
    flash("Saved to notes");
  };

  const listening = micState === "listening" || micState === "starting";

  return (
    <div className="quicknote">
      <header className="cp-bar">
        <div className="cp-title">
          <NotebookPen size={14} className="accent" />
          <span>Quick note</span>
          {listening && <span className="live-dot">{micState === "starting" ? "connecting" : "listening"}</span>}
        </div>
        <span className="camera-gap" />
        <button className="icon-btn" onClick={close} title="Discard (Esc)">
          <X size={15} />
        </button>
      </header>
      <div className="qn-body">
        <textarea
          ref={areaRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void save();
            }
          }}
          placeholder={listening ? "Start talking…" : "Type or dictate a thought…"}
          rows={3}
        />
        {partial && <div className="qn-partial">{partial}</div>}
      </div>
      <footer className="qn-actions">
        <button className={`chip ${listening ? "on" : ""}`} onClick={() => (t.current ? stop() : start())}>
          {listening ? <Square size={11} fill="currentColor" /> : <Mic size={13} />}
          {listening ? "Stop" : "Dictate"}
        </button>
        <span className="qn-hint">Ctrl + Enter to save</span>
        <button className="btn primary" onClick={save}>
          <Check size={14} /> Save
        </button>
      </footer>
    </div>
  );
}
