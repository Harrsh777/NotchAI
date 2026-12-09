import { useCallback, useEffect, useRef, useState } from "react";
import "../../styles/tiles-productivity.css";
import { Calculator } from "lucide-react";
import { copyText, useLocal, type ToolDef } from "../kit";
import { useNotch } from "../context";
import { evaluate, negateLast } from "./calc-logic";

const KEYS = ["C", "±", "%", "÷", "7", "8", "9", "×", "4", "5", "6", "−", "1", "2", "3", "+", "0", ".", "⌫", "="];
const kcls = (k: string) => (k === "=" ? "eq" : "÷×−+".includes(k) ? "op" : "C±%⌫".includes(k) ? "fn" : "");
const KEYMAP: Record<string, string> = { "*": "×", x: "×", "/": "÷", "-": "−", "+": "+", Enter: "=", "=": "=", Backspace: "⌫", "%": "%", ".": ".", ",": ".", "(": "(", ")": ")" };

interface Tape {
  e: string;
  r: number;
}

function CalcView() {
  const { flash } = useNotch();
  const [tape, setTape] = useLocal<Tape[]>("tape", []);
  const [ex, setEx] = useState("");
  const exRef = useRef(ex);
  exRef.current = ex;

  const press = useCallback(
    (k: string) => {
      const cur = exRef.current;
      let next = cur;
      if (k === "C") next = "";
      else if (k === "⌫") next = cur.slice(0, -1);
      else if (k === "±") next = negateLast(cur);
      else if (k === "=") {
        const r = evaluate(cur);
        if (r == null) return;
        setTape((p) => [{ e: cur, r }, ...p].slice(0, 30));
        next = String(r);
      } else next = cur.length < 80 ? cur + k : cur;
      exRef.current = next;
      setEx(next);
    },
    [setTape],
  );

  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        press(e.key);
      } else if (KEYMAP[e.key]) {
        e.preventDefault();
        press(KEYMAP[e.key]);
      } else if (e.key === "Escape" && exRef.current) {
        // Clear first; with an empty expression Escape goes on to close the notch.
        e.stopImmediatePropagation();
        e.preventDefault();
        press("C");
      }
    };
    window.addEventListener("keydown", kd, true);
    return () => window.removeEventListener("keydown", kd, true);
  }, [press]);

  const r = evaluate(ex);
  return (
    <div className="calc">
      <div className="c-tape">
        {tape.length ? (
          tape.map((t, i) => (
            <div key={i} title="Click to copy" onClick={() => void copyText(String(t.r)).then(() => flash("Copied"))}>
              <small>{t.e}</small>
              <b>{t.r}</b>
            </div>
          ))
        ) : (
          <p className="note" style={{ padding: 6 }}>
            Results show here. Click one to copy it.
          </p>
        )}
      </div>
      <div className="c-main">
        <div className="c-disp">
          <div className="c-expr"><span>{ex}</span></div>
          <div className="c-res">{ex ? (r ?? "…") : "0"}</div>
        </div>
        <div className="keys">
          {KEYS.map((k) => (
            <button key={k} type="button" className={`k ${kcls(k)}`} onClick={() => press(k)}>
              {k}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export const tool: ToolDef = {
  key: "calc",
  name: "Calculator",
  icon: Calculator,
  size: [620, 370],
  View: CalcView,
  keywords: "math calculate",
};
