import { LogIn, Sparkles, UserPlus, X } from "lucide-react";
import type { AuthState } from "../../../shared/types";
import { useNotch } from "./context";

/** Shown in the notch instead of any feature until the user has signed in. */
export function AuthPrompt({ auth }: { auth: AuthState | null }) {
  const { close } = useNotch();
  const waiting = auth?.status === "signing-in";
  const error = auth?.status === "signed-out" ? auth.error : undefined;
  return (
    <div className="auth-prompt">
      <header className="cp-bar">
        <div className="cp-title">
          <Sparkles size={14} className="accent" />
          <span>NotchAI</span>
        </div>
        <span className="camera-gap" />
        <button className="icon-btn" onClick={close} title="Close (Esc)">
          <X size={15} />
        </button>
      </header>
      {waiting ? (
        <div className="auth-body">
          <div className="auth-spinner" />
          <h2>Finish signing in on the website</h2>
          <p>We opened your browser. Sign in there and you'll come straight back here.</p>
          <button className="chip" onClick={() => window.notch.auth.cancel()}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="auth-body">
          <h2>Sign in to start</h2>
          <p>Your scripts, notes and conversations are saved to your account and follow you to any PC.</p>
          {error && <div className="cp-error">{error}</div>}
          <div className="auth-actions">
            <button className="auth-btn primary" onClick={() => window.notch.auth.signIn("login")}>
              <LogIn size={14} /> Sign in
            </button>
            <button className="auth-btn" onClick={() => window.notch.auth.signIn("signup")}>
              <UserPlus size={14} /> Create account
            </button>
          </div>
          <button className="link-btn" onClick={() => window.notch.studio.open("scripts")}>
            Take the quick tour
          </button>
        </div>
      )}
    </div>
  );
}
