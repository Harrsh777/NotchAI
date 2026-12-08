import { Loader2, LockKeyhole, MailCheck, ShieldCheck } from "lucide-react";
import type { MailInfo, MailProvider } from "../../../shared/share";
import { PROVIDER_LABEL, useConnect } from "./mailHooks";
import type { MailAccount } from "../../../shared/share";

/** Google "G" and Microsoft's four squares, drawn in place so there are no external assets. */
export function ProviderMark({ provider, size = 16 }: { provider: MailProvider; size?: number }) {
  return provider === "google" ? (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M23 12.27c0-.8-.07-1.56-.2-2.3H12v4.35h6.17a5.28 5.28 0 0 1-2.29 3.46v2.87h3.7C21.74 18.65 23 15.7 23 12.27z" />
      <path fill="#34A853" d="M12 23.5c3.1 0 5.7-1.03 7.58-2.8l-3.7-2.87c-1.03.69-2.34 1.1-3.88 1.1-2.98 0-5.5-2.01-6.4-4.72H1.78v2.96A11.5 11.5 0 0 0 12 23.5z" />
      <path fill="#FBBC05" d="M5.6 14.21a6.9 6.9 0 0 1 0-4.42V6.83H1.78a11.5 11.5 0 0 0 0 10.34z" />
      <path fill="#EA4335" d="M12 5.07c1.69 0 3.2.58 4.39 1.72l3.28-3.28C17.7 1.64 15.1.5 12 .5 7.5.5 3.62 3.08 1.78 6.83L5.6 9.79C6.5 7.08 9.02 5.07 12 5.07z" />
    </svg>
  ) : (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path fill="#F25022" d="M2 2h9.5v9.5H2z" />
      <path fill="#7FBA00" d="M12.5 2H22v9.5h-9.5z" />
      <path fill="#00A4EF" d="M2 12.5h9.5V22H2z" />
      <path fill="#FFB900" d="M12.5 12.5H22V22h-9.5z" />
    </svg>
  );
}

/**
 * "Connect your email account": Continue with Google / Microsoft. The sign-in happens on the provider's own page in
 * the browser, so NotchAI never sees a password. The permission explanation is shown before anything is opened.
 */
export function ConnectPanel({ info, onConnected, heading = true }: { info: MailInfo | null; onConnected(a?: MailAccount): void; heading?: boolean }) {
  const { state, connect, cancel } = useConnect(onConnected);
  const waiting = state.phase === "waiting";
  const providers: MailProvider[] = ["google", "microsoft"];
  return (
    <div className="ml-connect">
      {heading && (
        <>
          <div className="ml-connect-title">
            <MailCheck size={18} className="accent" /> Connect your email account to NotchAI
          </div>
          <p className="ml-connect-sub">Send files and messages from your own Gmail or Outlook address without opening another app.</p>
        </>
      )}
      <div className="ml-providers">
        {providers.map((p) => {
          const ready = info ? info.providers[p] : true;
          return (
            <button key={p} className="ml-provider" disabled={waiting || !ready} onClick={() => void connect(p)} title={ready ? undefined : `${PROVIDER_LABEL[p]} sign-in isn't set up on this NotchAI server yet`}>
              <ProviderMark provider={p} size={18} />
              <span>Continue with {PROVIDER_LABEL[p]}</span>
              {!ready && <em>Not set up</em>}
            </button>
          );
        })}
      </div>
      {waiting && (
        <div className="ml-waiting" role="status">
          <Loader2 size={14} className="spin accent" />
          <span>
            Finish signing in with {PROVIDER_LABEL[state.provider]} in your browser. This closes itself when you're done.
          </span>
          <button className="link-btn" onClick={cancel}>
            Cancel
          </button>
        </div>
      )}
      {state.phase === "error" && (
        <div className="ml-error" role="alert">
          {state.error}
        </div>
      )}
      <ul className="ml-perms">
        <li>
          <ShieldCheck size={13} />
          <span>NotchAI asks only for permission to <b>send email as you</b>. It can't read, search or delete your mail.</span>
        </li>
        <li>
          <LockKeyhole size={13} />
          <span>You sign in on {PROVIDER_LABEL.google}'s or {PROVIDER_LABEL.microsoft}'s own page. NotchAI never sees your password.</span>
        </li>
        <li>
          <MailCheck size={13} />
          <span>Disconnect any time here or in your {PROVIDER_LABEL.google}/{PROVIDER_LABEL.microsoft} account settings.</span>
        </li>
      </ul>
    </div>
  );
}
