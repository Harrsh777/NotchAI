import { useCallback, useEffect, useState } from "react";
import { Check, CircleAlert, Loader2, Mail as MailIcon, Paperclip, RefreshCw, Star, Trash2, TriangleAlert, Unplug } from "lucide-react";
import type { MailAccount, MailHistoryItem } from "../../../shared/share";
import { formatSize } from "../../../shared/share";
import { ConnectPanel, ProviderMark } from "../notch/MailConnect";
import { PROVIDER_LABEL, PROVIDER_SERVICE, useConnect, useMailInfo } from "../notch/mailHooks";
import { PageHead, Tile, toast } from "./ui";

/** Email: connected accounts (any number, one default) and the lightweight "Sent through NotchAI" record. */

const DATE = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function MailPage() {
  const { info, error, loading, reload } = useMailInfo();
  const [history, setHistory] = useState<MailHistoryItem[] | null>(null);
  const [histError, setHistError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | "history" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const loadHistory = useCallback(async () => {
    const r = await window.notch.mail.history();
    if (r.ok) {
      setHistory(r.value);
      setHistError(null);
    } else setHistError(r.error);
  }, []);
  useEffect(() => void loadHistory(), [loadHistory]);
  useEffect(() => {
    const f = () => (void reload(), void loadHistory());
    window.addEventListener("focus", f);
    return () => window.removeEventListener("focus", f);
  }, [reload, loadHistory]);

  const reconnect = useConnect(async () => {
    await reload();
    toast("Account connected");
    setAdding(false);
  });

  const act = async (id: string, fn: () => Promise<{ ok: true; value: unknown } | { ok: false; error: string }>, ok: string) => {
    setBusy(id);
    const r = await fn();
    setBusy(null);
    setConfirm(null);
    if (!r.ok) return void toast(r.error, true);
    toast(ok);
    await reload();
  };

  const accounts = info?.accounts ?? [];

  return (
    <div className="page wide">
      <PageHead title="Email" sub="Send files and messages from your own Gmail or Outlook, straight from the notch.">
        <button className="btn sm" onClick={() => (void reload(), void loadHistory())} disabled={loading} aria-label="Refresh">
          <RefreshCw size={13} className={loading ? "spin" : ""} /> Refresh
        </button>
      </PageHead>

      {error && (
        <div className="notice bad" role="alert">
          <CircleAlert size={16} />
          <div>{error}</div>
        </div>
      )}

      <section className="s-section">
        <h2 className="s-section-title">
          <Tile tone="blue" size={20}>
            <MailIcon size={13} />
          </Tile>
          Connected accounts
        </h2>
        {info && accounts.length > 0 && (
          <div className="s-group ml-accts">
            {accounts.map((a) => (
              <AccountRow
                key={a.id}
                a={a}
                busy={busy === a.id}
                confirming={confirm === a.id}
                onConfirm={() => setConfirm(a.id)}
                onCancel={() => setConfirm(null)}
                onDefault={() => void act(a.id, () => window.notch.mail.setDefault(a.id), "Default account updated")}
                onDisconnect={() => void act(a.id, () => window.notch.mail.disconnect(a.id), "Account disconnected")}
                onReconnect={() => void reconnect.connect(a.provider)}
                reconnecting={reconnect.state.phase === "waiting" && reconnect.state.provider === a.provider}
              />
            ))}
          </div>
        )}
        {info && accounts.length === 0 && <div className="notice">No email accounts connected yet. Connect one below, then drop a file on the notch and choose <b>Send email</b>.</div>}
        {info && (accounts.length === 0 || adding) ? (
          <div className="ml-addbox">
            <ConnectPanel info={info} onConnected={() => (void reload(), setAdding(false), toast("Account connected"))} heading={accounts.length === 0} />
          </div>
        ) : (
          info &&
          accounts.length < (info.limits.maxAccounts ?? 5) && (
            <button className="btn sm" style={{ marginTop: 10 }} onClick={() => setAdding(true)}>
              + Add another account
            </button>
          )
        )}
        {reconnect.state.phase === "error" && (
          <div className="notice bad" role="alert" style={{ marginTop: 10 }}>
            <CircleAlert size={16} />
            <div>{reconnect.state.error}</div>
          </div>
        )}
      </section>

      <section className="s-section">
        <div className="sl-sec-head">
          <h2 className="s-section-title">
            <Tile tone="green" size={20}>
              <Check size={13} />
            </Tile>
            Sent through NotchAI
          </h2>
          {history && history.length > 0 &&
            (confirm === "history" ? (
              <span className="row">
                <span className="muted">Clear this list?</span>
                <button className="btn sm" onClick={() => setConfirm(null)}>
                  Cancel
                </button>
                <button className="btn sm danger" onClick={() => void window.notch.mail.clearHistory().then((r) => (r.ok ? (setHistory([]), setConfirm(null), toast("History cleared")) : toast(r.error, true)))}>
                  Clear
                </button>
              </span>
            ) : (
              <button className="btn sm ghost" onClick={() => setConfirm("history")}>
                <Trash2 size={12} /> Clear
              </button>
            ))}
        </div>
        {histError && (
          <div className="notice bad">
            <CircleAlert size={16} />
            <div>{histError}</div>
          </div>
        )}
        {history && history.length === 0 && !histError && <div className="notice">Nothing sent yet. Emails you send from the notch appear here.</div>}
        {history && history.length > 0 && (
          <div className="s-group ml-hist">
            {history.map((h) => (
              <div key={h.id} className="ml-hrow">
                <ProviderMark provider={h.provider} size={16} />
                <div className="ml-hmain">
                  <div className="ml-hsub">
                    <span className="ml-hsubject">{h.subject || "(no subject)"}</span>
                    {h.status === "submitted" ? (
                      <span className="sl-badge ok" title="The provider accepted the message. Delivery to the recipient can't be confirmed.">
                        Accepted by {PROVIDER_SERVICE[h.provider]}
                      </span>
                    ) : (
                      <span className="sl-badge bad" title={h.error ?? undefined}>
                        <TriangleAlert size={10} /> Failed
                      </span>
                    )}
                  </div>
                  <div className="ml-hmeta">
                    To {h.to.join(", ")}
                    {h.recipientCount > h.to.length ? ` +${h.recipientCount - h.to.length}` : ""} · from {h.from} · {DATE.format(h.at)}
                  </div>
                  {h.attachments.length > 0 && (
                    <div className="ml-hmeta">
                      <Paperclip size={10} /> {h.attachments.map((a) => `${a.name} (${formatSize(a.size)})`).join(", ")}
                    </div>
                  )}
                  {h.status === "failed" && h.error && <div className="ml-hmeta bad">{h.error}</div>}
                  {h.providerMessageId && <div className="ml-hmeta faint">Message ID {h.providerMessageId}</div>}
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="bill-note">Only the recipients, subject, date and attachment names are kept (for 180 days), visible only to you. Message text and attachments are never stored, and attachments are deleted from temporary storage right after sending.</p>
      </section>
    </div>
  );
}

function AccountRow({
  a, busy, confirming, onConfirm, onCancel, onDefault, onDisconnect, onReconnect, reconnecting,
}: {
  a: MailAccount; busy: boolean; confirming: boolean; onConfirm(): void; onCancel(): void; onDefault(): void; onDisconnect(): void; onReconnect(): void; reconnecting: boolean;
}) {
  return (
    <div className="ml-acct">
      <ProviderMark provider={a.provider} size={20} />
      <div className="ml-acct-main">
        <div className="ml-acct-email">
          {a.email}
          {a.isDefault && (
            <span className="sl-badge ok">
              <Star size={10} /> Default
            </span>
          )}
          {a.status === "reauth" && <span className="sl-badge warn">Reconnect needed</span>}
        </div>
        <div className="ml-acct-sub">
          {PROVIDER_LABEL[a.provider]} · {a.lastUsedAt ? `last used ${DATE.format(a.lastUsedAt)}` : "not used yet"} · can only send email
        </div>
      </div>
      {confirming ? (
        <span className="row">
          <span className="muted">Disconnect?</span>
          <button className="btn sm" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn sm danger" onClick={onDisconnect} disabled={busy}>
            {busy ? <Loader2 size={12} className="spin" /> : <Unplug size={12} />} Disconnect
          </button>
        </span>
      ) : (
        <span className="row">
          {a.status === "reauth" && (
            <button className="btn sm primary" onClick={onReconnect} disabled={reconnecting}>
              {reconnecting ? <Loader2 size={12} className="spin" /> : null} Reconnect
            </button>
          )}
          {!a.isDefault && a.status === "ok" && (
            <button className="btn sm" onClick={onDefault} disabled={busy}>
              Make default
            </button>
          )}
          <button className="btn sm ghost" onClick={onConfirm} disabled={busy}>
            <Unplug size={12} /> Disconnect
          </button>
        </span>
      )}
    </div>
  );
}
