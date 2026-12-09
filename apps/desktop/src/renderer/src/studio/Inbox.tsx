import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleAlert, Inbox as InboxIcon, Loader2, Paperclip, RefreshCw, Send, ShieldCheck, Sparkles, Trash2, X } from "lucide-react";
import { CATEGORY_LABEL, IMPORTANT_AT, PRESETS, type ComposeMail, type InboxAccount, type InboxMail, type PickedFile } from "../../../shared/inbox";
import { formatSize } from "../../../shared/share";
import { PageHead, Toggle, toast } from "./ui";

/** Mailbox: connect any account with an app password (SMTP/IMAP), send with attachments, and see what matters in the inbox. */

const invoke = <T,>(ch: string, ...a: unknown[]): Promise<T> => window.notch.tool.invoke(ch, ...a);
const msg = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(e));
const DATE = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function InboxPage() {
  const [accts, setAccts] = useState<InboxAccount[] | null>(null);
  const [active, setActive] = useState<string>("");
  const [adding, setAdding] = useState(false);
  const [tab, setTab] = useState<"inbox" | "compose">("inbox");

  const reload = useCallback(async () => {
    const l = await invoke<InboxAccount[]>("inbox:accounts");
    setAccts(l);
    setActive((cur) => (l.some((a) => a.id === cur) ? cur : l[0]?.id ?? ""));
  }, []);
  useEffect(() => void reload(), [reload]);

  const acct = accts?.find((a) => a.id === active);

  return (
    <div className="page wide">
      <PageHead title="Mailbox" sub="Connect your email with an app password. Send mail with attachments, and see the emails that matter." />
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
                <InboxIcon size={13} /> Important
              </button>
              <button className={`btn sm ${tab === "compose" ? "primary" : ""}`} onClick={() => setTab("compose")}>
                <Send size={13} /> Compose
              </button>
            </div>
          </div>
          {acct && tab === "inbox" && <Important key={acct.id} a={acct} />}
          {acct && tab === "compose" && <Compose key={acct.id} a={acct} />}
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

function Important({ a }: { a: InboxAccount }) {
  const [mails, setMails] = useState<InboxMail[] | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [ai, setAi] = useState(false);
  const [all, setAll] = useState(false);

  const load = useCallback(
    async (force: boolean) => {
      setLoading(true);
      setErr("");
      try {
        setMails(await invoke<InboxMail[]>("inbox:fetch", a.id, ai, force));
      } catch (x) {
        setErr(msg(x));
      } finally {
        setLoading(false);
      }
    },
    [a.id, ai],
  );
  useEffect(() => {
    if (a.canRead) void load(false);
  }, [a.canRead, load]);

  const groups = useMemo(() => {
    const list = (mails ?? []).filter((m) => all || m.score >= IMPORTANT_AT).sort((x, y) => y.score - x.score);
    const g = new Map<string, InboxMail[]>();
    for (const m of list) g.set(m.category, [...(g.get(m.category) ?? []), m]);
    return [...g.entries()];
  }, [mails, all]);

  if (!a.canRead) return <div className="notice">This account can send but its inbox isn't connected. Remove it and add it again with an incoming (IMAP) server, and make sure IMAP is switched on in your email settings.</div>;

  return (
    <section className="s-section">
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        <button className="btn sm" onClick={() => void load(true)} disabled={loading}>
          <RefreshCw size={13} className={loading ? "spin" : ""} /> Refresh
        </button>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <Toggle on={all} onChange={setAll} /> Show all {mails ? `(${mails.length})` : ""}
        </label>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }} title="Sends the sender, subject and the first 200 characters of up to 24 emails to your AI provider.">
          <Toggle on={ai} onChange={setAi} /> <Sparkles size={13} /> Smarter sorting with AI
        </label>
      </div>
      <small style={{ display: "block", marginBottom: 10 }}>
        Emails are sorted on this PC by who wrote them, what they ask, and deadlines or money. {ai ? "AI is on: sender, subject and the start of each email go to your AI provider." : "Nothing leaves your PC."}
      </small>
      {err && (
        <div className="notice bad" role="alert">
          <CircleAlert size={16} />
          <div>{err}</div>
        </div>
      )}
      {loading && !mails && <Loader2 className="spin" size={18} />}
      {mails && !groups.length && <div className="notice">Nothing important right now. {mails.length ? "Turn on Show all to see the rest." : "Your inbox is empty."}</div>}
      {groups.map(([cat, list]) => (
        <div key={cat} style={{ marginBottom: 14 }}>
          <h3 className="s-section-title">{CATEGORY_LABEL[cat as keyof typeof CATEGORY_LABEL]} <small>({list.length})</small></h3>
          <div className="s-group">
            {list.map((m) => (
              <div key={m.id} style={{ padding: "10px 14px", borderBottom: "1px solid var(--line, #8883)" }}>
                <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                  <b style={{ fontWeight: m.unread ? 700 : 500 }}>{m.from.name || m.from.address}</b>
                  <span style={{ marginLeft: "auto", opacity: 0.6, fontSize: 12 }}>{DATE.format(m.date)}</span>
                </div>
                <div style={{ fontWeight: m.unread ? 600 : 400 }}>
                  {m.hasAttachments && <Paperclip size={12} />} {m.subject}
                </div>
                <div style={{ opacity: 0.65, fontSize: 12.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.snippet}</div>
                <div style={{ opacity: 0.7, fontSize: 12, marginTop: 3 }}>
                  {m.needsReply ? "Needs a reply · " : ""}
                  {m.reasons.join(" · ")} {m.ai ? "· AI" : ""}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}

function Compose({ a }: { a: InboxAccount }) {
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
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
