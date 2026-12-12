import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Check, CloudOff, Copy, CreditCard, Eye, EyeOff, File as FileIcon, FileText, Image as ImageIcon, KeyRound, Lock, LockKeyhole, Music, Pencil, Play, Plus, ScanFace, Search, Settings, ShieldCheck, StickyNote, Trash2, X, Download } from "lucide-react";
import { EmptyState, fmtB, readLocal, Toggle, ToolActions, useLocal, type ToolDef } from "../kit";
import { useNotch } from "../context";
import { vaultApi, vaultUrl, useVaultStatus } from "../../lib/vault";
import { groupOf, INLINE_MIME, PIN_LENGTH, validatePin, type CardData, type LoginData, type NoteData, type VaultItemMeta, type VaultKind, type VaultStatus } from "../../../../shared/vault";
import { GlyphNotch, Keypad, PinDots, PinSteps, useDigitKeys, type Phase } from "./vault-ui";
import "../../styles/tiles-vault.css";

const focusWin = () => window.notch.notch.focus();
const mmss = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : `${s}s`;
};

/* ================= unlock screen ================= */

function useClock() {
  const fmt = () => {
    const d = new Date();
    return { time: d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(/\s?[AP]M/i, ""), date: d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }) };
  };
  const [c, setC] = useState(fmt);
  useEffect(() => {
    const t = setInterval(() => setC(fmt()), 15_000);
    return () => clearInterval(t);
  }, []);
  return c;
}

interface Gate {
  /** Set while an unlock animation is running, so the library doesn't appear before it ends. */
  holding: { current: boolean };
  reveal(): void;
}

function LockScreen({ st, refresh, gate, onRecover }: { st: VaultStatus; refresh: () => Promise<VaultStatus | null>; gate: Gate; onRecover: () => void }) {
  const [phase, setPhase] = useState<Phase>("off");
  const [pin, setPin] = useState("");
  const [shake, setShake] = useState(0);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [wait, setWait] = useState(st.wait);
  const working = useRef(false);
  const facing = useRef(false);
  const now = useClock();
  const faceOn = st.helloEnrolled && st.helloAvailable;

  useEffect(() => {
    focusWin();
    return () => void vaultApi.helloCancel();
  }, []);

  useEffect(() => setWait(st.wait), [st.wait]);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setInterval(() => {
      setWait((w) => {
        if (w <= 500) {
          void refresh();
          return 0;
        }
        return w - 500;
      });
    }, 500);
    return () => clearInterval(t);
  }, [wait > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const face = useCallback(async () => {
    if (working.current) return;
    working.current = true;
    facing.current = true;
    gate.holding.current = true;
    setMsg({ text: "Look at your camera, or use your Windows Hello" });
    setPhase("scan");
    try {
      const r = await vaultApi.unlockHello();
      facing.current = false;
      if (r.ok) {
        setMsg(null);
        setPhase("ok");
        return;
      }
      gate.holding.current = false;
      if (r.error === "cancelled") {
        setPhase("off");
        setMsg(null);
      } else {
        setPhase("fail");
        setMsg({ text: r.message, bad: true });
      }
      working.current = false;
    } catch {
      facing.current = false;
      gate.holding.current = false;
      working.current = false;
      setPhase("fail");
      setMsg({ text: "Face unlock didn't work. Use your PIN.", bad: true });
    }
  }, [gate]);

  // Like an iPhone: if face unlock is on, start scanning as soon as the vault is opened.
  useEffect(() => {
    if (faceOn && st.wait === 0) {
      const t = setTimeout(() => void face(), 450);
      return () => clearTimeout(t);
    }
  }, [faceOn]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = useCallback(
    async (p: string) => {
      if (working.current) return;
      working.current = true;
      gate.holding.current = true;
      setPhase("scan"); // the glyph draws while the PIN is checked (the check takes about a second)
      try {
        const r = await vaultApi.unlockPin(p);
        if (r.ok) {
          setMsg(null);
          setPhase("ok");
          return;
        }
        gate.holding.current = false;
        setShake((n) => n + 1);
        setPin("");
        setMsg({ text: r.error === "wait" ? "Too many wrong PINs." : r.message, bad: true });
        setPhase("fail");
        void refresh();
      } catch {
        gate.holding.current = false;
        setPin("");
        setMsg({ text: "Couldn't unlock. Try again.", bad: true });
        setPhase("fail");
      }
    },
    [gate, refresh],
  );

  const digit = (d: string) => {
    if (working.current && facing.current) {
      void vaultApi.helloCancel(); // typing a PIN instead of waiting for the face
      facing.current = false;
      working.current = false;
      gate.holding.current = false;
      setPhase("off");
    } else if (working.current) return;
    if (wait > 0) return;
    setMsg(null);
    setPin((p) => {
      if (p.length >= PIN_LENGTH) return p;
      const n = p + d;
      if (n.length === PIN_LENGTH) setTimeout(() => void submit(n), 120);
      return n;
    });
  };
  const back = () => !working.current && setPin((p) => p.slice(0, -1));
  useDigitKeys(true, digit, back);

  const onDone = (p: Phase) => {
    if (p === "ok") {
      gate.holding.current = false;
      working.current = false;
      setPhase("off");
      setTimeout(() => gate.reveal(), 160);
    } else {
      working.current = false;
      setPhase("off");
    }
  };

  const status = wait > 0 ? `Try again in ${mmss(wait)}` : msg?.text ?? (faceOn ? "Use your face or enter your PIN" : `Enter your ${PIN_LENGTH}-digit PIN`);
  const bad = wait > 0 || !!msg?.bad;
  return (
    <div className="vt-lock">
      <div className="vt-stage">
        <GlyphNotch phase={phase} onDone={onDone}>
          <Lock size={15} />
        </GlyphNotch>
        <div className="vt-time">{now.time}</div>
        <div className="vt-date">{now.date}</div>
        <div className={`vt-sline${bad ? " bad" : ""}`}>{status}</div>
        <button className="vt-link" onClick={onRecover}>
          Forgot PIN?
        </button>
      </div>
      <div className="vt-pad">
        <PinDots n={pin.length} shake={shake} tone={bad && !pin ? "bad" : undefined} />
        <Keypad disabled={wait > 0} onDigit={digit} onBack={back} onFace={faceOn ? () => void face() : undefined} />
      </div>
    </div>
  );
}

/* ================= can't reach the cloud ================= */

function Offline({ st, refresh }: { st: VaultStatus; refresh: () => Promise<VaultStatus | null> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="vt-center">
      <div className="vt-orb warn">
        <CloudOff size={28} />
      </div>
      <h3>{st.signIn ? "Sign in to open your vault" : "Can't reach your vault"}</h3>
      <p>{st.offline}</p>
      {!st.signIn && (
        <button
          className="btn primary vt-go"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await refresh();
            setBusy(false);
          }}
        >
          {busy ? "Trying…" : "Try again"}
        </button>
      )}
    </div>
  );
}

/* ================= first-time setup ================= */

function Setup({ st, refresh, gate }: { st: VaultStatus; refresh: () => Promise<VaultStatus | null>; gate: Gate }) {
  const { flash } = useNotch();
  const [step, setStep] = useState<"intro" | "pin" | "recovery" | "face">("intro");
  const [recovery, setRecovery] = useState("");
  const [saved, setSaved] = useState(false);
  const [faceBusy, setFaceBusy] = useState(false);

  useEffect(() => void focusWin(), []);

  const create = async (pins: string[]) => {
    const bad = validatePin(pins[0]);
    if (bad) return bad;
    if (pins[0] !== pins[1]) return "The two PINs didn't match. Start again.";
    gate.holding.current = true;
    const r = await vaultApi.setup(pins[0]);
    if (!r.ok) {
      gate.holding.current = false;
      return r.message;
    }
    setRecovery(r.recovery ?? "");
    setStep("recovery");
    return null;
  };
  const finish = async () => {
    gate.holding.current = false;
    await refresh();
    gate.reveal();
  };

  if (step === "intro")
    return (
      <div className="vt-center">
        <div className="vt-orb">
          <ShieldCheck size={30} />
        </div>
        <h3>Your private space</h3>
        <p>Keep photos, videos, documents, cards and passwords here. Everything is encrypted with AES-256 on this PC before it goes to your NotchAI cloud, so not even we can read it. It opens only with your own {PIN_LENGTH}-digit PIN{st.helloAvailable ? " or your face" : ""}.</p>
        <ul className="vt-points">
          <li>
            <Check size={13} /> The PIN is separate from everything else in NotchAI
          </li>
          <li>
            <Check size={13} /> Names, types and contents are all encrypted before they upload
          </li>
          <li>
            <Check size={13} /> Open it on any of your PCs. Locks itself when you leave, and is hidden from screen sharing
          </li>
        </ul>
        <button className="btn primary vt-go" onClick={() => setStep("pin")}>
          Create vault
        </button>
      </div>
    );

  if (step === "pin")
    return (
      <div className="vt-center">
        <PinSteps
          steps={[
            { title: "Create a vault PIN", hint: `${PIN_LENGTH} digits. There is no way to see it again.` },
            { title: "Confirm your PIN", hint: "Enter it once more" },
          ]}
          finish={create}
        >
          <button className="vt-link" onClick={() => setStep("intro")}>
            Back
          </button>
        </PinSteps>
      </div>
    );

  if (step === "recovery")
    return (
      <div className="vt-center">
        <div className="vt-orb warn">
          <KeyRound size={26} />
        </div>
        <h3>Save your recovery key</h3>
        <p>If you forget the PIN, this key is the only way back in. We don't keep a copy and can't reset it for you. Write it down or keep it in a safe place, not on this PC.</p>
        <div className="vt-rec" onClick={() => void window.notch.system.writeClipboard(recovery).then(() => flash("Recovery key copied", "ok", 1500))}>
          {recovery.split("-").map((g, i) => (
            <span key={i}>{g}</span>
          ))}
        </div>
        <label className="vt-check">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
          <span>I have saved my recovery key</span>
        </label>
        <button
          className="btn primary vt-go"
          disabled={!saved}
          onClick={() => {
            setRecovery("");
            if (st.helloAvailable) setStep("face");
            else void finish();
          }}
        >
          Continue
        </button>
      </div>
    );

  return (
    <div className="vt-center">
      <div className="vt-orb">
        <ScanFace size={30} />
      </div>
      <h3>Unlock with your face?</h3>
      <p>Use Windows Hello so you don't have to type the PIN each time. Windows checks your face; NotchAI never sees it. Your PIN still works as a backup.</p>
      <div className="vt-row">
        <button className="btn" onClick={() => void finish()}>
          Not now
        </button>
        <button
          className="btn primary vt-go"
          disabled={faceBusy}
          onClick={async () => {
            setFaceBusy(true);
            const r = await vaultApi.helloEnable().catch(() => null);
            setFaceBusy(false);
            if (r?.ok) flash("Face unlock is on", "ok", 1600);
            else if (r && r.error !== "cancelled") flash(r.message, "warn", 3600);
            else if (r) return;
            await finish();
          }}
        >
          {faceBusy ? "Waiting for Windows…" : "Turn on face unlock"}
        </button>
      </div>
    </div>
  );
}

/* ================= forgot PIN ================= */

function Recover({ gate, onBack, refresh }: { gate: Gate; onBack: () => void; refresh: () => Promise<VaultStatus | null> }) {
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"key" | "pin">("key");
  const [err, setErr] = useState<string | null>(null);
  const run = async (pins: string[]) => {
    const bad = validatePin(pins[0]);
    if (bad) return bad;
    if (pins[0] !== pins[1]) return "The two PINs didn't match. Start again.";
    gate.holding.current = true;
    const r = await vaultApi.recover(code, pins[0]);
    if (!r.ok) {
      gate.holding.current = false;
      setErr(r.message);
      setStep("key");
      return null;
    }
    await refresh();
    gate.holding.current = false;
    gate.reveal();
    return null;
  };
  if (step === "pin")
    return (
      <div className="vt-center">
        <PinSteps steps={[{ title: "Choose a new PIN", hint: `${PIN_LENGTH} digits` }, { title: "Confirm the new PIN" }]} finish={run} />
      </div>
    );
  return (
    <div className="vt-center">
      <div className="vt-orb warn">
        <KeyRound size={26} />
      </div>
      <h3>Use your recovery key</h3>
      <p>Enter the 32-character key you saved when you made the vault. Your items stay as they are; only the PIN changes.</p>
      <input className="input vt-recin" value={code} spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" onFocus={focusWin} onChange={(e) => setCode(e.target.value.toUpperCase())} onKeyDown={(e) => e.key === "Enter" && code.replace(/[^0-9A-Za-z]/g, "").length >= 32 && setStep("pin")} />
      {err && <div className="vt-phint bad">{err}</div>}
      <div className="vt-row">
        <button className="btn" onClick={onBack}>
          Back
        </button>
        <button className="btn primary" disabled={code.replace(/[^0-9A-Za-z]/g, "").length < 32} onClick={() => (setErr(null), setStep("pin"))}>
          Continue
        </button>
      </div>
    </div>
  );
}

/* ================= the library ================= */

type Filter = "all" | "media" | "docs" | "cards" | "logins" | "notes";
const FILTERS: { v: Filter; label: string }[] = [
  { v: "all", label: "All" },
  { v: "media", label: "Photos & videos" },
  { v: "docs", label: "Documents" },
  { v: "cards", label: "Cards" },
  { v: "logins", label: "Passwords" },
  { v: "notes", label: "Notes" },
];
const matches = (m: VaultItemMeta, f: Filter) => {
  if (f === "all") return true;
  if (f === "cards") return m.kind === "card";
  if (f === "logins") return m.kind === "login";
  if (f === "notes") return m.kind === "note";
  if (m.kind !== "file") return false;
  const g = groupOf(m.mime);
  return f === "media" ? g === "image" || g === "video" : g === "doc" || g === "audio";
};

function Sheet({ children, onClose, wide }: { children: ReactNode; onClose?: () => void; wide?: boolean }) {
  return (
    <div className="vt-ov" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`vt-sheet${wide ? " wide" : ""}`}>{children}</div>
    </div>
  );
}

function Tile({ m, token, onOpen }: { m: VaultItemMeta; token: string | null; onOpen: () => void }) {
  const g = m.kind === "file" ? groupOf(m.mime) : null;
  const inline = m.kind === "file" && !!m.mime && INLINE_MIME.test(m.mime);
  return (
    <button className={`vt-it k-${m.kind}`} onClick={onOpen} title={m.name}>
      <div className="vt-thumb">
        {g === "image" && inline ? <img src={vaultUrl(m.id, token)} alt="" loading="lazy" draggable={false} /> : null}
        {g === "video" && inline ? (
          <>
            <video src={`${vaultUrl(m.id, token)}#t=0.1`} preload="metadata" muted />
            <i className="vt-play">
              <Play size={14} fill="currentColor" />
            </i>
          </>
        ) : null}
        {(g === "doc" || g === "audio" || (g === "image" && !inline) || (g === "video" && !inline)) && (g === "audio" ? <Music size={26} /> : <FileText size={26} />)}
        {m.kind === "card" && (
          <div className="vt-mini">
            <CreditCard size={16} />
            <b>{m.sub ?? "Card"}</b>
          </div>
        )}
        {m.kind === "login" && <KeyRound size={26} />}
        {m.kind === "note" && <StickyNote size={26} />}
      </div>
      <div className="vt-cap">
        <b>{m.name}</b>
        <span>{m.kind === "file" ? fmtB(m.size) : m.sub ?? (m.kind === "note" ? "Note" : "")}</span>
      </div>
    </button>
  );
}

function Field({ label, value, secret, onCopy, mono }: { label: string; value: string; secret?: boolean; onCopy?: () => void; mono?: boolean }) {
  const [show, setShow] = useState(false);
  if (!value) return null;
  return (
    <div className="vt-field">
      <span>{label}</span>
      <div className={mono ? "mono" : ""}>{secret && !show ? "•".repeat(Math.min(value.length, 14)) : value}</div>
      {secret && (
        <button className="iconbtn" title={show ? "Hide" : "Show"} aria-label={show ? "Hide" : "Show"} onClick={() => setShow((s) => !s)}>
          {show ? <EyeOff size={13} /> : <Eye size={13} />}
        </button>
      )}
      {onCopy && (
        <button className="iconbtn" title="Copy" aria-label={`Copy ${label}`} onClick={onCopy}>
          <Copy size={13} />
        </button>
      )}
    </div>
  );
}

function Viewer({ m, token, onClose, onEdit, onChanged }: { m: VaultItemMeta; token: string | null; onClose: () => void; onEdit: () => void; onChanged: () => void }) {
  const { flash } = useNotch();
  const [data, setData] = useState<CardData | LoginData | NoteData | null>(null);
  const [sure, setSure] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const file = m.kind === "file";
  const inline = file && !!m.mime && INLINE_MIME.test(m.mime);
  const g = file ? groupOf(m.mime) : null;

  useEffect(() => {
    if (file) return;
    let live = true;
    void vaultApi.read(m.id).then((r) => live && setData(r?.data ?? null));
    return () => void (live = false);
  }, [m.id, file]);
  // Playing a video or reading a long note shouldn't trigger the auto-lock.
  useEffect(() => {
    const t = setInterval(() => void vaultApi.touch(), 10_000);
    return () => clearInterval(t);
  }, []);

  const copy = async (field: string) => {
    flash((await vaultApi.copy(m.id, field)) ? "Copied. The clipboard clears in 20 seconds." : "Couldn't copy that.", "ok", 1800);
  };
  const exportIt = async () => {
    try {
      const p = await vaultApi.exportFile(m.id);
      if (p) flash("Saved a decrypted copy. Delete it when you're done.", "ok", 2800);
    } catch {
      flash("Couldn't save that file.", "warn");
    }
  };
  const del = async () => {
    if (!sure) {
      setSure(true);
      setTimeout(() => setSure(false), 3000);
      return;
    }
    await vaultApi.remove(m.id);
    onChanged();
    onClose();
  };
  const rename = async () => {
    if (renaming?.trim()) {
      await vaultApi.rename(m.id, renaming.trim());
      onChanged();
    }
    setRenaming(null);
  };

  return (
    <Sheet onClose={onClose} wide>
      <div className="vt-vh">
        <button className="iconbtn" title="Back" aria-label="Back" onClick={onClose}>
          <ArrowLeft size={16} />
        </button>
        {renaming !== null ? (
          <input className="input vt-rename" autoFocus value={renaming} maxLength={200} onFocus={focusWin} onChange={(e) => setRenaming(e.target.value)} onBlur={rename} onKeyDown={(e) => e.key === "Enter" && void rename()} />
        ) : (
          <div className="vt-vname" title={m.name}>
            {m.name}
          </div>
        )}
        <div className="vt-vact">
          {file ? (
            <>
              <button className="iconbtn" title="Rename" aria-label="Rename" onClick={() => setRenaming(m.name)}>
                <Pencil size={14} />
              </button>
              <button className="iconbtn" title="Save a decrypted copy" aria-label="Export" onClick={() => void exportIt()}>
                <Download size={14} />
              </button>
            </>
          ) : (
            <button className="iconbtn" title="Edit" aria-label="Edit" onClick={onEdit}>
              <Pencil size={14} />
            </button>
          )}
          <button className={`iconbtn${sure ? " danger" : ""}`} title={sure ? "Click again to delete" : "Delete"} aria-label="Delete" onClick={() => void del()}>
            {sure ? <Check size={14} /> : <Trash2 size={14} />}
          </button>
        </div>
      </div>
      <div className="vt-vbody">
        {file && inline && g === "image" && <img className="vt-big" src={vaultUrl(m.id, token)} alt={m.name} draggable={false} />}
        {file && inline && g === "video" && <video className="vt-big" src={vaultUrl(m.id, token)} controls autoPlay />}
        {file && inline && g === "audio" && (
          <div className="vt-audio">
            <Music size={34} />
            <audio src={vaultUrl(m.id, token)} controls autoPlay />
          </div>
        )}
        {file && !inline && (
          <div className="vt-audio">
            <FileText size={40} />
            <b>{m.name}</b>
            <span>{fmtB(m.size)} · stays encrypted. Save a decrypted copy to open it.</span>
            <button className="btn primary" onClick={() => void exportIt()}>
              <Download size={14} /> Save a copy
            </button>
          </div>
        )}
        {m.kind === "login" && data && (
          <div className="vt-fields">
            <Field label="Website" value={(data as LoginData).site} />
            <Field label="Username" value={(data as LoginData).username} onCopy={() => void copy("username")} />
            <Field label="Password" value={(data as LoginData).password} secret mono onCopy={() => void copy("password")} />
            <Field label="Notes" value={(data as LoginData).notes} />
          </div>
        )}
        {m.kind === "card" && data && (
          <div className="vt-fields">
            <Field label="Name on card" value={(data as CardData).holder} />
            <Field label="Card number" value={(data as CardData).number} secret mono onCopy={() => void copy("number")} />
            <Field label="Expires" value={(data as CardData).expiry} />
            <Field label="CVV" value={(data as CardData).cvv} secret mono onCopy={() => void copy("cvv")} />
            <Field label="Card PIN" value={(data as CardData).pin} secret mono onCopy={() => void copy("pin")} />
            <Field label="Notes" value={(data as CardData).notes} />
          </div>
        )}
        {m.kind === "note" && data && <pre className="vt-note">{(data as NoteData).text}</pre>}
      </div>
    </Sheet>
  );
}

const EMPTY: Record<Exclude<VaultKind, "file">, Record<string, string>> = {
  login: { site: "", username: "", password: "", notes: "" },
  card: { holder: "", number: "", expiry: "", cvv: "", pin: "", notes: "" },
  note: { text: "" },
};
const LABELS: Record<string, string> = { site: "Website", username: "Username or email", password: "Password", notes: "Notes", holder: "Name on card", number: "Card number", expiry: "Expiry (MM/YY)", cvv: "CVV", pin: "Card PIN", text: "Write anything private" };

function Editor({ kind, existing, onClose, onSaved }: { kind: Exclude<VaultKind, "file">; existing: VaultItemMeta | null; onClose: () => void; onSaved: () => void }) {
  const { flash } = useNotch();
  const [name, setName] = useState(existing?.name ?? "");
  const [f, setF] = useState<Record<string, string>>(EMPTY[kind]);
  const [loaded, setLoaded] = useState(!existing);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!existing) return;
    let live = true;
    void vaultApi.read(existing.id).then((r) => {
      if (live && r) setF({ ...EMPTY[kind], ...(r.data as unknown as Record<string, string>) });
      if (live) setLoaded(true);
    });
    return () => void (live = false);
  }, [existing, kind]);

  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const save = async () => {
    setBusy(true);
    try {
      await vaultApi.save({ id: existing?.id, kind, name: name.trim(), data: f });
      onSaved();
      onClose();
    } catch {
      flash("Couldn't save. Is the vault still unlocked?", "warn");
      setBusy(false);
    }
  };
  const secret = new Set(["password", "cvv", "pin"]);
  const fields = Object.keys(EMPTY[kind]);
  const title = { login: "Password", card: "Card", note: "Note" }[kind];
  const ready = loaded && (kind === "note" ? !!f.text.trim() || !!name.trim() : !!(f.password || f.number || f.username || f.site || f.holder || name.trim()));

  return (
    <Sheet onClose={onClose} wide>
      <div className="vt-vh">
        <button className="iconbtn" title="Cancel" aria-label="Cancel" onClick={onClose}>
          <X size={16} />
        </button>
        <div className="vt-vname">{existing ? `Edit ${title.toLowerCase()}` : `New ${title.toLowerCase()}`}</div>
        <div className="vt-vact">
          {kind !== "note" && (
            <button className="iconbtn" title={show ? "Hide secrets" : "Show secrets"} aria-label="Toggle secrets" onClick={() => setShow((s) => !s)}>
              {show ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          )}
          <button className="btn primary" disabled={!ready || busy} onClick={() => void save()}>
            {busy ? "Encrypting…" : "Save"}
          </button>
        </div>
      </div>
      <div className="vt-vbody form">
        <input className="input" value={name} maxLength={120} placeholder={kind === "card" ? "Card name (e.g. Visa · Personal)" : kind === "login" ? "Name (e.g. Bank, Wi-Fi)" : "Title"} onFocus={focusWin} onChange={(e) => setName(e.target.value)} />
        {fields.map((k) =>
          k === "text" || k === "notes" ? (
            <textarea key={k} className="input" rows={k === "text" ? 9 : 2} value={f[k]} placeholder={LABELS[k]} onFocus={focusWin} onChange={(e) => set(k, e.target.value)} />
          ) : (
            <input key={k} className="input" type={secret.has(k) && !show ? "password" : "text"} autoComplete="off" spellCheck={false} value={f[k]} placeholder={LABELS[k]} maxLength={k === "number" ? 40 : 300} onFocus={focusWin} onChange={(e) => set(k, e.target.value)} />
          ),
        )}
      </div>
    </Sheet>
  );
}

function PinSheet({ steps, finish, onClose, children }: { steps: { title: string; hint?: string }[]; finish: (pins: string[]) => Promise<string | null>; onClose: () => void; children?: ReactNode }) {
  return (
    <Sheet onClose={onClose}>
      <PinSteps small steps={steps} finish={async (p) => (await finish(p)) ?? (onClose(), null)}>
        {children}
        <button className="vt-link" onClick={onClose}>
          Cancel
        </button>
      </PinSteps>
    </Sheet>
  );
}

function SettingsSheet({ st, refresh, onClose }: { st: VaultStatus; refresh: () => Promise<VaultStatus | null>; onClose: () => void }) {
  const { flash } = useNotch();
  const [auto, setAuto] = useLocal("vault.auto", 60);
  const [lockClose, setLockClose] = useLocal("vault.lockClose", true);
  const [mode, setMode] = useState<"main" | "pin" | "rec" | "recshow" | "destroy">("main");
  const [rec, setRec] = useState("");
  const [busy, setBusy] = useState(false);

  const face = async (on: boolean) => {
    setBusy(true);
    try {
      if (on) {
        const r = await vaultApi.helloEnable();
        if (r.ok) flash("Face unlock is on", "ok", 1600);
        else if (r.error !== "cancelled") flash(r.message, "warn", 3600);
      } else {
        await vaultApi.helloDisable();
        flash("Face unlock is off", "ok", 1400);
      }
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  if (mode === "pin")
    return (
      <PinSheet
        onClose={() => setMode("main")}
        steps={[{ title: "Current PIN" }, { title: "New PIN", hint: `${PIN_LENGTH} digits` }, { title: "Confirm new PIN" }]}
        finish={async (p) => {
          const bad = validatePin(p[1]);
          if (bad) return bad;
          if (p[1] !== p[2]) return "The new PINs didn't match.";
          const r = await vaultApi.changePin(p[0], p[1]);
          if (!r.ok) return r.message;
          flash("PIN changed", "ok", 1600);
          return null;
        }}
      />
    );
  if (mode === "rec")
    return (
      <PinSheet
        onClose={() => setMode("main")}
        steps={[{ title: "Enter your PIN", hint: "A new recovery key replaces the old one" }]}
        finish={async ([p]) => {
          const k = await vaultApi.newRecovery(p);
          if (!k) return "Wrong PIN.";
          setRec(k);
          setMode("recshow");
          return null;
        }}
      />
    );
  if (mode === "destroy")
    return (
      <PinSheet
        onClose={() => setMode("main")}
        steps={[{ title: "Delete the vault?", hint: "Enter your PIN. Everything inside is erased for good." }]}
        finish={async ([p]) => ((await vaultApi.destroy(p)) ? null : "Wrong PIN.")}
      />
    );
  if (mode === "recshow")
    return (
      <Sheet onClose={() => setMode("main")}>
        <div className="vt-center tight">
          <h3>New recovery key</h3>
          <p>The old key no longer works. Keep this one safe, away from this PC.</p>
          <div className="vt-rec" onClick={() => void window.notch.system.writeClipboard(rec).then(() => flash("Recovery key copied", "ok", 1500))}>
            {rec.split("-").map((g, i) => (
              <span key={i}>{g}</span>
            ))}
          </div>
          <button
            className="btn primary"
            onClick={() => {
              setRec("");
              setMode("main");
            }}
          >
            I've saved it
          </button>
        </div>
      </Sheet>
    );

  return (
    <Sheet onClose={onClose}>
      <div className="vt-set">
        <div className="vt-sethead">
          <b>Vault settings</b>
          <button className="iconbtn" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <label className="vt-srow">
          <span>
            Face unlock
            <em>{st.helloAvailable ? "For this PC. Uses Windows Hello; NotchAI never sees your face." : "Set up Windows Hello in Windows Settings to use this."}</em>
          </span>
          <Toggle on={st.helloEnrolled} onClick={() => !busy && st.helloAvailable && void face(!st.helloEnrolled)} />
        </label>
        <label className="vt-srow">
          <span>
            Lock when the notch closes<em>Recommended</em>
          </span>
          <Toggle on={lockClose} onClick={() => setLockClose(!lockClose)} />
        </label>
        <label className="vt-srow">
          <span>
            Lock after inactivity<em>Also locks when Windows locks or sleeps</em>
          </span>
          <select
            className="input vt-sel"
            value={auto}
            onChange={(e) => {
              const v = Number(e.target.value);
              setAuto(v);
              void vaultApi.setAuto(v);
            }}
          >
            {[30, 60, 120, 300, 900].map((s) => (
              <option key={s} value={s}>
                {s < 60 ? `${s} seconds` : `${s / 60} min`}
              </option>
            ))}
          </select>
        </label>
        <div className="vt-sbtns">
          <button className="btn" onClick={() => setMode("pin")}>
            Change PIN
          </button>
          <button className="btn" onClick={() => setMode("rec")}>
            New recovery key
          </button>
          <button className="btn stop" onClick={() => setMode("destroy")}>
            Delete vault
          </button>
        </div>
      </div>
    </Sheet>
  );
}

function Library({ st, refresh }: { st: VaultStatus; refresh: () => Promise<VaultStatus | null> }) {
  const { flash } = useNotch();
  const [items, setItems] = useState<VaultItemMeta[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ kind: Exclude<VaultKind, "file">; item: VaultItemMeta | null } | null>(null);
  const [menu, setMenu] = useState(false);
  const [setts, setSetts] = useState(false);
  const [busy, setBusy] = useState(false);
  const [auto] = useLocal("vault.auto", 60);

  const load = useCallback(async () => {
    const l = await vaultApi.list().catch(() => null);
    if (l) setItems(l);
    void refresh(); // storage used
  }, []);
  useEffect(() => void load(), [load, st.count]);
  useEffect(() => void vaultApi.setAuto(auto), [auto]);

  // Any activity here keeps the vault open; stopping lets the auto-lock run.
  const lastTouch = useRef(0);
  const touch = () => {
    const n = Date.now();
    if (n - lastTouch.current > 4000) {
      lastTouch.current = n;
      void vaultApi.touch();
    }
  };

  const add = async () => {
    setMenu(false);
    setBusy(true);
    try {
      const r = await vaultApi.addFiles();
      if (r.added) flash(`${r.added} ${r.added === 1 ? "item" : "items"} encrypted and uploaded`, "ok", 1800);
      if (r.failed.length) flash(r.failed[0], "warn", 3600);
      await load();
    } catch {
      flash("Couldn't add those files.", "warn");
    } finally {
      setBusy(false);
    }
  };

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return items.filter((m) => matches(m, filter) && (!s || m.name.toLowerCase().includes(s) || (m.sub ?? "").toLowerCase().includes(s)));
  }, [items, filter, q]);
  const cur = items.find((m) => m.id === open) ?? null;

  return (
    <div className="vt-lib" onPointerMove={touch} onKeyDown={touch} onClick={touch}>
      <ToolActions>
        {st.quotaBytes > 0 && (
          <span className={`vt-usage${st.usedBytes > st.quotaBytes * 0.9 ? " full" : ""}`} title={`${st.plan === "free" ? "Free" : "Pro"} plan storage`}>
            <i style={{ width: `${Math.min(100, (st.usedBytes / st.quotaBytes) * 100)}%` }} />
            <em>
              {fmtB(st.usedBytes)} of {fmtB(st.quotaBytes)}
            </em>
          </span>
        )}
        <div className="vt-addwrap">
          <button className="btn primary" disabled={busy} onClick={() => setMenu((m) => !m)}>
            <Plus size={13} /> {busy ? "Uploading…" : "Add"}
          </button>
          {menu && (
            <div className="vt-menu" onMouseLeave={() => setMenu(false)}>
              <button onClick={() => void add()}>
                <ImageIcon size={14} /> Photos, videos, files
              </button>
              <button onClick={() => (setMenu(false), setEdit({ kind: "login", item: null }))}>
                <KeyRound size={14} /> Password
              </button>
              <button onClick={() => (setMenu(false), setEdit({ kind: "card", item: null }))}>
                <CreditCard size={14} /> Card
              </button>
              <button onClick={() => (setMenu(false), setEdit({ kind: "note", item: null }))}>
                <StickyNote size={14} /> Secure note
              </button>
            </div>
          )}
        </div>
        <button className="iconbtn" title="Settings" aria-label="Vault settings" onClick={() => setSetts(true)}>
          <Settings size={14} />
        </button>
        <button className="iconbtn" title="Lock now" aria-label="Lock now" onClick={() => void vaultApi.lock().then(refresh)}>
          <LockKeyhole size={14} />
        </button>
      </ToolActions>

      {items.length === 0 ? (
        <div className="vt-center">
          <div className="vt-orb">
            <ShieldCheck size={30} />
          </div>
          <h3>Your vault is empty</h3>
          <p>Add anything private. It's encrypted on this PC before it uploads to your cloud.</p>
          <div className="vt-row wrap">
            <button className="btn primary" onClick={() => void add()}>
              <ImageIcon size={14} /> Photos & files
            </button>
            <button className="btn" onClick={() => setEdit({ kind: "login", item: null })}>
              <KeyRound size={14} /> Password
            </button>
            <button className="btn" onClick={() => setEdit({ kind: "card", item: null })}>
              <CreditCard size={14} /> Card
            </button>
            <button className="btn" onClick={() => setEdit({ kind: "note", item: null })}>
              <StickyNote size={14} /> Note
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="vt-bar">
            <div className="vt-search">
              <Search size={13} />
              <input className="input" value={q} placeholder="Search your vault" onFocus={focusWin} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="vt-chips">
              {FILTERS.map((c) => (
                <button key={c.v} className={filter === c.v ? "on" : ""} onClick={() => setFilter(c.v)}>
                  {c.label}
                </button>
              ))}
            </div>
          </div>
          <div className="vt-grid">
            {shown.length === 0 ? <EmptyState icon={<FileIcon size={22} />}>Nothing matches.</EmptyState> : shown.map((m) => <Tile key={m.id} m={m} token={st.token} onOpen={() => setOpen(m.id)} />)}
          </div>
        </>
      )}

      {cur && !edit && <Viewer m={cur} token={st.token} onClose={() => setOpen(null)} onEdit={() => cur.kind !== "file" && setEdit({ kind: cur.kind, item: cur })} onChanged={() => void load()} />}
      {edit && <Editor kind={edit.kind} existing={edit.item} onClose={() => setEdit(null)} onSaved={() => void load()} />}
      {setts && <SettingsSheet st={st} refresh={refresh} onClose={() => setSetts(false)} />}
    </div>
  );
}

/* ================= the tile ================= */

function View() {
  const [st, refresh] = useVaultStatus();
  const [shown, setShown] = useState(false);
  const [recover, setRecover] = useState(false);
  // Once first-time setup has started it stays on screen until its last step, even though the vault already exists by then.
  const [inSetup, setInSetup] = useState(false);
  const holding = useRef(false);
  const gate: Gate = useMemo(
    () => ({
      holding,
      reveal: () => {
        setInSetup(false);
        setRecover(false);
        setShown(true);
      },
    }),
    [],
  );

  // Show the library only once the unlock animation has played; lock again the moment the main process locks.
  useEffect(() => {
    if (!st) return;
    if (!st.exists) setInSetup(true);
    if (!st.unlocked) setShown(false);
    else if (!holding.current && !inSetup) setShown(true);
  }, [st]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving the tile (notch closed or another tile opened) locks the vault.
  useEffect(
    () => () => {
      if (readLocal("vault.lockClose", true)) void vaultApi.lock();
    },
    [],
  );

  if (!st) return <div className="vt" />;
  const open = st.unlocked && shown;
  return (
    <div className={`vt${open ? " open" : ""}`}>
      {open ? (
        <Library st={st} refresh={refresh} />
      ) : st.offline && !st.unlocked ? (
        <Offline st={st} refresh={refresh} />
      ) : !st.exists || inSetup ? (
        <Setup st={st} refresh={refresh} gate={gate} />
      ) : recover ? (
        <Recover gate={gate} refresh={refresh} onBack={() => setRecover(false)} />
      ) : (
        <LockScreen st={st} refresh={refresh} gate={gate} onRecover={() => setRecover(true)} />
      )}
    </div>
  );
}

function Face() {
  const [st] = useVaultStatus();
  return (
    <>
      <div className="fh">
        <LockKeyhole size={13} />
        <span>Vault</span>
        <span className="fh-r">{st?.unlocked ? "Open" : ""}</span>
      </div>
      <div className="f-bot">
        <span className="clamp">{!st ? "Private space" : !st.exists ? "Create your private space" : st.unlocked ? `${st.count} ${st.count === 1 ? "item" : "items"}` : "Locked"}</span>
      </div>
    </>
  );
}

export const tool: ToolDef = { key: "vault", name: "Vault", icon: LockKeyhole, Face, View, size: [660, 440], keywords: "vault secret private safe locked passwords photos documents cards encrypted face id pin hidden" };
