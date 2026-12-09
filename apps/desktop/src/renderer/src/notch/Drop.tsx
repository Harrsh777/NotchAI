import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowUp,
  AudioLines,
  Captions,
  Check,
  CircleAlert,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  FileAudio,
  FileImage,
  FileQuestion,
  FileSpreadsheet,
  FileText,
  FileUp,
  FileVideo,
  Film,
  FolderOpen,
  GitCompare,
  Link2,
  Mail,
  Images,
  Languages,
  ListChecks,
  ListTree,
  Loader2,
  MessageSquareText,
  Minimize2,
  Music,
  PenLine,
  Presentation,
  RefreshCw,
  Repeat,
  Save,
  ScanText,
  Scissors,
  Search,
  Sparkles,
  Square,
  Table,
  Type,
  Wand2,
  X,
  Smartphone,
} from "lucide-react";
import type { ActionDef, ActionOption, AskEvent, DropFile, JobProgress, JobResult } from "../../../shared/drop";
import { uid } from "../lib/hooks";
import { Markdown } from "../lib/markdown";
import { useBus, useNotch } from "./context";
import { ShareView } from "./ShareView";
import { MailView } from "./MailView";

/**
 * NotchDrop: drop a file on the notch → see what it is → pick an action → watch it run → open the result.
 * All processing happens in the main process (see src/main/drop); this view only drives it.
 */

const ICONS: Record<string, typeof FileText> = {
  Wand2, Minimize2, Repeat, Scissors, ScanText, FileText, Sparkles, Type, Languages, Table, MessageSquareText, Images, PenLine, ListChecks,
  GitCompare, AudioLines, Music, Captions, Film, FolderOpen, ListTree, Search,
};

const KIND_ICON: Record<DropFile["kind"], typeof FileText> = {
  image: FileImage,
  pdf: FileText,
  document: FileText,
  spreadsheet: FileSpreadsheet,
  presentation: Presentation,
  audio: FileAudio,
  video: FileVideo,
  archive: FileArchive,
  unknown: FileQuestion,
};

type Phase =
  | { name: "zone" }
  | { name: "loading" }
  | { name: "files" }
  | { name: "share"; phone?: boolean }
  | { name: "mail" }
  | { name: "options"; action: ActionDef }
  | { name: "running"; action: ActionDef; jobId: string }
  | { name: "done"; action: ActionDef; result: JobResult }
  | { name: "error"; action: ActionDef; message: string }
  | { name: "chat"; action: ActionDef; result: JobResult };

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

function formatDuration(sec: number) {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

function fileDetail(f: DropFile) {
  const parts = [f.format, formatBytes(f.size)];
  if (f.meta?.width && f.meta?.height) parts.push(`${f.meta.width}×${f.meta.height}`);
  if (f.meta?.pages) parts.push(`${f.meta.pages} page${f.meta.pages === 1 ? "" : "s"}`);
  if (f.meta?.duration) parts.push(formatDuration(f.meta.duration));
  if (f.meta?.entries !== undefined) parts.push(`${f.meta.entries} file${f.meta.entries === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

export function Drop() {
  const { close, dragging, consumeDrop, settings, flash } = useNotch();
  const [phase, setPhase] = useState<Phase>({ name: "zone" });
  const [files, setFiles] = useState<DropFile[]>([]);
  const [actions, setActions] = useState<ActionDef[]>([]);
  const [progress, setProgress] = useState<JobProgress | null>(null);
  const [provider, setProvider] = useState("NotchAI");
  // Text that was dragged in (shared or emailed as text) and a freshly made link to put in an email.
  const [droppedText, setDroppedText] = useState<string | null>(null);
  const [mailLink, setMailLink] = useState<{ url: string; name: string } | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void window.notch.drop.provider().then(setProvider);
  }, [settings.ai.provider]);

  const load = useCallback(
    async (p: { files: File[]; text: string }) => {
      setPhase({ name: "loading" });
      try {
        const r = p.files.length ? await window.notch.drop.register(p.files) : await window.notch.drop.registerText(p.text);
        if (!r.files.length) {
          setPhase({ name: "zone" });
          flash("Nothing NotchDrop can read was dropped", "warn");
          return;
        }
        setFiles(r.files);
        setActions(r.actions);
        setDroppedText(p.files.length ? null : p.text);
        setMailLink(null);
        setPhase({ name: "files" });
      } catch (err) {
        setPhase({ name: "zone" });
        flash((err as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ""), "error", 4000);
      }
    },
    [flash],
  );

  // More files dragged into the email composer are added as attachments instead of starting over.
  const append = useCallback(
    async (list: File[]) => {
      try {
        const r = await window.notch.drop.register(list);
        if (!r.files.length) return flash("Nothing NotchDrop can read was dropped", "warn");
        setFiles((cur) => [...cur, ...r.files].slice(0, 20));
      } catch (err) {
        flash((err as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ""), "error", 4000);
      }
    },
    [flash],
  );

  // Something was dropped (possibly before this view finished mounting).
  const takePending = useCallback(() => {
    const p = consumeDrop();
    if (!p) return;
    if (phaseRef.current.name === "mail" && p.files.length) void append(p.files);
    else if (phaseRef.current.name === "mail" || phaseRef.current.name === "share") flash("Finish or go back before dropping something new", "warn");
    else void load(p);
  }, [consumeDrop, load, append, flash]);
  useEffect(takePending, [takePending]);
  useBus("dropped", takePending);
  useBus("drag-cancelled", () => {
    if (phaseRef.current.name === "zone") close();
  });

  // Job progress & results for the job we're showing.
  useEffect(() => {
    const offP = window.notch.drop.onProgress((p) => {
      const ph = phaseRef.current;
      if (ph.name === "running" && ph.jobId === p.jobId) setProgress(p);
    });
    const offR = window.notch.drop.onResult((r) => {
      const ph = phaseRef.current;
      if (ph.name !== "running" || ph.jobId !== r.jobId) return;
      if (r.ok && r.session) setPhase({ name: "chat", action: ph.action, result: r });
      else if (r.ok) setPhase({ name: "done", action: ph.action, result: r });
      else if (r.cancelled) setPhase({ name: "options", action: ph.action });
      else setPhase({ name: "error", action: ph.action, message: r.error ?? "Something went wrong." });
    });
    return () => {
      offP();
      offR();
    };
  }, []);

  const run = async (action: ActionDef, options: Record<string, string | number | boolean>, consent: boolean) => {
    setProgress(null);
    const r = await window.notch.drop.run({ action: action.id, fileIds: files.filter((f) => !f.issue).map((f) => f.id), options, consent });
    if ("error" in r) setPhase({ name: "error", action, message: r.error });
    else setPhase({ name: "running", action, jobId: r.jobId });
  };

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (list.length) void load({ files: list, text: "" });
  };

  const reset = () => {
    setFiles([]);
    setActions([]);
    setDroppedText(null);
    setMailLink(null);
    setPhase({ name: "zone" });
  };

  const back = () => {
    const ph = phase;
    if (ph.name === "chat" && ph.result.session) window.notch.drop.closeSession(ph.result.session.id);
    setPhase(files.length ? { name: "files" } : { name: "zone" });
  };

  return (
    <div className={`drop ${dragging ? "is-dragging" : ""}`}>
      <header className="cp-bar drop-bar">
        <span className="cp-title">
          {phase.name !== "zone" && phase.name !== "files" && phase.name !== "loading" ? (
            <button className="icon-btn" onClick={back} title="Back" disabled={phase.name === "running"}>
              <ArrowLeft size={15} />
            </button>
          ) : (
            <FileUp size={15} className="accent" />
          )}
          NotchDrop
          {"action" in phase && <span className="drop-crumb">· {phase.action.label}</span>}
          {phase.name === "share" && <span className="drop-crumb">· Shareable link</span>}
          {phase.name === "mail" && <span className="drop-crumb">· Send email</span>}
        </span>
        <span className="camera-gap" />
        {phase.name === "files" && (
          <button className="mode-chip" onClick={reset} title="Start over">
            New drop
          </button>
        )}
        <button className="icon-btn" onClick={close} title="Close (Esc)">
          <X size={15} />
        </button>
      </header>
      <input ref={picker} type="file" multiple hidden onChange={onPick} />

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={phase.name}
          className="drop-body"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0, transition: { duration: 0.18 } }}
          exit={{ opacity: 0, y: -4, transition: { duration: 0.08 } }}
        >
          {phase.name === "zone" && <Zone dragging={dragging} onChoose={() => picker.current?.click()} />}
          {phase.name === "loading" && (
            <div className="drop-loading">
              <Loader2 size={18} className="spin" /> Identifying {dragging ? "" : "your file"}…
            </div>
          )}
          {phase.name === "files" && (
            <FilesAndActions
              files={files}
              actions={actions}
              onPick={(a) => setPhase({ name: "options", action: a })}
              dragging={dragging}
              isText={droppedText !== null}
              onShare={() => setPhase({ name: "share" })}
              onPhone={() => setPhase({ name: "share", phone: true })}
              onMail={() => (setMailLink(null), setPhase({ name: "mail" }))}
            />
          )}
          {phase.name === "share" && (
            <ShareView
              files={files}
              text={droppedText}
              phone={!!phase.phone}
              onEmail={(l) => (setMailLink(l), setPhase({ name: "mail" }))}
              onDone={() => (reset(), close())}
            />
          )}
          {phase.name === "mail" && <MailView files={mailLink ? [] : files} text={mailLink ? null : droppedText} setFiles={mailLink ? () => {} : setFiles} onAddFiles={(l) => void append(l)} linkToInsert={mailLink} onDone={() => (reset(), close())} />}
          {phase.name === "options" && <Options action={phase.action} files={files} provider={provider} onRun={(o, c) => void run(phase.action, o, c)} />}
          {phase.name === "running" && <Running action={phase.action} progress={progress} onCancel={() => window.notch.drop.cancel(phase.jobId)} />}
          {phase.name === "done" && <Done result={phase.result} action={phase.action} onAnother={() => setPhase({ name: "files" })} files={files} />}
          {phase.name === "error" && <Failed message={phase.message} onRetry={() => setPhase({ name: "options", action: phase.action })} onBack={() => setPhase({ name: "files" })} />}
          {phase.name === "chat" && phase.result.session && <DocChat result={phase.result} provider={provider} />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

// ---------- states ----------

function Zone({ dragging, onChoose }: { dragging: boolean; onChoose(): void }) {
  return (
    <div className={`drop-zone ${dragging ? "hot" : ""}`}>
      <div className="drop-zone-glow" />
      <FileUp size={26} className="drop-zone-icon" />
      <div className="drop-zone-title">{dragging ? "Drop to get started" : "Drag a file onto the notch"}</div>
      <div className="drop-zone-types">Images · PDF · Word · Excel · PowerPoint · Text · Audio · Video · ZIP</div>
      {!dragging && (
        <button className="pill drop-choose" onClick={onChoose}>
          <FolderOpen size={13} className="accent" />
          <span className="pill-label">Choose files…</span>
        </button>
      )}
    </div>
  );
}

export function FileChip({ f }: { f: DropFile }) {
  const Icon = KIND_ICON[f.kind];
  return (
    <div className={`drop-file ${f.issue ? "has-issue" : ""}`} title={f.issueText ?? f.name}>
      <div className="drop-thumb">{f.thumb ? <img src={f.thumb} alt="" /> : <Icon size={22} />}</div>
      <div className="drop-file-meta">
        <div className="drop-file-name">{f.name}</div>
        <div className="drop-file-detail">{fileDetail(f)}</div>
        {f.issue && (
          <div className="drop-file-issue">
            <CircleAlert size={12} /> {f.issueText}
          </div>
        )}
      </div>
    </div>
  );
}

function FilesAndActions({ files, actions, onPick, dragging, isText, onShare, onPhone, onMail }: { files: DropFile[]; actions: ActionDef[]; onPick(a: ActionDef): void; dragging: boolean; isText: boolean; onShare(): void; onPhone(): void; onMail(): void }) {
  const usable = files.filter((f) => !f.issue);
  return (
    <div className={`drop-detected ${dragging ? "drag-over" : ""}`}>
      <div className="drop-files">
        {files.slice(0, 6).map((f) => (
          <FileChip key={f.id} f={f} />
        ))}
        {files.length > 6 && <div className="drop-more">+{files.length - 6} more</div>}
      </div>
      {usable.length > 0 && (
        <div className="drop-primary" role="group" aria-label="Share and send">
          <motion.button className="drop-primary-card" onClick={onShare} whileHover={{ y: -2 }} whileTap={{ scale: 0.98 }} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
            <span className="drop-primary-icon">
              <Link2 size={17} />
            </span>
            <span className="drop-action-text">
              <span className="drop-action-label">
                Create shareable link
                <Cloud size={11} className="drop-cloud" aria-label="Uploads to the cloud" />
              </span>
              <span className="drop-action-desc">{isText ? "Anyone with the link can read this text" : usable.length > 1 ? "One link for all these files" : "A link anyone can open, in seconds"}</span>
            </span>
          </motion.button>
          <motion.button className="drop-primary-card" onClick={onPhone} whileHover={{ y: -2 }} whileTap={{ scale: 0.98 }} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0, transition: { delay: 0.015 } }}>
            <span className="drop-primary-icon">
              <Smartphone size={17} />
            </span>
            <span className="drop-action-text">
              <span className="drop-action-label">
                Send to phone
                <Cloud size={11} className="drop-cloud" aria-label="Uploads to the cloud" />
              </span>
              <span className="drop-action-desc">Scan a QR code, no app needed</span>
            </span>
          </motion.button>
          <motion.button className="drop-primary-card" onClick={onMail} whileHover={{ y: -2 }} whileTap={{ scale: 0.98 }} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0, transition: { delay: 0.03 } }}>
            <span className="drop-primary-icon">
              <Mail size={17} />
            </span>
            <span className="drop-action-text">
              <span className="drop-action-label">Send email</span>
              <span className="drop-action-desc">{isText ? "Write it up and send from Gmail or Outlook" : "From your Gmail or Outlook, no app needed"}</span>
            </span>
          </motion.button>
        </div>
      )}
      {actions.length > 0 && usable.length > 0 && <div className="drop-section">Process &amp; convert</div>}
      {actions.length ? (
        <div className="drop-actions">
          {actions.map((a, i) => {
            const Icon = ICONS[a.icon] ?? Sparkles;
            return (
              <motion.button
                key={a.id}
                className="drop-action"
                onClick={() => onPick(a)}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0, transition: { delay: 0.02 * i, duration: 0.18 } }}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.98 }}
              >
                <span className="drop-action-icon">
                  <Icon size={16} />
                </span>
                <span className="drop-action-text">
                  <span className="drop-action-label">
                    {a.label}
                    {a.cloud && <Cloud size={11} className="drop-cloud" aria-label="Uses the cloud" />}
                  </span>
                  <span className="drop-action-desc">{a.description}</span>
                  {a.estimate && <span className="drop-action-est">{a.estimate}</span>}
                </span>
              </motion.button>
            );
          })}
        </div>
      ) : (
        <div className="drop-none">
          {usable.length
            ? files.length > 1
              ? "There's no single action for this mix of files. Drop files of one type, or documents together."
              : "No actions for this file."
            : "None of these files can be processed."}
        </div>
      )}
    </div>
  );
}

function initialValues(a: ActionDef) {
  return Object.fromEntries((a.options ?? []).map((o) => [o.key, o.default])) as Record<string, string | number | boolean>;
}

function Options({ action, files, provider, onRun }: { action: ActionDef; files: DropFile[]; provider: string; onRun(o: Record<string, string | number | boolean>, consent: boolean): void }) {
  const { settings } = useNotch();
  const [values, setValues] = useState(() => initialValues(action));
  const visible = (action.options ?? []).filter((o) => !o.showIf || o.showIf.values.includes(values[o.showIf.key]));
  const usable = files.filter((f) => !f.issue);
  const needsConsent = action.cloud && settings.drop.cloudConsent === "ask";
  const speech = /^(audio|video)\./.test(action.id) && action.id !== "video.frames";
  const ai = !["audio.transcribe", "video.transcribe", "video.subtitles"].includes(action.id);
  const service = speech ? (ai ? `Amazon Transcribe (speech-to-text) and ${provider}` : "Amazon Transcribe (speech-to-text, via NotchAI)") : provider;
  const set = (k: string, v: string | number | boolean) => setValues((cur) => ({ ...cur, [k]: v }));
  const missing = action.id === "zip.search" && !String(values.query ?? "").trim();

  return (
    <div className="drop-options">
      <div className="drop-files compact">
        {usable.slice(0, 3).map((f) => (
          <FileChip key={f.id} f={f} />
        ))}
        {usable.length > 3 && <div className="drop-more">+{usable.length - 3}</div>}
      </div>
      {visible.length > 0 && (
        <div className="drop-form">
          {visible.map((o) => (
            <OptionField key={o.key} o={o} value={values[o.key]} onChange={(v) => set(o.key, v)} />
          ))}
        </div>
      )}
      {action.cloud && (
        <div className={`drop-consent ${needsConsent ? "ask" : ""}`}>
          <Cloud size={14} />
          <span>
            {needsConsent ? "This sends " : "Sends "}
            {usable.length > 1 ? "the contents of these files" : "the contents of this file"} to <b>{service}</b>. Nothing is stored there after processing.
          </span>
        </div>
      )}
      <div className="drop-run-row">
        {needsConsent && (
          <button
            className="link-btn"
            onClick={() => {
              void window.notch.store.updateSettings({ drop: { cloudConsent: "always" } });
              onRun(values, true);
            }}
            disabled={missing}
          >
            Always allow
          </button>
        )}
        <span className="camera-gap" />
        <button className="drop-run" onClick={() => onRun(values, true)} disabled={missing}>
          {needsConsent ? "Allow & run" : "Run"}
        </button>
      </div>
    </div>
  );
}

function OptionField({ o, value, onChange }: { o: ActionOption; value: string | number | boolean; onChange(v: string | number | boolean): void }) {
  let field: ReactNode;
  if (o.type === "select")
    field = (
      <select value={String(value)} onChange={(e) => onChange(e.target.value)}>
        {(o.choices ?? []).map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    );
  else if (o.type === "toggle")
    field = (
      <button className={`toggle ${value ? "on" : ""}`} role="switch" aria-checked={!!value} onClick={() => onChange(!value)}>
        <i />
      </button>
    );
  else if (o.type === "range")
    field = (
      <span className="drop-range">
        <input type="range" min={o.min} max={o.max} step={o.step} value={Number(value)} onChange={(e) => onChange(Number(e.target.value))} />
        <b>{String(value)}</b>
      </span>
    );
  else if (o.type === "number") field = <input type="number" min={o.min} max={o.max} step={o.step} value={Number(value)} onChange={(e) => onChange(Number(e.target.value))} />;
  else if (o.type === "folder")
    field = (
      <span className="drop-folder">
        <span className="drop-folder-path" title={String(value || "")}>
          {String(value || "") || o.placeholder}
        </span>
        <button
          className="mode-chip"
          onClick={async () => {
            const p = await window.notch.drop.chooseFolder("extract");
            if (p) onChange(p);
          }}
        >
          Choose…
        </button>
      </span>
    );
  else field = <input type="text" value={String(value)} placeholder={o.placeholder} onChange={(e) => onChange(e.target.value)} onFocus={() => window.notch.notch.focus()} />;
  return (
    <label className={`drop-field type-${o.type}`} title={o.hint}>
      <span className="drop-field-label">{o.label}</span>
      {field}
    </label>
  );
}

function Running({ action, progress, onCancel }: { action: ActionDef; progress: JobProgress | null; onCancel(): void }) {
  const pct = progress?.percent;
  return (
    <div className="drop-running">
      <div className="drop-running-head">
        <Loader2 size={16} className="spin accent" />
        <span className="drop-running-title">{action.label}</span>
        {pct !== undefined && <span className="drop-pct">{pct}%</span>}
      </div>
      <div className={`drop-progress ${pct === undefined ? "indeterminate" : ""}`}>
        <i style={pct !== undefined ? { width: `${pct}%` } : undefined} />
      </div>
      <div className="drop-stage">{progress?.stage ?? "Starting…"}</div>
      <button className="pill drop-cancel" onClick={onCancel}>
        <Square size={11} fill="currentColor" />
        <span className="pill-label">Cancel</span>
      </button>
    </div>
  );
}

function OutputRow({ o }: { o: JobResult["outputs"][number] }) {
  const { flash } = useNotch();
  return (
    <div className="drop-output">
      <div className="drop-thumb">{o.preview ? <img src={o.preview} alt="" /> : <FileText size={20} />}</div>
      <div className="drop-file-meta">
        <div className="drop-file-name" title={o.path}>
          {o.name}
        </div>
        <div className="drop-file-detail">{formatBytes(o.size)}</div>
      </div>
      <div className="drop-output-actions">
        <button className="icon-btn" title="Open" onClick={async () => !(await window.notch.drop.open(o.path)) && flash("Windows couldn't open it", "warn")}>
          <ExternalLink size={14} />
        </button>
        <button className="icon-btn" title="Show in folder" onClick={() => void window.notch.drop.show(o.path)}>
          <FolderOpen size={14} />
        </button>
        <button className="icon-btn" title="Save as…" onClick={async () => (await window.notch.drop.saveAs(o.path)) && flash("Saved", "ok")}>
          <Download size={14} />
        </button>
      </div>
    </div>
  );
}

function Done({ result, action, onAnother, files }: { result: JobResult; action: ActionDef; onAnother(): void; files: DropFile[] }) {
  const { flash } = useNotch();
  const [text, setText] = useState(result.text ?? "");
  const [editing, setEditing] = useState(result.textFormat !== "markdown");
  const name = result.textName ?? `${files[0]?.name.replace(/\.[^.]+$/, "") ?? "NotchDrop"} (${action.label.toLowerCase()})`;
  const folder = typeof result.stats?.folder === "string" ? result.stats.folder : null;
  const stats = Object.entries(result.stats ?? {}).filter(([k]) => k !== "folder");
  return (
    <div className="drop-done">
      <div className="drop-done-head">
        <motion.span className="drop-check" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 500, damping: 22 }}>
          <Check size={14} strokeWidth={3} />
        </motion.span>
        <span className="drop-done-title">Done{result.ms ? ` in ${result.ms < 10_000 ? (result.ms / 1000).toFixed(1) : Math.round(result.ms / 1000)} s` : ""}</span>
        {result.usage && (
          <span className="drop-usage" title={result.usage.estimated ? "Estimated" : "Reported by the AI service"}>
            {result.usage.requests} AI request{result.usage.requests === 1 ? "" : "s"} · {(result.usage.inputTokens + result.usage.outputTokens).toLocaleString()} tokens
            {result.usage.estimated ? " (est.)" : ""}
          </span>
        )}
      </div>
      {result.warnings?.map((w, i) => (
        <div key={i} className="drop-warning">
          <CircleAlert size={12} /> {w}
        </div>
      ))}
      {stats.length > 0 && (
        <div className="drop-stats">
          {stats.map(([k, v]) => (
            <span key={k}>
              <b>{typeof v === "number" && /size|bytes/i.test(k) ? formatBytes(v) : String(v)}</b> {k.replace(/([A-Z])/g, " $1").toLowerCase()}
            </span>
          ))}
        </div>
      )}
      {result.outputs.length > 0 && (
        <div className="drop-outputs">
          {result.outputs.map((o) => (
            <OutputRow key={o.path} o={o} />
          ))}
        </div>
      )}
      {folder && (
        <button className="pill" onClick={() => void window.notch.drop.show(folder)}>
          <FolderOpen size={13} className="accent" />
          <span className="pill-label">Open extracted folder</span>
        </button>
      )}
      {result.entries && result.entries.length > 0 && <EntryList entries={result.entries} />}
      {result.text !== undefined && (
        <div className="drop-text">
          {editing ? (
            <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} onFocus={() => window.notch.notch.focus()} />
          ) : (
            <div className="drop-md" onDoubleClick={() => setEditing(true)}>
              <Markdown text={text} />
            </div>
          )}
          <div className="drop-text-actions">
            <button className="mode-chip" onClick={async () => (await window.notch.drop.copy(text), flash("Copied", "ok"))}>
              <Copy size={11} /> Copy
            </button>
            {result.textFormat === "markdown" && (
              <button className="mode-chip" onClick={() => setEditing((v) => !v)}>
                <PenLine size={11} /> {editing ? "Preview" : "Edit"}
              </button>
            )}
            <button className="mode-chip" onClick={async () => (await window.notch.drop.saveText(text, name, "txt")) && flash("Saved", "ok")}>
              <Save size={11} /> TXT
            </button>
            {result.textFormat === "markdown" && (
              <button className="mode-chip" onClick={async () => (await window.notch.drop.saveText(text, name, "md")) && flash("Saved", "ok")}>
                <Save size={11} /> MD
              </button>
            )}
            <button className="mode-chip" onClick={async () => (await window.notch.drop.saveText(text, name, "docx")) && flash("Saved", "ok")}>
              <Save size={11} /> DOCX
            </button>
            <button
              className="mode-chip"
              onClick={async () => {
                await window.notch.store.addNote(text, "ai");
                flash("Saved to notes", "ok");
              }}
            >
              <Save size={11} /> Notes
            </button>
          </div>
        </div>
      )}
      <div className="drop-run-row">
        <button className="pill" onClick={onAnother}>
          <RefreshCw size={13} className="accent" />
          <span className="pill-label">Try another action</span>
        </button>
      </div>
    </div>
  );
}

function EntryList({ entries }: { entries: NonNullable<JobResult["entries"]> }) {
  const shown = entries.slice(0, 400);
  return (
    <div className="drop-entries">
      {shown.map((e) => (
        <div key={e.path} className={`drop-entry ${e.dir ? "dir" : ""}`} style={{ paddingLeft: 8 + Math.min(6, e.path.replace(/\/$/, "").split("/").length - 1) * 12 }}>
          <span className="drop-entry-name">{e.path.replace(/\/$/, "").split("/").pop()}{e.dir ? "/" : ""}</span>
          <span className="drop-entry-type">{e.type}</span>
          <span className="drop-entry-size">{e.dir ? "" : formatBytes(e.size)}</span>
        </div>
      ))}
      {entries.length > shown.length && <div className="drop-more">+{entries.length - shown.length} more</div>}
    </div>
  );
}

function Failed({ message, onRetry, onBack }: { message: string; onRetry(): void; onBack(): void }) {
  return (
    <div className="drop-failed">
      <CircleAlert size={18} />
      <div className="drop-failed-msg">{message}</div>
      <div className="drop-run-row">
        <button className="pill" onClick={onBack}>
          <ArrowLeft size={13} />
          <span className="pill-label">Other actions</span>
        </button>
        <span className="camera-gap" />
        <button className="drop-run" onClick={onRetry}>
          Try again
        </button>
      </div>
    </div>
  );
}

// ---------- document chat ----------

interface ChatMsg {
  role: "user" | "assistant";
  text: string;
  pages?: number[];
  error?: boolean;
  pending?: boolean;
}

const SUGGESTIONS = ["What is this document about?", "Find all important dates", "Extract all financial figures", "What are the main conclusions?"];

function DocChat({ result, provider }: { result: JobResult; provider: string }) {
  const session = result.session!;
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [q, setQ] = useState("");
  const askId = useRef<string | null>(null);
  const thread = useRef<HTMLDivElement>(null);
  const busy = msgs.some((m) => m.pending);

  useEffect(
    () =>
      window.notch.drop.onAsk((e: AskEvent) => {
        if (e.askId !== askId.current) return;
        setMsgs((all) => {
          const copy = [...all];
          const last = { ...copy[copy.length - 1] };
          if (e.type === "delta") last.text += e.text;
          else if (e.type === "sources") last.pages = e.pages;
          else if (e.type === "done") last.pending = false;
          else if (e.type === "error") {
            last.pending = false;
            last.error = true;
            last.text = e.message;
          }
          copy[copy.length - 1] = last;
          return copy;
        });
      }),
    [],
  );
  useEffect(() => {
    thread.current?.scrollTo({ top: thread.current.scrollHeight });
  }, [msgs]);
  useEffect(() => () => void (askId.current && window.notch.drop.cancelAsk(askId.current)), []);

  const send = (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    const history = msgs.filter((m) => !m.error && !m.pending).map((m) => ({ role: m.role, text: m.text }));
    const id = uid();
    askId.current = id;
    setMsgs((all) => [...all, { role: "user", text: question }, { role: "assistant", text: "", pending: true }]);
    setQ("");
    window.notch.drop.ask(session.id, id, question, history);
  };

  const meta = useMemo(
    () => `${session.files.length > 1 ? `${session.files.length} files · ` : ""}${session.pages} section${session.pages === 1 ? "" : "s"} · ${session.retrieval ? "answers from the most relevant pages" : "whole document"} · ${provider}`,
    [session, provider],
  );

  return (
    <div className="drop-chat">
      <div className="drop-chat-meta" title={session.files.join(", ")}>
        <MessageSquareText size={12} /> <b>{session.title}</b> · {meta}
      </div>
      <div className="cp-thread drop-thread" ref={thread}>
        {msgs.length === 0 && (
          <div className="drop-suggestions">
            {SUGGESTIONS.map((s) => (
              <button key={s} className="mode-chip" onClick={() => send(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        {msgs.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="cp-q">
              {m.text}
            </div>
          ) : (
            <div key={i} className={m.error ? "cp-error" : "cp-a"}>
              {m.text ? <Markdown text={m.text} /> : m.pending ? <span className="thinking"><i /><i /><i /></span> : null}
              {m.pages && m.pages.length > 0 && !m.error && <div className="drop-sources">Looked at {m.pages.length > 12 ? `${m.pages.length} pages` : `page${m.pages.length > 1 ? "s" : ""} ${m.pages.join(", ")}`}</div>}
            </div>
          ),
        )}
      </div>
      <div className="cp-input">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => window.notch.notch.focus()}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), send(q))}
          placeholder="Ask about this document… e.g. “Explain page 5”"
          autoFocus
        />
        {busy ? (
          <button className="send-btn" onClick={() => askId.current && window.notch.drop.cancelAsk(askId.current)} title="Stop">
            <Square size={12} fill="currentColor" />
          </button>
        ) : (
          <button className="send-btn" disabled={!q.trim()} onClick={() => send(q)} title="Ask">
            <ArrowUp size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
