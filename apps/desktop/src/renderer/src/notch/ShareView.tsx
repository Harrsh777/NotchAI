import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, CircleAlert, Cloud, Copy, Download, Eye, ExternalLink, Globe2, History, KeyRound, Link2, Loader2, Mail, QrCode, ShieldCheck, Square, Timer } from "lucide-react";
import type { DropFile } from "../../../shared/drop";
import { EXPIRY_CHOICES, formatSize, type Expiry, type ShareItem, type ShareOptions } from "../../../shared/share";
import { FileChip } from "./Drop";
import { expiryLabel, permissionSummary, useShareJob } from "./shareHooks";
import { useNotch } from "./context";
import { makeQR } from "./tools/qrsvg";

/**
 * NotchShare: turn the dropped file(s) or text into a link. Pick who can do what, press the button, get a link.
 * The upload goes straight to private cloud storage; the page says so before anything leaves the PC.
 */

const focusNotch = () => void window.notch.notch.focus();

export function ShareView({ files, text, phone, onEmail, onDone }: { files: DropFile[]; text: string | null; phone?: boolean; onEmail(link: { url: string; name: string }): void; onDone(): void }) {
  const { flash } = useNotch();
  const { job, start, cancel, reset } = useShareJob();
  const isText = text !== null;
  const [body, setBody] = useState(text ?? "");
  const [opts, setOpts] = useState<ShareOptions>({ allowDownload: true, expires: "7d" });
  const [more, setMore] = useState(false);
  const [pw, setPw] = useState("");
  const [limit, setLimit] = useState("");
  const [title, setTitle] = useState("");

  const usable = files.filter((f) => !f.issue);
  const total = usable.reduce((n, f) => n + f.size, 0);
  const limitN = limit.trim() ? Math.floor(Number(limit)) : undefined;
  const limitBad = limit.trim() !== "" && !(limitN! >= 1 && limitN! <= 100000);
  const pwBad = pw !== "" && pw.length < 4;
  const empty = isText ? !body.trim() : usable.length === 0;
  const canGo = !empty && !limitBad && !pwBad;

  const final = useMemo<ShareOptions>(() => ({ ...opts, password: pw || undefined, maxDownloads: limitN, title: title.trim() || undefined }), [opts, pw, limitN, title]);
  // "Send to phone": one click, sensible defaults (a day, a handful of downloads), then the QR code. Nothing to configure.
  const PHONE_OPTS: ShareOptions = { allowDownload: true, expires: "24h", maxDownloads: 5 };
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!phone || autoStarted.current || job.phase !== "idle" || empty) return;
    autoStarted.current = true;
    void start(isText ? { text: body, name: "Shared text", options: PHONE_OPTS } : { fileIds: usable.map((f) => f.id), options: PHONE_OPTS });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone, job.phase, empty]);
  const create = () => {
    void start(isText ? { text: body, name: title.trim() || "Shared text", options: final } : { fileIds: usable.map((f) => f.id), name: title.trim() || undefined, options: final });
  };

  if (job.phase === "running") return <Uploading progress={job.progress} onCancel={cancel} />;
  if (job.phase === "done") {
    return job.outcome.ok ? (
      <Ready
        share={job.outcome.share}
        url={job.outcome.url}
        phone={!!phone}
        onCopied={() => flash("Link copied", "ok")}
        onEmail={() => onEmail({ url: job.outcome.ok ? job.outcome.url : "", name: job.outcome.ok ? job.outcome.share.title || job.outcome.share.name : "" })}
        onDone={onDone}
      />
    ) : (
      <div className="drop-failed">
        <CircleAlert size={18} />
        <div className="drop-failed-msg">{job.outcome.error}</div>
        <div className="drop-run-row">
          <span className="camera-gap" />
          <button className="drop-run" onClick={reset}>
            Back
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="sh">
      {isText ? (
        <div className="sh-text">
          <div className="sh-label">Create a shareable link for this text?</div>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} onFocus={focusNotch} spellCheck={false} aria-label="Text to share" maxLength={1_000_000} rows={5} />
          <div className="sh-hint">{body.length.toLocaleString()} characters · you can edit it before sharing</div>
        </div>
      ) : (
        <div className="drop-files compact">
          {usable.slice(0, 3).map((f) => (
            <FileChip key={f.id} f={f} />
          ))}
          {usable.length > 3 && <div className="drop-more">+{usable.length - 3}</div>}
        </div>
      )}
      {!isText && usable.length > 1 && (
        <div className="sh-hint">
          {usable.length} files ({formatSize(total)}) will be shared together as one ZIP.
        </div>
      )}

      <div className="sh-group" role="radiogroup" aria-label="What people can do">
        <div className="sh-label">Anyone with the link can</div>
        <div className="sh-seg">
          <button role="radio" aria-checked={!opts.allowDownload} className={!opts.allowDownload ? "on" : ""} onClick={() => setOpts({ ...opts, allowDownload: false })}>
            <Eye size={13} /> View only
          </button>
          <button role="radio" aria-checked={opts.allowDownload} className={opts.allowDownload ? "on" : ""} onClick={() => setOpts({ ...opts, allowDownload: true })}>
            <Download size={13} /> View &amp; download
          </button>
        </div>
      </div>

      <div className="sh-group" role="radiogroup" aria-label="Link expires">
        <div className="sh-label">
          <Timer size={12} /> Link expires
        </div>
        <div className="sh-seg">
          {EXPIRY_CHOICES.map((c) => (
            <button key={c.value} role="radio" aria-checked={opts.expires === c.value} className={opts.expires === c.value ? "on" : ""} onClick={() => setOpts({ ...opts, expires: c.value as Expiry })}>
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <button className="sh-more" onClick={() => setMore((v) => !v)} aria-expanded={more}>
        <ChevronDown size={13} style={{ transform: more ? "rotate(180deg)" : undefined }} /> More options
        {(pw || limitN || title) && <span className="sh-dot" />}
      </button>
      {more && (
        <motion.div className="sh-adv" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}>
          <label>
            <span>
              <KeyRound size={12} /> Password
            </span>
            <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} onFocus={focusNotch} placeholder="Optional" autoComplete="new-password" maxLength={128} />
            {pwBad && <em>At least 4 characters</em>}
          </label>
          <label>
            <span>
              <Download size={12} /> Download limit
            </span>
            <input type="number" min={1} max={100000} value={limit} onChange={(e) => setLimit(e.target.value)} onFocus={focusNotch} placeholder="Unlimited" />
            {limitBad && <em>1 to 100000</em>}
          </label>
          <label>
            <span>
              <Link2 size={12} /> Link name
            </span>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} onFocus={focusNotch} placeholder="Shown on the page" maxLength={80} />
          </label>
        </motion.div>
      )}

      <div className="sh-summary" aria-live="polite">
        <Globe2 size={13} />
        <span>
          {permissionSummary({ allowDownload: opts.allowDownload, password: !!pw, maxDownloads: limitN })} · {opts.expires === "never" ? "never expires" : `expires in ${EXPIRY_CHOICES.find((c) => c.value === opts.expires)?.label}`}
        </span>
      </div>
      <div className="drop-consent ask">
        <Cloud size={14} />
        <span>
          {isText ? "This text" : usable.length > 1 ? "These files" : "This file"} will be <b>uploaded to NotchAI's private cloud storage</b> (encrypted) so people can open the link. You can revoke or delete it any time.
        </span>
      </div>

      <div className="drop-run-row">
        <span className="sh-hint grow">
          <ShieldCheck size={12} /> Unguessable link · access is logged
        </span>
        <button className="drop-run" onClick={create} disabled={!canGo}>
          <Link2 size={13} style={{ marginRight: 6, verticalAlign: -2 }} />
          Generate link
        </button>
      </div>
    </div>
  );
}

function Uploading({ progress, onCancel }: { progress: { stage: string; text: string; percent?: number } | null; onCancel(): void }) {
  const pct = progress?.percent;
  return (
    <div className="drop-running">
      <div className="drop-running-head">
        <Loader2 size={16} className="spin accent" />
        <span className="drop-running-title">Creating your link</span>
        {pct !== undefined && <span className="drop-pct">{pct}%</span>}
      </div>
      <div className={`drop-progress ${pct === undefined ? "indeterminate" : ""}`}>
        <i style={pct !== undefined ? { width: `${pct}%` } : undefined} />
      </div>
      <div className="drop-stage">{progress?.text ?? "Starting…"}</div>
      <button className="pill drop-cancel" onClick={onCancel}>
        <Square size={11} fill="currentColor" />
        <span className="pill-label">Cancel</span>
      </button>
    </div>
  );
}

function Ready({ share, url, phone, onCopied, onEmail, onDone }: { share: ShareItem; url: string; phone: boolean; onCopied(): void; onEmail(): void; onDone(): void }) {
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState(phone);
  const qrSvg = useMemo(() => (qr ? makeQR(url, { style: "rounded", corner: "rounded", bg: "white", fg: "#111214" }) : ""), [qr, url]);
  // Copy straight away: the next thing anyone does with a new link is paste it.
  useEffect(() => {
    let live = true;
    void window.notch.share.copy(url).then(() => {
      if (!live) return;
      setCopied(true);
      onCopied();
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);
  const copy = async () => {
    await window.notch.share.copy(url);
    setCopied(true);
    onCopied();
    window.setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="sh-ready">
      <div className="drop-done-head">
        <motion.span className="drop-check" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 500, damping: 22 }}>
          <Check size={14} strokeWidth={3} />
        </motion.span>
        <span className="drop-done-title">Your link is ready{copied ? " and copied" : ""}</span>
      </div>
      <div className="sh-link">
        <Link2 size={14} />
        <input readOnly value={url} onFocus={(e) => (focusNotch(), e.currentTarget.select())} aria-label="Shareable link" />
        <button className="sh-copy" onClick={copy}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {qr && (
        <div className="sh-qr">
          <div className="sh-qr-code" dangerouslySetInnerHTML={{ __html: qrSvg }} aria-label="QR code for the link" role="img" />
          <div className="sh-qr-text">
            <b>Scan with your phone camera</b>
            <span>It opens a page where you can view and download the file. No app needed.</span>
            <span className="sh-qr-note">{expiryLabel(share.expiresAt)}{share.maxDownloads ? `, up to ${share.maxDownloads} downloads` : ""}. Switch it off any time from Manage links.</span>
          </div>
        </div>
      )}
      <div className="sh-tags">
        <span>{share.allowDownload ? "View & download" : "View only"}</span>
        <span>{expiryLabel(share.expiresAt)}</span>
        {share.hasPassword && <span>Password</span>}
        {share.maxDownloads && <span>{share.maxDownloads} download{share.maxDownloads === 1 ? "" : "s"} max</span>}
        <span>{formatSize(share.size)}</span>
      </div>
      <div className="sh-actions">
        <button className="pill" onClick={() => void window.notch.share.open(url)}>
          <ExternalLink size={13} className="accent" />
          <span className="pill-label">Open</span>
        </button>
        <button className="pill" onClick={() => setQr((v) => !v)}>
          <QrCode size={13} className="accent" />
          <span className="pill-label">{qr ? "Hide QR" : "Show QR"}</span>
        </button>
        <button className="pill" onClick={onEmail}>
          <Mail size={13} className="accent" />
          <span className="pill-label">Send by email</span>
        </button>
        <button className="pill" onClick={() => void window.notch.studio.open("share")}>
          <History size={13} className="accent" />
          <span className="pill-label">Manage links</span>
        </button>
        <span className="camera-gap" />
        <button className="drop-run" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}
