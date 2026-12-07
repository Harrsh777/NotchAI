import { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, KeyRound, Lock, RefreshCw, XCircle } from "lucide-react";
import { PROVIDERS, type KeyStatusMap, type ProviderId, type ProviderModel, type Settings } from "../../../shared/types";

/** Choose the AI behind Luma: the included NotchAI service, or your own key for Claude, OpenAI, Gemini or any OpenAI-compatible server. */
export function ProviderSettings({ settings }: { settings: Settings }) {
  const ai = settings.ai;
  const [selected, setSelected] = useState<ProviderId>(ai.provider);
  const [keys, setKeys] = useState<KeyStatusMap>({});
  const [models, setModels] = useState<Partial<Record<ProviderId, ProviderModel[]>>>({});
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const info = PROVIDERS.find((p) => p.id === selected)!;
  const status = keys[selected];
  const connected = selected === "notchai" || !!status?.set || (info.keyOptional && !!models[selected]?.length);
  const update = window.notch.store.updateSettings;

  const refreshKeys = () => window.notch.ai.keyStatus().then(setKeys);
  useEffect(() => {
    void refreshKeys();
  }, []);

  // Load the model list for a provider that's already connected.
  useEffect(() => {
    setDraft("");
    setMessage(null);
    if (selected === "notchai" || models[selected]) return;
    if (!keys[selected]?.set && !info.keyOptional) return;
    void window.notch.ai.models(selected).then((r) => {
      if (r.ok) setModels((m) => ({ ...m, [selected]: r.models ?? [] }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, keys]);

  const choose = (id: ProviderId) => {
    setSelected(id);
    // Switch right away when the provider is ready to use; otherwise wait until it's connected.
    if (id === "notchai" || keys[id]?.set) void update({ ai: { provider: id } });
  };

  const connect = async () => {
    setBusy(true);
    setMessage(null);
    const r = await window.notch.ai.connect(selected, draft);
    setBusy(false);
    if (!r.ok) {
      setMessage({ ok: false, text: r.error ?? "Couldn't connect." });
      return;
    }
    setDraft("");
    setModels((m) => ({ ...m, [selected]: r.models ?? [] }));
    await refreshKeys();
    await update({ ai: { provider: selected } });
    setMessage({ ok: true, text: `Connected · ${r.models?.length ?? 0} models available` });
  };

  const remove = async () => {
    await window.notch.ai.clearKey(selected);
    await refreshKeys();
    setModels((m) => ({ ...m, [selected]: undefined }));
    if (ai.provider === selected) await update({ ai: { provider: "notchai" } });
    setMessage({ ok: true, text: "Key removed. Luma is back on NotchAI." });
  };

  const reloadModels = async () => {
    setBusy(true);
    const r = await window.notch.ai.models(selected);
    setBusy(false);
    if (r.ok) setModels((m) => ({ ...m, [selected]: r.models ?? [] }));
    else setMessage({ ok: false, text: r.error ?? "Couldn't load models." });
  };

  const list = models[selected] ?? [];
  const currentModel = ai.models[selected] ?? "";

  return (
    <div className="provider-settings">
      <div className="provider-grid">
        {PROVIDERS.map((p) => (
          <button key={p.id} className={`provider-tile ${selected === p.id ? "on" : ""}`} onClick={() => choose(p.id)}>
            <span className="pt-name">
              {p.name}
              {ai.provider === p.id && <span className="pt-active">In use</span>}
            </span>
            <span className="pt-sub">{p.tagline}</span>
            {p.id !== "notchai" && keys[p.id]?.set && (
              <span className="pt-key">
                <KeyRound size={11} /> ••••{keys[p.id]?.hint}
              </span>
            )}
          </button>
        ))}
      </div>

      {selected === "notchai" ? (
        <p className="provider-note">
          Luma uses NotchAI's built-in models on Amazon Bedrock through your NotchAI server. No key needed.
        </p>
      ) : (
        <div className="provider-form">
          {selected === "custom" && (
            <label className="field">
              <span>Base URL</span>
              <input
                className="text"
                value={ai.customBaseUrl}
                onChange={(e) => update({ ai: { customBaseUrl: e.target.value } })}
                placeholder="http://localhost:11434/v1"
                spellCheck={false}
              />
            </label>
          )}

          <label className="field">
            <span>API key</span>
            <div className="row">
              <input
                className="text grow"
                type="password"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void connect()}
                placeholder={status?.set ? `Saved (••••${status.hint}). Paste a new key to replace it.` : info.keyPlaceholder}
                spellCheck={false}
                autoComplete="off"
              />
              <button className="btn primary sm" onClick={connect} disabled={busy || (!draft.trim() && !info.keyOptional)}>
                {busy ? "Checking…" : status?.set ? "Replace" : "Connect"}
              </button>
              {status?.set && (
                <button className="btn sm" onClick={remove}>
                  Remove
                </button>
              )}
            </div>
          </label>

          {info.keyUrl && (
            <a className="link" href={info.keyUrl} target="_blank" rel="noreferrer">
              Get a {info.name} key <ExternalLink size={12} />
            </a>
          )}

          {connected && (
            <label className="field">
              <span>Model</span>
              <div className="row">
                {list.length ? (
                  <select className="grow" value={currentModel} onChange={(e) => update({ ai: { models: { [selected]: e.target.value } } })}>
                    {!list.some((m) => m.id === currentModel) && currentModel && <option value={currentModel}>{currentModel}</option>}
                    {list.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label === m.id ? m.id : `${m.label} (${m.id})`}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    className="text grow"
                    value={currentModel}
                    onChange={(e) => update({ ai: { models: { [selected]: e.target.value } } })}
                    placeholder="Model id"
                    spellCheck={false}
                  />
                )}
                <button className="icon-btn" title="Reload models" onClick={reloadModels} disabled={busy}>
                  <RefreshCw size={14} />
                </button>
              </div>
            </label>
          )}

          {connected && ai.provider !== selected && (
            <button className="btn sm" onClick={() => update({ ai: { provider: selected } })}>
              Use {info.name} for Luma
            </button>
          )}

          <p className="provider-note">
            <Lock size={12} /> Your key is encrypted with Windows and stored only on this PC. It's sent directly to {info.name}, never to
            NotchAI. Voice transcription still runs through Amazon Transcribe.
          </p>
        </div>
      )}

      {message && (
        <span className={`status ${message.ok ? "ok" : "bad"}`}>
          {message.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />} {message.text}
        </span>
      )}
    </div>
  );
}
