import { useEffect, useRef, useState, type ReactNode } from "react";
import { Delete, ScanFace } from "lucide-react";
import { PIN_LENGTH } from "../../../../shared/vault";

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/* ================= the Face ID glyph ================= */

export type Phase = "off" | "scan" | "ok" | "fail";

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/**
 * The brackets-and-face glyph from the Face ID design. "scan": the brackets and face draw in, then the face glances
 * left and right. "ok": the face folds away, the brackets spin shut into a circle, which turns green with a check.
 * "fail": red, with a shake. The strokes are driven imperatively (stroke-dashoffset), like the original.
 */
export function FaceGlyph({ phase, onDone }: { phase: Phase; onDone?: (p: Phase) => void }) {
  const ref = useRef<SVGSVGElement>(null);
  const run = useRef(0);
  const drawn = useRef<"none" | "brackets" | "all">("none");
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const id = ++run.current;
    const alive = () => run.current === id;
    const corners = [...svg.querySelectorAll<SVGPathElement>(".corners path")];
    const face = [...svg.querySelectorAll<SVGPathElement>(".face path")];
    const check = svg.querySelector<SVGPathElement>(".check")!;
    const ring = svg.querySelector<SVGGElement>(".corners")!;

    const draw = (el: SVGPathElement, on: boolean, dur: number, delay = 0) => {
      el.style.transition = `stroke-dashoffset ${dur}ms cubic-bezier(.65,0,.35,1) ${delay}ms, stroke .35s`;
      el.style.strokeDashoffset = on ? "0" : "100";
    };
    const shape = (t: number) => {
      const h = lerp(40, 30, t);
      const r = lerp(12, 30, t);
      const a = lerp(8, 0, t);
      const x = 50 - h;
      const y = 50 - h;
      const d = `M${x} ${y + r + a} L${x} ${y + r} A${r} ${r} 0 0 1 ${x + r} ${y} L${x + r + a} ${y}`;
      corners.forEach((p) => p.setAttribute("d", d));
    };
    const morph = (dur: number) =>
      new Promise<void>((res) => {
        const t0 = performance.now();
        const frame = (now: number) => {
          if (!alive()) return res();
          const p = Math.min((now - t0) / dur, 1);
          const e = easeInOut(p);
          shape(e);
          ring.setAttribute("transform", `rotate(${e * 90} 50 50)`);
          if (p < 1) requestAnimationFrame(frame);
          else res();
        };
        requestAnimationFrame(frame);
      });
    const reset = () => {
      svg.setAttribute("class", "vt-glyph");
      shape(0);
      ring.removeAttribute("transform");
      [...corners, ...face, check].forEach((p) => {
        p.style.transition = "none";
        p.style.strokeDashoffset = "100";
      });
      drawn.current = "none";
    };
    const drawBrackets = () => corners.forEach((p, i) => draw(p, true, 450, i * 40));
    const drawFace = () => face.forEach((p, i) => draw(p, true, 400, 220 + i * 60));

    void (async () => {
      if (phase === "off") {
        reset();
        return;
      }
      if (phase === "scan") {
        reset();
        await wait(300);
        if (!alive()) return;
        drawBrackets();
        drawFace();
        drawn.current = "all";
        await wait(700);
        if (alive()) svg.classList.add("scan");
        return;
      }
      if (phase === "ok") {
        if (drawn.current === "none") {
          reset();
          await wait(250);
          if (!alive()) return;
          drawBrackets();
          drawn.current = "brackets";
          await wait(420);
          if (!alive()) return;
        }
        svg.classList.remove("scan");
        face.forEach((p, i) => draw(p, false, 220, i * 30));
        await morph(480);
        if (!alive()) return;
        svg.classList.add("ok");
        draw(check, true, 380, 60);
        await wait(300);
        if (!alive()) return;
        svg.classList.add("pop");
        await wait(480);
        if (alive()) done.current?.("ok");
        return;
      }
      // fail
      svg.classList.remove("scan");
      if (drawn.current === "none") {
        reset();
        [...corners, ...face].forEach((p) => {
          p.style.transition = "none";
          p.style.strokeDashoffset = "0";
        });
        drawn.current = "all";
      }
      svg.classList.add("fail");
      await wait(900);
      if (!alive()) return;
      [...face, ...corners].forEach((p) => draw(p, false, 250));
      await wait(260);
      if (alive()) done.current?.("fail");
    })();
    return () => {
      run.current++;
    };
  }, [phase]);

  return (
    <svg ref={ref} className="vt-glyph" viewBox="0 0 100 100" aria-hidden="true">
      <g className="corners">
        {[0, 90, 180, 270].map((r) => (
          <path key={r} pathLength={100} transform={`rotate(${r} 50 50)`} d="M10 30 L10 22 A12 12 0 0 1 22 10 L30 10" />
        ))}
      </g>
      <g className="face">
        <path pathLength={100} d="M34 35 V42" />
        <path pathLength={100} d="M66 35 V42" />
        <path pathLength={100} d="M50 35 V54 Q50 57 46 57 H45" />
        <path pathLength={100} d="M36 66 Q50 75 64 66" />
      </g>
      <path className="check" pathLength={100} d="M36 51 L46 61 L65 40" />
    </svg>
  );
}

/** The black notch the glyph lives in: a pill that springs open while scanning. */
export function GlyphNotch({ phase, onDone, children }: { phase: Phase; onDone?: (p: Phase) => void; children?: ReactNode }) {
  return (
    <div className={`vt-notch${phase !== "off" ? " open" : ""}`}>
      <span className="vt-idle">{children}</span>
      <FaceGlyph phase={phase} onDone={onDone} />
    </div>
  );
}

/* ================= PIN entry ================= */

export function PinDots({ n, shake, tone }: { n: number; shake?: number; tone?: "bad" | "ok" }) {
  return (
    <div key={shake} className={`vt-dots${shake ? " shake" : ""}${tone ? ` ${tone}` : ""}`} aria-label={`${n} of ${PIN_LENGTH} digits`}>
      {Array.from({ length: PIN_LENGTH }, (_, i) => (
        <i key={i} className={i < n ? "on" : ""} />
      ))}
    </div>
  );
}

/** Physical keyboard digits + backspace while `active`. */
export function useDigitKeys(active: boolean, onDigit: (d: string) => void, onBack: () => void) {
  const cb = useRef({ onDigit, onBack });
  cb.current = { onDigit, onBack };
  useEffect(() => {
    if (!active) return;
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        cb.current.onDigit(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        cb.current.onBack();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [active]);
}

export function Keypad({ disabled, onDigit, onBack, onFace, small }: { disabled?: boolean; onDigit: (d: string) => void; onBack: () => void; onFace?: () => void; small?: boolean }) {
  return (
    <div className={`vt-keys${small ? " sm" : ""}`}>
      {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
        <button key={d} type="button" disabled={disabled} onClick={() => onDigit(d)}>
          {d}
        </button>
      ))}
      {onFace ? (
        <button type="button" className="ghost" title="Use face unlock" aria-label="Use face unlock" onClick={onFace}>
          <ScanFace size={small ? 18 : 22} />
        </button>
      ) : (
        <span />
      )}
      <button type="button" disabled={disabled} onClick={() => onDigit("0")}>
        0
      </button>
      <button type="button" className="ghost" aria-label="Delete" disabled={disabled} onClick={onBack}>
        <Delete size={small ? 18 : 22} />
      </button>
    </div>
  );
}

/** Dots + keypad that collect PINs in steps ("Create a PIN", "Confirm it"); `finish` gets all of them and may return an error to start over. */
export function PinSteps({ steps, finish, small, children }: { steps: { title: string; hint?: string }[]; finish: (pins: string[]) => Promise<string | null>; small?: boolean; children?: ReactNode }) {
  const [at, setAt] = useState(0);
  const [pin, setPin] = useState("");
  const [got, setGot] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => () => void (live.current = false), []);

  const push = (d: string) => {
    if (busy) return;
    setErr(null);
    setPin((p) => (p.length < PIN_LENGTH ? p + d : p));
  };
  const back = () => !busy && setPin((p) => p.slice(0, -1));
  useDigitKeys(true, push, back);

  useEffect(() => {
    if (pin.length !== PIN_LENGTH) return;
    const all = [...got, pin];
    if (at < steps.length - 1) {
      const t = setTimeout(() => {
        setGot(all);
        setAt(at + 1);
        setPin("");
      }, 160);
      return () => clearTimeout(t);
    }
    setBusy(true);
    void finish(all).then((e) => {
      if (!live.current) return;
      setBusy(false);
      if (e) {
        setErr(e);
        setShake((n) => n + 1);
        setPin("");
        setGot([]);
        setAt(0);
      }
    });
  }, [pin]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`vt-pinbox${small ? " sm" : ""}`}>
      <div className="vt-ptitle">{steps[at].title}</div>
      <div className={`vt-phint${err ? " bad" : ""}`}>{err ?? steps[at].hint ?? " "}</div>
      <PinDots n={pin.length} shake={shake} tone={err ? "bad" : undefined} />
      <Keypad small={small} disabled={busy} onDigit={push} onBack={back} />
      {children}
    </div>
  );
}
