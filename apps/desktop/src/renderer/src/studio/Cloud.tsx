import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CloudUpload, Copy, Download, FileText, Link2, Loader2, QrCode, RefreshCw, Smartphone, Trash2, X } from "lucide-react";
import { formatSize, type ShareItem, type ShareOutcome } from "../../../shared/share";
import { makeQR } from "../notch/tools/qrsvg";
import { PageHead, Tile, toast } from "./ui";

/** Cloud: files you keep in your NotchAI cloud storage. Upload from this PC, download them again anywhere, or share a link (a phone can open it too). */

const DATE = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });

interface Upload {
  key: number;
  name: string;
  text: string;
  percent?: number;
  error?: string;
}

export function CloudPage() {
  const [items, setItems] = useState<ShareItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [over, setOver] = useState(false);
  const [query, setQuery] = useState("");
  const busy = useRef(false);
  const queue = useRef<{ key: number; id: string; name: string }[]>([]);
  const counter = useRef(0);
  const jobs = useRef(new Map<string, { key: number; done: (o: ShareOutcome) => void }>());
  const early = useRef(new Map<string, ShareOutcome>());

  const load = useCallback(async () => {
    setLoading(true);
    const r = await window.notch.share.list();
    setLoading(false);
    if (r.ok) {
      setItems(r.shares.filter((s) => s.status !== "deleted" && s.status !== "revoked"));
      setError(null);
    } else setError(r.error);
  }, []);
  useEffect(() => void load(), [load]);

  useEffect(() => {
    const offP = window.notch.share.onProgress((p) => {
      const j = jobs.current.get(p.jobId);
      if (j) setUploads((u) => u.map((x) => (x.key === j.key ? { ...x, text: p.text, percent: p.percent } : x)));
    });
    const offR = window.notch.share.onResult((r) => {
      const j = jobs.current.get(r.jobId);
      if (j) j.done(r.outcome);
      else early.current.set(r.jobId, r.outcome);
    });
    return () => {
      offP();
      offR();
    };
  }, []);

  const pump = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    let stored = 0;
    for (let next = queue.current.shift(); next; next = queue.current.shift()) {
      const { key, id, name } = next;
      setUploads((u) => u.map((x) => (x.key === key ? { ...x, text: "Starting…" } : x)));
      const { jobId } = await window.notch.share.create({ fileIds: [id], options: { allowDownload: true, expires: "never" } });
      const outcome = await new Promise<ShareOutcome>((resolve) => {
        const hit = early.current.get(jobId);
        if (hit) return resolve(hit);
        jobs.current.set(jobId, { key, done: resolve });
      });
      jobs.current.delete(jobId);
      early.current.delete(jobId);
      if (outcome.ok) {
        stored++;
        setUploads((u) => u.filter((x) => x.key !== key));
      } else setUploads((u) => u.map((x) => (x.key === key ? { ...x, text: "", error: `${name}: ${outcome.error}` } : x)));
    }
    busy.current = false;
    if (stored) {
      toast(stored === 1 ? "Saved to your cloud" : `${stored} files saved to your cloud`);
      void load();
    }
  }, [load]);

  const enqueue = useCallback(
    (files: { id: string; name: string; issueText?: string; issue?: string }[]) => {
      const ok = files.filter((f) => !f.issue || f.issue === "corrupt");
      for (const f of files.filter((f) => f.issue && f.issue !== "corrupt")) toast(`${f.name}: ${f.issueText ?? "can't be uploaded"}`, true);
      if (!ok.length) return;
      const rows = ok.map((f) => ({ key: ++counter.current, id: f.id, name: f.name }));
      queue.current.push(...rows);
      setUploads((u) => [...u, ...rows.map((r) => ({ key: r.key, name: r.name, text: "Waiting…" }))]);
      void pump();
    },
    [pump],
  );

  const pick = async () => enqueue(await window.notch.share.pickForCloud());
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length) enqueue((await window.notch.drop.register(files)).files);
  };

  const shown = useMemo(() => (items ?? []).filter((s) => (s.title || s.name).toLowerCase().includes(query.trim().toLowerCase())), [items, query]);
  const used = (items ?? []).reduce((n, s) => n + (s.size || 0), 0);

  return (
    <div className="page">
      <PageHead title="Cloud" sub="Keep files in your NotchAI cloud. Download them on any PC, or share a link, which also opens on a phone.">
        <button className="btn sm" onClick={() => void load()} disabled={loading} aria-label="Refresh">
          <RefreshCw size={13} className={loading ? "spin" : ""} />
        </button>
        <button className="btn sm primary" onClick={() => void pick()}>
          <CloudUpload size={14} /> Upload files
        </button>
      </PageHead>

      <div
        className={`cl-drop${over ? " over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => void onDrop(e)}
        onClick={() => void pick()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === "Enter" && void pick()}
      >
        <CloudUpload size={22} />
        <b>Drop files here to save them to your cloud</b>
        <span>or click to choose. Up to 500 MB per file. They stay until you delete them.</span>
      </div>

      {uploads.map((u) => (
        <div key={u.key} className={`cl-up${u.error ? " bad" : ""}`}>
          {u.error ? <X size={14} /> : <Loader2 size={14} className="spin" />}
          <span className="cl-up-n">{u.error ?? u.name}</span>
          {!u.error && <span className="cl-up-t">{u.text}{u.percent !== undefined ? ` ${u.percent}%` : ""}</span>}
          {u.error && (
            <button className="btn sm ghost" onClick={() => setUploads((x) => x.filter((y) => y.key !== u.key))}>
              Dismiss
            </button>
          )}
        </div>
      ))}

      {error && (
        <div className="sl-empty">
          <span>{error}</span>
          <button className="btn sm" onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}
      {!error && items === null && (
        <div className="sl-empty">
          <Loader2 size={20} className="spin" />
          <span>Loading your files…</span>
        </div>
      )}
      {items && items.length === 0 && (
        <div className="sl-empty">
          <Tile tone="blue" size={44}>
            <CloudUpload size={22} />
          </Tile>
          <b>Your cloud is empty</b>
          <span>Upload a file and it will be here to download or share from any device.</span>
        </div>
      )}

      {items && items.length > 0 && (
        <>
          <div className="cl-bar">
            <input className="input" placeholder="Search your files" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search your files" />
            <span className="cl-used">
              {items.length} file{items.length === 1 ? "" : "s"} · {formatSize(used)} stored
            </span>
          </div>
          <div className="sl-list">
            {shown.map((s) => (
              <CloudRow key={s.id} s={s} onChange={(n) => setItems((all) => all?.map((x) => (x.id === n.id ? n : x)) ?? all)} onRemoved={(id) => setItems((all) => all?.filter((x) => x.id !== id) ?? all)} />
            ))}
          </div>
          <p className="bill-note">Files are stored encrypted in NotchAI's private cloud storage. Anyone with a file's link can open it, so share links only with people you trust. Deleting a file also ends its link.</p>
        </>
      )}
    </div>
  );
}

function CloudRow({ s, onChange, onRemoved }: { s: ShareItem; onChange(s: ShareItem): void; onRemoved(id: string): void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [qr, setQr] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const live = s.status === "active";

  /** The link, or a fresh one when this PC no longer has it (the old link then stops working). */
  const link = async (): Promise<string | null> => {
    if (s.url) return s.url;
    const r = await window.notch.share.newLink(s.id);
    if (!r.ok) return void toast(r.error, true), null;
    onChange(r.value);
    return r.value.url;
  };
  const guard = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };

  const qrSvg = useMemo(() => {
    if (!qr || !s.url) return "";
    try {
      return makeQR(s.url, { style: "square", corner: "square", bg: "white", fg: "#111214" });
    } catch {
      return "";
    }
  }, [qr, s.url]);

  return (
    <article className="sl-row" aria-label={s.name}>
      <div className="sl-main">
        <Tile tone="blue" size={36}>
          <FileText size={18} />
        </Tile>
        <div className="sl-info">
          <div className="sl-name">
            <span title={s.name}>{s.title || s.name}</span>
          </div>
          <div className="sl-meta">
            {formatSize(s.size)} · Added {DATE.format(s.createdAt)}
            {!live && ` · ${s.status === "expired" ? "Link expired" : s.status === "limit" ? "Download limit reached" : s.status === "held" ? "Link switched off" : "Uploading"}`}
          </div>
        </div>
        <div className="sl-actions">
          <button
            className="btn sm primary"
            disabled={!!busy || s.status === "pending"}
            onClick={() =>
              void guard("download", async () => {
                const r = await window.notch.share.download(s.id);
                if (!r.ok) toast(r.error, true);
                else if (r.value) toast("Saved to this PC");
              })
            }
          >
            {busy === "download" ? <Loader2 size={13} className="spin" /> : <Download size={13} />} Download
          </button>
          <button
            className="btn sm"
            disabled={!!busy || !live}
            title={live ? "Copy a link anyone can open, on a phone too" : "This link is no longer active"}
            onClick={() =>
              void guard("link", async () => {
                const url = await link();
                if (url) {
                  await window.notch.share.copy(url);
                  toast("Link copied");
                }
              })
            }
          >
            {busy === "link" ? <Loader2 size={13} className="spin" /> : s.url ? <Copy size={13} /> : <Link2 size={13} />} {s.url ? "Copy link" : "Get link"}
          </button>
          <button
            className="btn sm"
            disabled={!!busy || !live}
            title="Show a QR code to open this on your phone"
            onClick={() =>
              void guard("qr", async () => {
                if (!(await link())) return;
                setQr((v) => !v);
              })
            }
          >
            <Smartphone size={13} /> Phone
          </button>
          {confirm ? (
            <button
              className="btn sm danger"
              disabled={!!busy}
              onClick={() =>
                void guard("delete", async () => {
                  const r = await window.notch.share.remove(s.id);
                  if (r.ok) onRemoved(s.id);
                  else toast(r.error, true);
                })
              }
              onBlur={() => setConfirm(false)}
              autoFocus
            >
              Delete forever?
            </button>
          ) : (
            <button className="btn sm ghost danger-text" onClick={() => setConfirm(true)} aria-label={`Delete ${s.name}`}>
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>
      {qr && qrSvg && (
        <div className="cl-qr">
          <span className="cl-qr-img" dangerouslySetInnerHTML={{ __html: qrSvg }} />
          <div>
            <b>
              <QrCode size={13} /> Scan with your phone
            </b>
            <span>Opens the download page for this file. No app needed.</span>
          </div>
        </div>
      )}
    </article>
  );
}
