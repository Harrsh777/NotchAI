import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, CircleAlert, Clock, Copy, Download, ExternalLink, Eye, FileArchive, FileAudio, FileImage, FileQuestion, FileText, FileVideo, KeyRound, Link2, Loader2, RefreshCw, RotateCw, ShieldOff, Trash2, X } from "lucide-react";
import { EXPIRY_CHOICES, formatSize, type Expiry, type ShareItem, type SharePreview, type ShareStatus } from "../../../shared/share";
import { expiryLabel } from "../notch/shareHooks";
import { PageHead, Tile, toast } from "./ui";

/** Shared links: everything the user has turned into a link, with the controls to change or end each one. */

const DATE = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });

const STATUS: Record<ShareStatus, { label: string; tone: "ok" | "warn" | "bad" | "mute" }> = {
  active: { label: "Active", tone: "ok" },
  pending: { label: "Uploading", tone: "mute" },
  expired: { label: "Expired", tone: "warn" },
  limit: { label: "Limit reached", tone: "warn" },
  revoked: { label: "Revoked", tone: "bad" },
  deleted: { label: "File removed", tone: "mute" },
  held: { label: "Switched off (reported)", tone: "bad" },
};

function KindIcon({ s }: { s: ShareItem }) {
  const p = 18;
  if (s.kind === "text") return <FileText size={p} />;
  if (s.preview === "image") return <FileImage size={p} />;
  if (s.preview === "audio") return <FileAudio size={p} />;
  if (s.preview === "video") return <FileVideo size={p} />;
  if (/\.(zip|7z|rar|tar|gz)$/i.test(s.name)) return <FileArchive size={p} />;
  if (s.preview === "pdf" || /\.(docx?|xlsx?|pptx?|txt|rtf)$/i.test(s.name)) return <FileText size={p} />;
  return <FileQuestion size={p} />;
}

export function SharePage() {
  const [shares, setShares] = useState<ShareItem[] | null>(null);
  const [error, setError] = useState<{ text: string; signIn: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<"all" | "active" | "ended">("all");
  const [wipe, setWipe] = useState<"idle" | "confirm" | "busy">("idle");
  const wipeAll = async () => {
    if (wipe === "idle") {
      setWipe("confirm");
      window.setTimeout(() => setWipe((w) => (w === "confirm" ? "idle" : w)), 5000);
      return;
    }
    setWipe("busy");
    const r = await window.notch.share.removeAll();
    setWipe("idle");
    if (r.ok) setShares([]);
    else setError({ text: r.error, signIn: false });
  };

  const load = useCallback(async () => {
    setLoading(true);
    const r = await window.notch.share.list();
    setLoading(false);
    if (r.ok) {
      setShares(r.shares);
      setError(null);
    } else setError({ text: r.error, signIn: r.signIn });
  }, []);
  useEffect(() => void load(), [load]);
  // Counts change while the page is open (people viewing and downloading).
  useEffect(() => {
    const t = window.setInterval(() => void load(), 30_000);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  const replace = (s: ShareItem) => setShares((all) => all?.map((x) => (x.id === s.id ? s : x)) ?? all);
  const shown = useMemo(() => (shares ?? []).filter((s) => (filter === "all" ? true : filter === "active" ? s.status === "active" : s.status !== "active")), [shares, filter]);
  const activeCount = (shares ?? []).filter((s) => s.status === "active").length;

  return (
    <div className="page wide">
      <PageHead title="Shared links" sub="Everything you've turned into a link. Revoke a link and it stops working straight away.">
        <div className="segmented" role="tablist" aria-label="Filter">
          {(["all", "active", "ended"] as const).map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>
              {f === "all" ? "All" : f === "active" ? `Active${activeCount ? ` (${activeCount})` : ""}` : "Ended"}
            </button>
          ))}
        </div>
        {shares && shares.length > 0 && (
          <button className={`btn sm ${wipe === "confirm" ? "danger" : "ghost"}`} onClick={() => void wipeAll()} disabled={wipe === "busy"}>
            <Trash2 size={13} /> {wipe === "confirm" ? "Click again to delete everything" : wipe === "busy" ? "Deleting…" : "Delete everything"}
          </button>
        )}
        <button className="btn sm" onClick={() => void load()} disabled={loading} aria-label="Refresh">
          <RefreshCw size={13} className={loading ? "spin" : ""} /> Refresh
        </button>
      </PageHead>

      {error && (
        <div className="notice bad" role="alert">
          <CircleAlert size={16} />
          <div>{error.signIn ? "Sign in to NotchAI to see your shared links." : error.text}</div>
        </div>
      )}

      {!error && shares === null && (
        <div className="sl-empty">
          <Loader2 size={20} className="spin" />
          <span>Loading your links…</span>
        </div>
      )}

      {shares && shares.length === 0 && (
        <div className="sl-empty">
          <Tile tone="blue" size={44}>
            <Link2 size={22} />
          </Tile>
          <b>No shared links yet</b>
          <span>Drag a file, a few files or some selected text onto your notch and choose <b>Create shareable link</b>. It takes a few seconds.</span>
        </div>
      )}
      {shares && shares.length > 0 && shown.length === 0 && <div className="sl-empty"><span>Nothing here.</span></div>}

      <div className="sl-list">
        {shown.map((s) => (
          <ShareRow key={s.id} s={s} onChange={replace} onRemoved={(id) => setShares((all) => all?.filter((x) => x.id !== id) ?? all)} />
        ))}
      </div>
      {shares && shares.length > 0 && (
        <p className="bill-note">Files are stored encrypted in NotchAI's private cloud storage. Expired links keep their file for a day in case you extend them, then it is deleted. Links this PC doesn't have can be re-issued with “Get new link”.</p>
      )}
    </div>
  );
}

function ShareRow({ s, onChange, onRemoved }: { s: ShareItem; onChange(s: ShareItem): void; onRemoved(id: string): void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"delete" | "revoke" | "newlink" | null>(null);
  const [view, setView] = useState<SharePreview | null>(null);
  const st = STATUS[s.status];
  const live = s.status === "active";
  const canChange = s.status !== "deleted" && s.status !== "revoked" && s.status !== "pending";

  const run = async <T,>(label: string, fn: () => Promise<{ ok: true; value: T } | { ok: false; error: string }>, done?: (v: T) => void) => {
    setBusy(label);
    const r = await fn();
    setBusy(null);
    if (!r.ok) return void toast(r.error, true);
    done?.(r.value);
  };

  const copy = async () => {
    if (!s.url) return;
    await window.notch.share.copy(s.url);
    toast("Link copied");
  };

  return (
    <article className={`sl-row ${live ? "" : "ended"}`} aria-label={s.title || s.name}>
      <div className="sl-main">
        <Tile tone={live ? "blue" : "gray"} size={36}>
          <KindIcon s={s} />
        </Tile>
        <div className="sl-info">
          <div className="sl-name">
            <span title={s.name}>{s.title || s.name}</span>
            <span className={`sl-badge ${st.tone}`}>{st.label}</span>
          </div>
          <div className="sl-meta">
            {s.title && <span title={s.name}>{s.name} ·</span>} {formatSize(s.size)} · Shared {DATE.format(s.createdAt)}
            {s.kind === "file" || s.kind === "text" ? "" : ""}
          </div>
          <div className="sl-stats">
            <span title="Who can do what">{s.allowDownload ? <Download size={11} /> : <Eye size={11} />} {s.allowDownload ? "View & download" : "View only"}</span>
            <span>
              <Clock size={11} /> {live || s.status === "limit" ? expiryLabel(s.expiresAt) : s.status === "expired" && s.expiresAt ? `Expired ${DATE.format(s.expiresAt)}` : s.status === "revoked" ? "Link turned off" : st.label}
            </span>
            {s.hasPassword && (
              <span>
                <KeyRound size={11} /> Password
              </span>
            )}
            <span>
              <Download size={11} /> {s.downloadCount}
              {s.maxDownloads ? ` of ${s.maxDownloads}` : ""} download{s.downloadCount === 1 ? "" : "s"}
            </span>
            <span>
              <Eye size={11} /> {s.viewCount} view{s.viewCount === 1 ? "" : "s"}
            </span>
          </div>
        </div>
        <div className="sl-actions">
          {live && s.url && (
            <button className="btn sm primary" onClick={copy}>
              <Copy size={12} /> Copy link
            </button>
          )}
          {live && !s.url && (
            <button className="btn sm" onClick={() => setConfirm("newlink")} disabled={!!busy}>
              <RotateCw size={12} /> Get new link
            </button>
          )}
          {live && s.url && (
            <button className="btn sm" onClick={() => void window.notch.share.open(s.url!)} aria-label="Open link">
              <ExternalLink size={12} />
            </button>
          )}
          {s.status !== "deleted" && s.status !== "pending" && (
            <button className="btn sm" onClick={() => run("preview", () => window.notch.share.preview(s.id), setView)} disabled={busy === "preview"}>
              {busy === "preview" ? <Loader2 size={12} className="spin" /> : <Eye size={12} />} Preview
            </button>
          )}
          {canChange && (
            <button className="btn sm ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
              Settings <ChevronDown size={12} style={{ transform: open ? "rotate(180deg)" : undefined, transition: "transform .18s" }} />
            </button>
          )}
        </div>
      </div>

      {confirm && (
        <div className="sl-confirm" role="alertdialog">
          <CircleAlert size={15} />
          <span>
            {confirm === "delete" && "Delete this file and its link? The file is removed from storage and can't be recovered."}
            {confirm === "revoke" && "Revoke this link? Anyone using it will see that it was turned off, immediately."}
            {confirm === "newlink" && "Get a new link? The old link stops working and anyone who has it will need the new one."}
          </span>
          <button className="btn sm" onClick={() => setConfirm(null)}>
            Cancel
          </button>
          <button
            className="btn sm danger"
            disabled={!!busy}
            onClick={() => {
              const kind = confirm;
              setConfirm(null);
              if (kind === "delete") void run("delete", () => window.notch.share.remove(s.id), () => (onRemoved(s.id), toast("Deleted")));
              if (kind === "revoke") void run("revoke", () => window.notch.share.revoke(s.id), (v) => (onChange(v), toast("Link revoked")));
              if (kind === "newlink") void run("newlink", () => window.notch.share.newLink(s.id), async (v) => (onChange(v), v.url && (await window.notch.share.copy(v.url)), toast("New link copied")));
            }}
          >
            {confirm === "delete" ? "Delete" : confirm === "revoke" ? "Revoke" : "Get new link"}
          </button>
        </div>
      )}

      {open && canChange && <Settings s={s} onChange={onChange} />}

      {(s.status === "active" || s.status === "limit" || s.status === "expired" || s.status === "revoked") && !confirm && (
        <div className="sl-foot">
          {s.status === "expired" && (
            <button className="btn sm" onClick={() => run("extend", () => window.notch.share.update(s.id, { extendBy: "7d" }), (v) => (onChange(v), toast("Extended by 7 days")))} disabled={!!busy}>
              <Clock size={12} /> Extend 7 days
            </button>
          )}
          {live && (
            <button className="btn sm ghost" onClick={() => setConfirm("revoke")} disabled={!!busy}>
              <ShieldOff size={12} /> Revoke
            </button>
          )}
          <button className="btn sm ghost danger-text" onClick={() => setConfirm("delete")} disabled={!!busy}>
            <Trash2 size={12} /> Delete
          </button>
        </div>
      )}
      {(s.status === "deleted" || s.status === "pending") && !confirm && (
        <div className="sl-foot">
          <button className="btn sm ghost danger-text" onClick={() => setConfirm("delete")} disabled={!!busy}>
            <Trash2 size={12} /> Remove from list
          </button>
        </div>
      )}

      {view && <PreviewModal view={view} title={s.title || s.name} onClose={() => setView(null)} />}
    </article>
  );
}

function Settings({ s, onChange }: { s: ShareItem; onChange(s: ShareItem): void }) {
  const [allowDownload, setAllow] = useState(s.allowDownload);
  const [title, setTitle] = useState(s.title ?? "");
  const [limit, setLimit] = useState(s.maxDownloads ? String(s.maxDownloads) : "");
  const [pw, setPw] = useState("");
  const [clearPw, setClearPw] = useState(false);
  const [expiry, setExpiry] = useState<"keep" | Expiry>("keep");
  const [extend, setExtend] = useState<"none" | "1h" | "24h" | "7d" | "30d">("none");
  const [saving, setSaving] = useState(false);
  const limitN = limit.trim() === "" ? null : Math.floor(Number(limit));
  const limitBad = limitN !== null && !(limitN >= 1 && limitN <= 100000);
  const pwBad = pw !== "" && pw.length < 4;
  const dirty = allowDownload !== s.allowDownload || title.trim() !== (s.title ?? "") || limitN !== s.maxDownloads || pw !== "" || clearPw || expiry !== "keep" || extend !== "none";

  const save = async () => {
    setSaving(true);
    const patch: Parameters<typeof window.notch.share.update>[1] = {};
    if (allowDownload !== s.allowDownload) patch.allowDownload = allowDownload;
    if (title.trim() !== (s.title ?? "")) patch.title = title.trim();
    if (limitN !== s.maxDownloads) patch.maxDownloads = limitN;
    if (clearPw) patch.password = null;
    else if (pw) patch.password = pw;
    if (expiry !== "keep") patch.expires = expiry;
    else if (extend !== "none") patch.extendBy = extend;
    const r = await window.notch.share.update(s.id, patch);
    setSaving(false);
    if (!r.ok) return void toast(r.error, true);
    onChange(r.value);
    setPw("");
    setClearPw(false);
    setExpiry("keep");
    setExtend("none");
    toast("Link updated");
  };

  return (
    <div className="sl-settings">
      <div className="sl-field">
        <span>Anyone with the link can</span>
        <div className="segmented">
          <button className={!allowDownload ? "on" : ""} onClick={() => setAllow(false)}>
            View only
          </button>
          <button className={allowDownload ? "on" : ""} onClick={() => setAllow(true)}>
            View &amp; download
          </button>
        </div>
      </div>
      <div className="sl-field">
        <span>Expiry</span>
        <div className="row">
          <select className="text" value={extend} onChange={(e) => (setExtend(e.target.value as typeof extend), setExpiry("keep"))} aria-label="Extend expiry">
            <option value="none">Keep ({expiryLabel(s.expiresAt).toLowerCase()})</option>
            <option value="1h">Extend by 1 hour</option>
            <option value="24h">Extend by 24 hours</option>
            <option value="7d">Extend by 7 days</option>
            <option value="30d">Extend by 30 days</option>
          </select>
          <select className="text" value={expiry} onChange={(e) => (setExpiry(e.target.value as typeof expiry), setExtend("none"))} aria-label="Set expiry">
            <option value="keep">…or set to</option>
            {EXPIRY_CHOICES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.value === "never" ? "Never expires" : `${c.label} from now`}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="sl-field">
        <span>Password</span>
        <div className="row">
          <input className="text" type="password" value={pw} onChange={(e) => (setPw(e.target.value), setClearPw(false))} placeholder={s.hasPassword ? "Enter a new password to change it" : "No password"} autoComplete="new-password" maxLength={128} />
          {s.hasPassword && (
            <label className="sl-check">
              <input type="checkbox" checked={clearPw} onChange={(e) => (setClearPw(e.target.checked), setPw(""))} /> Remove
            </label>
          )}
        </div>
        {pwBad && <em>At least 4 characters</em>}
      </div>
      <div className="sl-field">
        <span>Download limit</span>
        <input className="text" type="number" min={1} max={100000} value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="Unlimited" />
        {limitBad && <em>1 to 100000</em>}
      </div>
      <div className="sl-field">
        <span>Link name</span>
        <input className="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={s.name} maxLength={80} />
      </div>
      <div className="sl-save">
        <button className="btn primary sm" onClick={() => void save()} disabled={!dirty || saving || limitBad || pwBad}>
          {saving ? <Loader2 size={12} className="spin" /> : <Check size={12} />} Save changes
        </button>
      </div>
    </div>
  );
}

function PreviewModal({ view, title, onClose }: { view: SharePreview; title: string; onClose(): void }) {
  useEffect(() => {
    if (view.kind === "opened") onClose();
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [view, onClose]);
  if (view.kind === "opened") return null;
  return (
    <div className="sl-modal" role="dialog" aria-modal="true" aria-label={`Preview of ${title}`} onClick={onClose}>
      <div className="sl-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="sl-modal-head">
          <b>{title}</b>
          <button className="btn sm ghost" onClick={onClose} aria-label="Close preview">
            <X size={13} />
          </button>
        </div>
        {view.kind === "image" && <img src={view.dataUrl} alt={title} />}
        {view.kind === "text" && <pre>{view.text}</pre>}
        {view.kind === "none" && <div className="sl-empty">{view.reason}</div>}
      </div>
    </div>
  );
}
