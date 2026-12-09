import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleAlert, Inbox as InboxIcon, Loader2, Paperclip, RefreshCw, Reply, Send, ShieldCheck, Sparkles, Trash2, X } from "lucide-react";
import { CATEGORY_LABEL, IMPORTANT_AT, PRESETS, type ComposeMail, type InboxAccount, type InboxMail, type PickedFile } from "../../../shared/inbox";
import { formatSize } from "../../../shared/share";
import { PageHead, Toggle, toast } from "./ui";

/** Mailbox: connect any account with an app password (SMTP/IMAP), send with attachments, and see what matters in the inbox. */

const invoke = <T,>(ch: string, ...a: unknown[]): Promise<T> => window.notch.tool.invoke(ch, ...a);
const msg = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(e));
const DATE = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const PAGE = 40;
const MAX_LOAD = 200;

interface Draft {
  key: string;
  to: string;
  subject: string;
  body: string;
}

export function InboxPage() {
  const [accts, setAccts] = useState<InboxAccount[] | null>(null);
  const [active, setActive] = useState<string>("");
  const [adding, setAdding] = useState(false);
  const [tab, setTab] = useState<"inbox" | "compose">("inbox");
  const [draft, setDraft] = useState<Draft | undefined>();

  const reload = useCallback(async () => {
    const l = await invoke<InboxAccount[]>("inbox:accounts");
    setAccts(l);
    setActive((cur) => (l.some((a) => a.id === cur) ? cur : l[0]?.id ?? ""));
  }, []);
  useEffect(() => void reload(), [reload]);

  const acct = accts?.find((a) => a.id === active);

  return (
    <div className="page wide">
      <PageHead title="Mailbox" sub="Read your inbox, see which emails matter, and send mail with attachments. Connect with an app password." />
      {!accts ? (
        <Loader2 className="spin" size={18} />
      ) : accts.length === 0 || adding ? (
        <AddAccount
          onDone={async (id) => {
            await reload();
            setActive(id);
            setAdding(false);
          }}
          onCancel={accts.length ? () => setAdding(false) : undefined}
        />
      ) : (
        <>
          <div className="s-group" style={{ display: "flex", gap: 8, alignItems: "center", padding: 10, flexWrap: "wrap" }}>
            <select className="input" value={active} onChange={(e) => setActive(e.target.value)} aria-label="Account">
              {accts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.email}
                </option>
              ))}
            </select>
            <button className="btn sm" onClick={() => setAdding(true)}>
              + Add account
            </button>
            {acct && (
              <button
                className="btn sm"
                onClick={async () => {
                  if (!confirm(`Disconnect ${acct.email}? Its saved password is deleted from this PC.`)) return;
                  await invoke("inbox:remove", acct.id);
                  toast("Account removed");
                  void reload();
                }}
              >
                <Trash2 size={13} /> Disconnect
              </button>
            )}
            <div style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
              <button className={`btn sm ${tab === "inbox" ? "primary" : ""}`} onClick={() => setTab("inbox")}>
                <InboxIcon size={13} /> Inbox
              </button>
              <button className={`btn sm ${tab === "compose" ? "primary" : ""}`} onClick={() => setTab("compose")}>
                <Send size={13} /> Compose
              </button>
            </div>
          </div>
          {acct && tab === "inbox" && (
            <Important
              key={acct.id}
              a={acct}
              onReply={(d) => {
                setDraft(d);
                setTab("compose");
              }}
            />
          )}
          {acct && tab === "compose" && <Compose key={`${acct.id}:${draft?.key ?? ""}`} a={acct} draft={draft} />}
        </>
      )}
    </div>
  );
}

function AddAccount({ onDone, onCancel }: { onDone: (id: string) => void; onCancel?: () => void }) {
  const [preset, setPreset] = useState("gmail");
  const p = PRESETS.find((x) => x.id === preset)!;
  const [f, setF] = useState({ email: "", password: "", name: "", username: "", smtpHost: "", smtpPort: "587", imapHost: "", imapPort: "993" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const custom = preset === "custom";
      const r = await invoke<{ account: InboxAccount; warning?: string }>("inbox:add", {
        preset,
        email: f.email,
        password: f.password,
        name: f.name,
        username: f.username,
        smtp: custom ? { host: f.smtpHost.trim(), port: Number(f.smtpPort) } : undefined,
        imap: custom && f.imapHost.trim() ? { host: f.imapHost.trim(), port: Number(f.imapPort) } : undefined,
      });
      toast(r.warning ?? "Account connected", !!r.warning && !r.account.canRead);
      onDone(r.account.id);
    } catch (x) {
      setErr(msg(x));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="s-group" style={{ padding: 16, display: "grid", gap: 12 }} onSubmit={submit}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {PRESETS.map((x) => (
          <button type="button" key={x.id} className={`btn sm ${preset === x.id ? "primary" : ""}`} onClick={() => setPreset(x.id)}>
            {x.name}
          </button>
        ))}
      </div>
      <div className="notice">
        <ShieldCheck size={16} />
        <div>
          {p.help} {p.helpUrl && <a href={p.helpUrl} target="_blank" rel="noreferrer">Open the page</a>}
          <br />
          Your password is encrypted with Windows and stays on this PC. NotchAI never sees it.
        </div>
      </div>
      <label className="field">Email address<input className="input" type="email" required value={f.email} onChange={set("email")} autoComplete="off" /></label>
      <label className="field">App password<input className="input" type="password" required value={f.password} onChange={set("password")} autoComplete="new-password" /></label>
      <label className="field">Your name (shown to people you email)<input className="input" value={f.name} onChange={set("name")} /></label>
      {preset === "custom" && (
        <>
          <label className="field">Username (leave empty to use the email address)<input className="input" value={f.username} onChange={set("username")} /></label>
          <div style={{ display: "flex", gap: 8 }}>
            <label className="field" style={{ flex: 1 }}>Outgoing (SMTP) server<input className="input" required value={f.smtpHost} onChange={set("smtpHost")} placeholder="smtp.example.com" /></label>
            <label className="field" style={{ width: 90 }}>Port<input className="input" required value={f.smtpPort} onChange={set("smtpPort")} /></label>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <label className="field" style={{ flex: 1 }}>Incoming (IMAP) server, optional<input className="input" value={f.imapHost} onChange={set("imapHost")} placeholder="imap.example.com" /></label>
            <label className="field" style={{ width: 90 }}>Port<input className="input" value={f.imapPort} onChange={set("imapPort")} /></label>
          </div>
          <small>Port 465 and 993 use SSL. Port 587 uses STARTTLS. Without an IMAP server you can send but not read your inbox.</small>
        </>
      )}
      {err && (
        <div className="notice bad" role="alert">
          <CircleAlert size={16} />
          <div>{err}</div>
        </div>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn primary" disabled={busy}>
          {busy ? <Loader2 size={14} className="spin" /> : null} Connect
        </button>
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

function Important({ a, onReply }: { a: InboxAccount; onReply: (d: Draft) => void }) {
  const [mails, setMails] = useState<InboxMail[] | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [ai, setAi] = useState(false);
  const [important, setImportant] = useState(false);
  const [count, setCount] = useState(PAGE);
  const [open, setOpen] = useState<string>("");
  const [bodies, setBodies] = useState<Record<string, { text: string } | { error: string } | undefined>>({});

  const load = useCallback(
    async (force: boolean) => {
      setLoading(true);
      setErr("");
      try {
        setMails(await invoke<InboxMail[]>("inbox:fetch", a.id, ai, force, count));
      } catch (x) {
        setErr(msg(x));
      } finally {
        setLoading(false);
      }
    },
    [a.id, ai, count],
  );
  useEffect(() => {
    if (a.canRead) void load(false);
  }, [a.canRead, load]);

  const toggle = async (m: InboxMail) => {
    if (open === m.id) return setOpen("");
    setOpen(m.id);
    if (bodies[m.id]) return;
    try {
      const r = await invoke<{ text: string }>("inbox:read", m.id);
      setBodies((b) => ({ ...b, [m.id]: { text: r.text } }));
    } catch (x) {
      setBodies((b) => ({ ...b, [m.id]: { error: msg(x) } }));
    }
  };

  const reply = (m: InboxMail) => {
    const body = bodies[m.id];
    const quoted = body && "text" in body ? body.text.split("\n").map((l) => `> ${l}`).join("\n") : "";
    onReply({
      key: m.id,
      to: m.from.address,
      subject: /^\s*re\s*:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`,
      body: `\n\nOn ${DATE.format(m.date)}, ${m.from.name || m.from.address} wrote:\n${quoted}`,
    });
  };

  const list = useMemo(() => (important ? (mails ?? []).filter((m) => m.score >= IMPORTANT_AT).sort((x, y) => y.score - x.score) : (mails ?? [])), [mails, important]);
  const unread = (mails ?? []).filter((m) => m.unread).length;
  const more = !!mails && mails.length >= count && count < MAX_LOAD;

  if (!a.canRead) return <div className="notice">This account can send but its inbox isn't connected. Remove it and add it again with an incoming (IMAP) server, and make sure IMAP is switched on in your email settings.</div>;

  return (
    <section className="s-section">
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        <button className="btn sm" onClick={() => void load(true)} disabled={loading}>
          <RefreshCw size={13} className={loading ? "spin" : ""} /> Refresh
        </button>
        <div style={{ display: "flex", gap: 6 }}>
          <button className={`btn sm ${!important ? "primary" : ""}`} onClick={() => setImportant(false)}>
            All {mails ? `(${mails.length}${unread ? `, ${unread} unread` : ""})` : ""}
          </button>
          <button className={`btn sm ${important ? "primary" : ""}`} onClick={() => setImportant(true)}>
            Important {mails ? `(${mails.filter((m) => m.score >= IMPORTANT_AT).length})` : ""}
          </button>
        </div>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }} title="Sends the sender, subject and the first 200 characters of up to 24 emails to your AI provider.">
          <Toggle on={ai} onChange={setAi} /> <Sparkles size={13} /> Smarter sorting with AI
        </label>
      </div>
      <small style={{ display: "block", marginBottom: 10 }}>
        Showing your latest {mails?.length ?? PAGE} emails, each sorted on this PC by who wrote it, what it asks, and deadlines or money. {ai ? "AI is on: sender, subject and the start of each email go to your AI provider." : "Nothing leaves your PC."}
      </small>
      {err && (
        <div className="notice bad" role="alert">
          <CircleAlert size={16} />
          <div>{err}</div>
        </div>
      )}
      {loading && !mails && <Loader2 className="spin" size={18} />}
      {mails && !list.length && <div className="notice">{mails.length ? "Nothing important right now. Choose All to see every email." : "Your inbox is empty."}</div>}
      {!!list.length && (
        <div className="s-group">
          {list.map((m) => {
            const body = bodies[m.id];
            return (
              <div key={m.id} style={{ borderBottom: "1px solid var(--line, #8883)" }}>
                <button
                  type="button"
                  onClick={() => void toggle(m)}
                  aria-expanded={open === m.id}
                  style={{ all: "unset", display: "block", width: "100%", boxSizing: "border-box", padding: "10px 14px", cursor: "pointer" }}
                >
                  <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                    {m.unread && <span aria-label="Unread" style={{ width: 7, height: 7, borderRadius: 4, background: "#3b82f6", flex: "none" }} />}
                    <b style={{ fontWeight: m.unread ? 700 : 500 }}>{m.from.name || m.from.address}</b>
                    <span className="chip" style={{ fontSize: 11 }}>{CATEGORY_LABEL[m.category]}</span>
                    <span style={{ marginLeft: "auto", opacity: 0.6, fontSize: 12 }}>{DATE.format(m.date)}</span>
                  </div>
                  <div style={{ fontWeight: m.unread ? 600 : 400 }}>
                    {m.hasAttachments && <Paperclip size={12} />} {m.subject}
                  </div>
                  {open !== m.id && <div style={{ opacity: 0.65, fontSize: 12.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.snippet}</div>}
                  <div style={{ opacity: 0.7, fontSize: 12, marginTop: 3 }}>
                    {m.needsReply ? "Needs a reply · " : ""}
                    {m.reasons.join(" · ")} {m.ai ? "· AI" : ""}
                  </div>
                </button>
                {open === m.id && (
                  <div style={{ padding: "0 14px 12px" }}>
                    {!body && <Loader2 className="spin" size={16} />}
                    {body && "error" in body && (
                      <div className="notice bad" role="alert">
                        <CircleAlert size={16} />
                        <div>{body.error}</div>
                      </div>
                    )}
                    {body && "text" in body && <div style={{ whiteSpace: "pre-wrap", fontSize: 13.5, lineHeight: 1.5, maxHeight: 360, overflow: "auto", userSelect: "text" }}>{body.text}</div>}
                    <div style={{ marginTop: 8 }}>
                      <button className="btn sm" onClick={() => reply(m)}>
                        <Reply size={13} /> Reply
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {more && (
        <div style={{ marginTop: 10 }}>
          <button className="btn sm" disabled={loading} onClick={() => setCount((c) => Math.min(MAX_LOAD, c + PAGE))}>
            {loading ? <Loader2 size={13} className="spin" /> : null} Load older emails
          </button>
        </div>
      )}
    </section>
  );
}

function Compose({ a, draft }: { a: InboxAccount; draft?: Draft }) {
  const [to, setTo] = useState(draft?.to ?? "");
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState(draft?.subject ?? "");
  const [body, setBody] = useState(draft?.body ?? "");
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const pick = async () => {
    const r = await invoke<{ files: PickedFile[]; skipped: string[] }>("inbox:pick-files");
    setFiles((cur) => [...cur, ...r.files]);
    if (r.skipped.length) toast(`Not attached: ${r.skipped.join("; ")}`, true);
  };
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const mail: ComposeMail = { accountId: a.id, to, cc, subject, body, attachments: files.map((f) => f.id) };
      await invoke("inbox:send", mail);
      toast("Email sent");
      setTo("");
      setCc("");
      setSubject("");
      setBody("");
      setFiles([]);
    } catch (x) {
      setErr(msg(x));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="s-group" style={{ padding: 16, display: "grid", gap: 10 }} onSubmit={send}>
      <label className="field">To (separate with commas)<input className="input" value={to} onChange={(e) => setTo(e.target.value)} required /></label>
      <label className="field">Cc<input className="input" value={cc} onChange={(e) => setCc(e.target.value)} /></label>
      <label className="field">Subject<input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} /></label>
      <label className="field">Message<textarea className="input" rows={9} value={body} onChange={(e) => setBody(e.target.value)} /></label>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" className="btn sm" onClick={() => void pick()}>
          <Paperclip size={13} /> Attach files
        </button>
        {files.map((f) => (
          <span key={f.id} className="chip">
            {f.name} · {formatSize(f.size)}
            <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((x) => x.id !== f.id))} style={{ marginLeft: 4 }}>
              <X size={11} />
            </button>
          </span>
        ))}
      </div>
      {err && (
        <div className="notice bad" role="alert">
          <CircleAlert size={16} />
          <div>{err}</div>
        </div>
      )}
      <div>
        <button className="btn primary" disabled={busy}>
          {busy ? <Loader2 size={14} className="spin" /> : <Send size={14} />} Send from {a.email}
        </button>
      </div>
    </form>
  );
}
