import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, CircleAlert, Cloud, FilePlus2, FileText, History, Link2, Loader2, Paperclip, Send, ShieldAlert, Sparkles, Square, TriangleAlert, X } from "lucide-react";
import { TRANSLATE_LANGUAGES, type DropFile } from "../../../shared/drop";
import {
  attachmentRisk, formatSize, newRequestId, parseAddresses, suggestSubject,
  type MailAccount, type MailAssistAction, type MailErrorCode, type MailInfo, type MailOutcome, type MailSendProgress,
} from "../../../shared/share";
import { ConnectPanel, ProviderMark } from "./MailConnect";
import { PROVIDER_LABEL, PROVIDER_SERVICE, useConnect, useMailInfo } from "./mailHooks";
import { expiryLabel, useShareJob } from "./shareHooks";
import { useNotch } from "./context";

/**
 * NotchMail: a compact composer. Pick the account, type who it's for, press Send. Attachments are the dropped files
 * (more can be dragged in). Nothing is sent without the Send button, and "sent" is only shown once the provider
 * (Gmail / Microsoft) has accepted the message.
 */

const focusNotch = () => void window.notch.notch.focus();

interface Field {
  list: string[];
  draft: string;
}
const EMPTY: Field = { list: [], draft: "" };

/** Folds the half-typed text into the list; reports what couldn't be understood. */
function settle(f: Field) {
  const { valid, invalid } = parseAddresses(f.draft);
  return { list: [...new Set([...f.list, ...valid])], invalid };
}

function AddressField({ label, field, onChange, autoFocus, id }: { label: string; field: Field; onChange(f: Field): void; autoFocus?: boolean; id: string }) {
  const { invalid } = parseAddresses(field.draft);
  const commit = () => {
    const { valid, invalid: bad } = parseAddresses(field.draft);
    if (valid.length || !field.draft.trim()) onChange({ list: [...new Set([...field.list, ...valid])], draft: bad.join(" ") });
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "," || e.key === ";" || (e.key === " " && field.draft.trim())) {
      if (field.draft.trim()) {
        e.preventDefault();
        commit();
      }
    } else if (e.key === "Backspace" && !field.draft && field.list.length) onChange({ list: field.list.slice(0, -1), draft: "" });
  };
  return (
    <div className="ml-row">
      <label htmlFor={id}>{label}</label>
      <div className={`ml-chips ${invalid.length ? "bad" : ""}`}>
        {field.list.map((a) => (
          <span key={a} className="ml-chip">
            {a}
            <button aria-label={`Remove ${a}`} onClick={() => onChange({ ...field, list: field.list.filter((x) => x !== a) })}>
              <X size={10} />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={field.draft}
          onChange={(e) => onChange({ ...field, draft: e.target.value })}
          onKeyDown={onKey}
          onBlur={commit}
          onPaste={(e) => {
            const t = e.clipboardData.getData("text");
            if (/[\s,;]/.test(t.trim())) {
              e.preventDefault();
              const { valid, invalid: bad } = parseAddresses(`${field.draft} ${t}`);
              onChange({ list: [...new Set([...field.list, ...valid])], draft: bad.join(" ") });
            }
          }}
          onFocus={focusNotch}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          placeholder={field.list.length ? "" : "name@example.com"}
          aria-invalid={invalid.length > 0}
          aria-describedby={invalid.length ? `${id}-err` : undefined}
        />
      </div>
      {invalid.length > 0 && (
        <span id={`${id}-err`} className="ml-err" role="alert">
          “{invalid[0].slice(0, 40)}” isn't a valid email address
        </span>
      )}
    </div>
  );
}

type Stage =
  | { name: "compose" }
  | { name: "sending"; jobId: string | null; progress: MailSendProgress | null }
  | { name: "sent"; outcome: Extract<MailOutcome, { ok: true }> }
  | { name: "failed"; code: MailErrorCode; error: string };

export function MailView({
  files, text, setFiles, onAddFiles, linkToInsert, onDone,
}: {
  files: DropFile[];
  text: string | null;
  setFiles(f: DropFile[]): void;
  onAddFiles(list: File[]): void;
  /** A NotchShare link to put in the message (from "Send by email" on a new link). */
  linkToInsert?: { url: string; name: string } | null;
  onDone(): void;
}) {
  const { flash, settings } = useNotch();
  const { info, error: infoError, loading, reload } = useMailInfo();
  const [accountId, setAccountId] = useState("");
  const [to, setTo] = useState<Field>(EMPTY);
  const [cc, setCc] = useState<Field>(EMPTY);
  const [bcc, setBcc] = useState<Field>(EMPTY);
  const [showCc, setShowCc] = useState(false);
  const attachments = files.filter((f) => !f.issue);
  const [subject, setSubject] = useState(() => (text !== null ? suggestSubject([text.trim().split(/\s+/).slice(0, 6).join(" ")]) : suggestSubject(attachments.map((f) => f.name))));
  const [body, setBody] = useState(() => {
    if (text !== null) return text;
    if (linkToInsert) return `Hi,\n\nHere is the link to ${linkToInsert.name}:\n${linkToInsert.url}\n\nBest regards,`;
    return attachments.length ? `Hi,\n\nPlease find the attached ${attachments.length === 1 ? "file" : "files"}.\n\nBest regards,` : "";
  });
  const [html, setHtml] = useState(false);
  const [stage, setStage] = useState<Stage>({ name: "compose" });
  const requestId = useRef(newRequestId());
  const jobRef = useRef<string | null>(null);
  const [provider, setProvider] = useState("NotchAI");
  const [lang, setLang] = useState(settings.drop.translateTo || "English");
  const [assist, setAssist] = useState<{ action: MailAssistAction; id: string } | null>(null);
  const [undo, setUndo] = useState<{ subject: string; body: string } | null>(null);
  const [assistError, setAssistError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const linked = useShareJob();

  useEffect(() => void window.notch.drop.provider().then(setProvider), [settings.ai.provider]);

  // Pick the default account once accounts are known.
  useEffect(() => {
    if (!info) return;
    setAccountId((cur) => (info.accounts.some((a) => a.id === cur) ? cur : (info.accounts.find((a) => a.isDefault) ?? info.accounts[0])?.id ?? ""));
  }, [info]);

  const account: MailAccount | undefined = info?.accounts.find((a) => a.id === accountId);
  const limit = account ? info!.limits[account.provider] : 0;
  const total = attachments.reduce((n, f) => n + f.size, 0);
  const risks = attachments.map((f) => ({ f, risk: attachmentRisk(f.name) })).filter((x) => x.risk);
  const blocked = risks.filter((x) => x.risk!.level === "blocked");
  const tooBig = !!account && attachments.length > 0 && (total > limit || attachments.some((f) => f.size > info!.limits.perFile));
  const toLink = useMemo(() => {
    if (!tooBig) return [];
    // Move the biggest files to a link until what's left fits.
    const sorted = [...attachments].sort((a, b) => b.size - a.size);
    const picked: DropFile[] = [];
    let rest = total;
    for (const f of sorted) {
      if (rest <= limit && f.size <= info!.limits.perFile) break;
      picked.push(f);
      rest -= f.size;
    }
    return picked;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tooBig, attachments.map((f) => f.id + f.size).join(), limit]);

  // Result of "send a NotchShare link instead".
  useEffect(() => {
    if (linked.job.phase !== "done") return;
    const out = linked.job.outcome;
    if (!out.ok) return;
    const names = toLink.map((f) => f.name);
    const label = names.length === 1 ? names[0] : `${names.length} files`;
    setBody((b) => `${b.trimEnd()}${b.trim() ? "\n\n" : ""}Download ${label}: ${out.url}\n(${expiryLabel(out.share.expiresAt).toLowerCase()})`);
    setFiles(files.filter((f) => !toLink.some((t) => t.id === f.id)));
    flash("Link added to your message. Review it, then press Send.", "ok", 3500);
    linked.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked.job]);

  // Send progress and result.
  useEffect(() => {
    const offP = window.notch.mail.onProgress((p) => {
      if (p.jobId === jobRef.current) setStage((s) => (s.name === "sending" ? { ...s, progress: p } : s));
    });
    const offR = window.notch.mail.onResult((r) => {
      if (r.jobId !== jobRef.current) return;
      jobRef.current = null;
      setStage(r.outcome.ok ? { name: "sent", outcome: r.outcome } : { name: "failed", code: r.outcome.code, error: r.outcome.error });
    });
    return () => {
      offP();
      offR();
      // Leaving the screen never cancels a send that is already under way: it would leave you unsure whether it went.
    };
  }, []);

  const reconnect = useConnect(async () => {
    await reload();
    setStage({ name: "compose" });
    flash("Account reconnected", "ok");
  });

  const toSet = settle(to);
  const ccSet = settle(cc);
  const bccSet = settle(bcc);
  const pendingBad = [...parseAddresses(to.draft).invalid, ...parseAddresses(cc.draft).invalid, ...parseAddresses(bcc.draft).invalid];
  const recipients = toSet.list.length + ccSet.list.length + bccSet.list.length;
  const ready = !!account && account.status === "ok" && toSet.list.length > 0 && pendingBad.length === 0 && !tooBig && blocked.length === 0 && recipients <= (info?.limits.maxRecipients ?? 50) && (!!subject.trim() || !!body.trim() || attachments.length > 0);

  const send = useCallback(async () => {
    if (!ready || !account) return;
    setStage({ name: "sending", jobId: null, progress: { stage: "sending", text: "Sending…" } });
    const { jobId } = await window.notch.mail.send({
      accountId: account.id, to: toSet.list, cc: ccSet.list, bcc: bccSet.list, subject: subject.trim(), text: body, format: html ? "html" : "text", fileIds: attachments.map((f) => f.id), requestId: requestId.current,
    });
    jobRef.current = jobId;
    setStage((s) => (s.name === "sending" ? { ...s, jobId } : s));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, account, to, cc, bcc, subject, body, html, files]);

  const runAssist = async (action: MailAssistAction) => {
    if (assist) return;
    const id = `a${Date.now()}`;
    setAssist({ action, id });
    setAssistError(null);
    const r = await window.notch.mail.assist({ assistId: id, action, draft: { subject, body }, fileIds: attachments.map((f) => f.id), language: lang, note: action === "compose" ? body : undefined });
    setAssist(null);
    if (!r.ok) return void (r.error !== "Cancelled." && setAssistError(r.error));
    setUndo({ subject, body });
    if (r.draft.subject) setSubject(r.draft.subject);
    setBody(r.draft.body);
  };

  const changeAccount = (id: string) => {
    setAccountId(id);
    void window.notch.mail.setDefault(id);
  };

  // ---------- states ----------

  if (loading && !info) return <div className="drop-loading"><Loader2 size={18} className="spin" /> Loading your accounts…</div>;
  if (infoError && !info) {
    return (
      <div className="drop-failed">
        <CircleAlert size={18} />
        <div className="drop-failed-msg">{infoError}</div>
        <div className="drop-run-row">
          <span className="camera-gap" />
          <button className="drop-run" onClick={() => void reload()}>
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (info && info.accounts.length === 0) return <ConnectPanel info={info} onConnected={() => void reload()} />;

  if (stage.name === "sending") {
    return (
      <div className="drop-running ml-sending">
        <div className="drop-running-head">
          <Loader2 size={16} className="spin accent" />
          <span className="drop-running-title">Sending…</span>
          {stage.progress?.percent !== undefined && <span className="drop-pct">{stage.progress.percent}%</span>}
        </div>
        <div className={`drop-progress ${stage.progress?.percent === undefined ? "indeterminate" : ""}`}>
          <i style={stage.progress?.percent !== undefined ? { width: `${stage.progress.percent}%` } : undefined} />
        </div>
        <div className="drop-stage">{stage.progress?.text ?? "Sending…"}</div>
        <button className="pill drop-cancel" onClick={() => jobRef.current && window.notch.mail.cancel(jobRef.current)}>
          <Square size={11} fill="currentColor" />
          <span className="pill-label">Cancel</span>
        </button>
      </div>
    );
  }

  if (stage.name === "sent") {
    const o = stage.outcome;
    return (
      <div className="ml-result">
        <motion.span className="drop-check big" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 480, damping: 20 }}>
          <Check size={20} strokeWidth={3} />
        </motion.span>
        <div className="ml-result-title">{o.duplicate ? "This email was already sent" : "Email sent"}</div>
        <div className="ml-result-sub">
          Accepted by {PROVIDER_SERVICE[o.provider]} for delivery from <b>{o.from}</b>.
        </div>
        <div className="ml-result-note">“Sent” means {PROVIDER_LABEL[o.provider]} took the message. It can't confirm that the other mailbox received it, so check your Sent folder for bounces.</div>
        <div className="drop-run-row">
          <button className="pill" onClick={() => void window.notch.studio.open("mail")}>
            <History size={13} className="accent" />
            <span className="pill-label">Sent through NotchAI</span>
          </button>
          <span className="camera-gap" />
          <button className="drop-run" onClick={onDone}>
            Done
          </button>
        </div>
      </div>
    );
  }

  const failed = stage.name === "failed" ? stage : null;
  const FAIL_TITLE: Partial<Record<MailErrorCode, string>> = {
    auth_expired: "Authentication expired",
    attachment_too_large: "Attachment too large",
    invalid_recipient: "Invalid recipient",
    permission_denied: "Permission needed",
    rate_limited: "Sending limit reached",
    offline: "Can't reach NotchAI",
  };

  return (
    <div className="ml" onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && (e.preventDefault(), void send())}>
      <AnimatePresence>
        {failed && (
          <motion.div className="ml-fail" role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
            <TriangleAlert size={15} />
            <div className="ml-fail-text">
              <b>{FAIL_TITLE[failed.code] ?? "Failed to send"}</b>
              <span>{failed.error}</span>
            </div>
            {(failed.code === "auth_expired" || failed.code === "permission_denied") && account && (
              <button className="mode-chip" onClick={() => void reconnect.connect(account.provider)} disabled={reconnect.state.phase === "waiting"}>
                {reconnect.state.phase === "waiting" ? "Waiting for browser…" : `Reconnect ${PROVIDER_LABEL[account.provider]}`}
              </button>
            )}
            <button className="icon-btn" aria-label="Dismiss" onClick={() => setStage({ name: "compose" })}>
              <X size={13} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="ml-row">
        <label htmlFor="ml-from">From</label>
        <div className="ml-from">
          {account && <ProviderMark provider={account.provider} size={15} />}
          <select id="ml-from" value={accountId} onChange={(e) => changeAccount(e.target.value)} onFocus={focusNotch} aria-label="Send from">
            {info!.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.email}
                {a.status === "reauth" ? " (reconnect needed)" : a.isDefault ? " (default)" : ""}
              </option>
            ))}
          </select>
        </div>
      </div>
      {account?.status === "reauth" && (
        <div className="ml-note warn">
          <ShieldAlert size={13} /> {account.email} needs to be reconnected.
          <button className="link-btn" onClick={() => void reconnect.connect(account.provider)}>
            Reconnect
          </button>
        </div>
      )}

      <AddressField id="ml-to" label="To" field={to} onChange={setTo} autoFocus />
      {!showCc ? (
        <button className="ml-ccbtn" onClick={() => setShowCc(true)}>
          Cc / Bcc
        </button>
      ) : (
        <>
          <AddressField id="ml-cc" label="Cc" field={cc} onChange={setCc} />
          <AddressField id="ml-bcc" label="Bcc" field={bcc} onChange={setBcc} />
        </>
      )}

      <div className="ml-row">
        <label htmlFor="ml-subject">Subject</label>
        <input id="ml-subject" className="ml-input" value={subject} onChange={(e) => setSubject(e.target.value)} onFocus={focusNotch} maxLength={300} placeholder="Subject" />
      </div>
      <textarea className="ml-body" value={body} onChange={(e) => setBody(e.target.value)} onFocus={focusNotch} rows={5} placeholder="Write your message…" aria-label="Message" maxLength={200_000} />

      <div className="ml-ai" role="toolbar" aria-label="AI writing assistant">
        <button className="ml-ai-main" onClick={() => void runAssist("compose")} disabled={!!assist} title={`Uses ${provider}: your file names and message are sent to write a draft`}>
          {assist?.action === "compose" ? <Loader2 size={12} className="spin" /> : <Sparkles size={12} />} Write with AI
        </button>
        {(["professional", "shorter", "friendlier", "grammar"] as const).map((a) => (
          <button key={a} className="mode-chip" onClick={() => void runAssist(a)} disabled={!!assist || !body.trim()}>
            {assist?.action === a && <Loader2 size={10} className="spin" />}
            {a === "professional" ? "Professional" : a === "shorter" ? "Shorter" : a === "friendlier" ? "Friendlier" : "Fix grammar"}
          </button>
        ))}
        <span className="ml-translate">
          <button className="mode-chip" onClick={() => void runAssist("translate")} disabled={!!assist || !body.trim()}>
            {assist?.action === "translate" && <Loader2 size={10} className="spin" />}Translate
          </button>
          <select value={lang} onChange={(e) => setLang(e.target.value)} onFocus={focusNotch} aria-label="Translate to">
            {TRANSLATE_LANGUAGES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </span>
        {assist && (
          <button className="link-btn" onClick={() => window.notch.mail.cancel(assist.id)}>
            Stop
          </button>
        )}
        {undo && !assist && (
          <button className="link-btn" onClick={() => (setSubject(undo.subject), setBody(undo.body), setUndo(null))}>
            Undo AI change
          </button>
        )}
      </div>
      {assistError && (
        <div className="ml-note warn" role="alert">
          <CircleAlert size={13} /> {assistError}
        </div>
      )}

      <div className="ml-att">
        <div className="ml-att-head">
          <Paperclip size={12} />
          {attachments.length ? (
            <span>
              {attachments.length} attachment{attachments.length === 1 ? "" : "s"} · {formatSize(total)}
              {account && attachments.length > 0 && <span className={tooBig ? "over" : ""}> of {formatSize(limit)}</span>}
            </span>
          ) : (
            <span>No attachments. Drag files here to add them.</span>
          )}
          <span className="camera-gap" />
          <button className="mode-chip" onClick={() => picker.current?.click()}>
            <FilePlus2 size={11} /> Add files
          </button>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              const list = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (list.length) onAddFiles(list);
            }}
          />
        </div>
        {attachments.length > 0 && (
          <ul className="ml-files">
            {attachments.map((f) => {
              const risk = attachmentRisk(f.name);
              return (
                <li key={f.id} className={risk?.level === "blocked" ? "blocked" : ""}>
                  <FileText size={14} />
                  <span className="ml-file-name" title={f.name}>
                    {f.name}
                  </span>
                  <span className="ml-file-meta">
                    {f.format} · {formatSize(f.size)}
                  </span>
                  {risk && (
                    <span className={`ml-risk ${risk.level}`} title={risk.text}>
                      <ShieldAlert size={12} /> {risk.level === "blocked" ? "Blocked" : "May be flagged"}
                    </span>
                  )}
                  <button className="icon-btn" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((x) => x.id !== f.id))}>
                    <X size={12} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {files.filter((f) => f.issue).length > 0 && (
          <div className="ml-note warn">
            <CircleAlert size={13} /> {files.filter((f) => f.issue).length} file(s) couldn't be read and aren't attached.
          </div>
        )}
        {blocked.length > 0 && (
          <div className="ml-note warn" role="alert">
            <ShieldAlert size={13} /> {blocked[0].risk!.text} Remove “{blocked[0].f.name}” to send. (You can share it as a link instead.)
          </div>
        )}
        {tooBig && (
          <div className="ml-big" role="alert">
            <div className="ml-big-title">
              <TriangleAlert size={14} /> The attachments are too large to send directly
            </div>
            <div className="ml-big-text">
              {account ? PROVIDER_SERVICE[account.provider] : "Your provider"} allows up to {formatSize(limit)}. Would you like to create a secure NotchShare link for {toLink.length === 1 ? <b>{toLink[0].name}</b> : <b>{toLink.length} files</b>} and add it to your email? You'll see the email before it's sent.
            </div>
            {linked.job.phase === "running" ? (
              <div className="ml-big-run">
                <Loader2 size={13} className="spin accent" /> {linked.job.progress?.text ?? "Starting…"}
                {linked.job.progress?.percent !== undefined && ` ${linked.job.progress.percent}%`}
                <button className="link-btn" onClick={linked.cancel}>
                  Cancel
                </button>
              </div>
            ) : (
              <div className="ml-big-actions">
                <button className="drop-run sm" onClick={() => void linked.start({ fileIds: toLink.map((f) => f.id), name: toLink.length > 1 ? "Shared files" : undefined, options: { allowDownload: true, expires: "7d" } })}>
                  <Link2 size={12} style={{ marginRight: 6, verticalAlign: -2 }} />
                  Create link instead
                </button>
                <span className="sh-hint">
                  <Cloud size={11} /> Uploads to NotchAI's private storage · expires in 7 days
                </span>
              </div>
            )}
            {linked.job.phase === "done" && !linked.job.outcome.ok && <div className="ml-err">{linked.job.outcome.error}</div>}
          </div>
        )}
      </div>

      <div className="ml-foot">
        <label className="ml-fmt" title="Sends a formatted version too, with links you can click">
          <input type="checkbox" checked={html} onChange={(e) => setHtml(e.target.checked)} /> Send as HTML
        </label>
        <span className="sh-hint grow">AI text is only a suggestion. Nothing is sent until you press Send.</span>
        <button className="drop-run" onClick={() => void send()} disabled={!ready} title={ready ? "Send (Ctrl+Enter)" : undefined}>
          <Send size={13} style={{ marginRight: 6, verticalAlign: -2 }} />
          {failed ? "Try again" : "Send"}
        </button>
      </div>
      {account && recipients > 0 && <div className="ml-sum">Sending from {account.email} to {recipients} recipient{recipients === 1 ? "" : "s"}.</div>}
    </div>
  );
}

