import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  AudioLines,
  CalendarDays,
  Check,
  EyeOff,
  Lock,
  LogIn,
  Mail,
  Mic,
  NotebookPen,
  Play,
  ScrollText,
  Sparkles,
  UserPlus,
  X,
} from "lucide-react";
import type { AuthState } from "../../../shared/types";

/**
 * First-run walkthrough. Explains what NotchAI does with small animated demos, then ends with account creation.
 * Also used as a "replay" overlay from the Account page (without the sign-in step).
 */

interface Step {
  id: string;
  title: string;
  body: ReactNode;
  visual: ReactNode;
}

const kbd = (s: string) => <kbd key={s}>{s}</kbd>;

const STEPS: Step[] = [
  {
    id: "welcome",
    title: "Meet your notch",
    body: (
      <>
        <p>NotchAI lives in the space right under your webcam. It stays out of the way until you need it, then it's a teleprompter, a voice assistant and a notepad, all at eye level.</p>
        <p>Let's take a 60-second look at how it works.</p>
      </>
    ),
    visual: <HeroVisual />,
  },
  {
    id: "notch",
    title: "Always there, never in the way",
    body: (
      <>
        <p>
          Hover over the notch to open it, or press {kbd("Ctrl")} {kbd("Alt")} {kbd("N")} from anywhere. Move away and it tucks back in.
        </p>
        <p>Your home view shows what's playing, your next meeting and one-click shortcuts. Use {kbd("Ctrl")} {kbd("Alt")} {kbd("H")} to hide it completely.</p>
      </>
    ),
    visual: <NotchVisual />,
  },
  {
    id: "prompter",
    title: "A teleprompter that listens",
    body: (
      <>
        <p>Paste or write a script and it appears right under the lens, so you read while looking at your audience.</p>
        <p>
          With <b>voice follow</b> it scrolls as you speak, waits when you pause, and catches up if you skip a line. Start with {kbd("Ctrl")} {kbd("Alt")} {kbd("P")}, pause
          with {kbd("Ctrl")} {kbd("Alt")} {kbd("Space")}, change pace with {kbd("Ctrl")} {kbd("Alt")} {kbd("↑")}
          {kbd("↓")}.
        </p>
      </>
    ),
    visual: <PrompterVisual />,
  },
  {
    id: "luma",
    title: "Meet Luma, your voice assistant",
    body: (
      <>
        <p>
          Press {kbd("Ctrl")} {kbd("Alt")} {kbd("A")} and just talk, or turn on <b>“Hey Luma”</b> in Settings. Ask anything, or give a command:
        </p>
        <div className="tour-chips">
          {["Set a timer for 10 minutes", "Save this", "Play lofi on Spotify", "Open Calculator", "Pause the music"].map((c) => (
            <span key={c}>“{c}”</span>
          ))}
        </div>
      </>
    ),
    visual: <LumaVisual />,
  },
  {
    id: "notes",
    title: "Notes, history and your calendar",
    body: (
      <>
        <p>
          Press {kbd("Ctrl")} {kbd("Alt")} {kbd("J")} and dictate a quick note. Luma keeps your conversations so you can pick them up later.
        </p>
        <p>Connect your Google, Outlook or iCloud calendar and your next meeting shows in the notch. Everything is saved to <b>your account</b>, so it's there on any PC you sign in on.</p>
      </>
    ),
    visual: <NotesVisual />,
  },
  {
    id: "privacy",
    title: "Private by design",
    body: (
      <>
        <ul className="tour-list">
          <li>
            <EyeOff size={15} /> <span><b>Invisible on calls.</b> Teams, Zoom, Meet and OBS never see the notch. Only you do.</span>
          </li>
          <li>
            <Mic size={15} /> <span><b>Mic only when you say so.</b> It listens only while the glow is on, and nothing is recorded.</span>
          </li>
          <li>
            <Lock size={15} /> <span><b>Your data is yours.</b> It's stored under your own account, protected by your password, and you can delete it any time.</span>
          </li>
        </ul>
      </>
    ),
    visual: <PrivacyVisual />,
  },
];

export function Onboarding({ auth, replay, onClose }: { auth: AuthState; replay?: boolean; onClose?: () => void }) {
  const total = STEPS.length + (replay ? 0 : 1);
  const [i, setI] = useState(() => (!replay && localStorage.getItem("tourSeen") === "1" ? STEPS.length : 0));
  const [dir, setDir] = useState(1);
  const accountStep = !replay && i === STEPS.length;
  const step = STEPS[i];

  const go = (n: number) => {
    setDir(n > i ? 1 : -1);
    setI(Math.max(0, Math.min(total - 1, n)));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" && i < total - 1) go(i + 1);
      if (e.key === "ArrowLeft" && i > 0) go(i - 1);
      if (e.key === "Escape" && replay) onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    if (accountStep) {
      localStorage.setItem("tourSeen", "1");
      void window.notch.store.updateSettings({ tourDone: true });
    }
  }, [accountStep]);

  const last = i === total - 1;

  return (
    <div className={`tour ${replay ? "replay" : ""}`}>
      <div className="tour-drag" />
      {replay && (
        <button className="icon-btn tour-close" onClick={onClose} title="Close (Esc)">
          <X size={16} />
        </button>
      )}
      <div className="tour-stage">
        <AnimatePresence mode="wait" custom={dir}>
          <motion.div
            key={accountStep ? "account" : step.id}
            className="tour-slide"
            custom={dir}
            initial={{ opacity: 0, x: 40 * dir }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -40 * dir }}
            transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
          >
            {accountStep ? (
              <AccountStep auth={auth} />
            ) : (
              <>
                <div className="tour-text">
                  <span className="tour-eyebrow">
                    {i + 1} of {total}
                  </span>
                  <h1>{step.title}</h1>
                  <div className="tour-body">{step.body}</div>
                </div>
                <div className="tour-visual">{step.visual}</div>
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      <footer className="tour-foot">
        <div className="tour-dots" role="tablist" aria-label="Walkthrough progress">
          {Array.from({ length: total }).map((_, n) => (
            <button key={n} role="tab" aria-selected={n === i} aria-label={`Step ${n + 1}`} className={n === i ? "on" : n < i ? "done" : ""} onClick={() => go(n)} />
          ))}
        </div>
        <div className="tour-nav">
          {!replay && !accountStep && (
            <button className="btn ghost" onClick={() => go(total - 1)}>
              Skip tour
            </button>
          )}
          {i > 0 && (
            <button className="btn" onClick={() => go(i - 1)}>
              <ArrowLeft size={14} /> Back
            </button>
          )}
          {!last && (
            <button className="btn primary" onClick={() => go(i + 1)}>
              {i === 0 ? "Show me" : "Next"} <ArrowRight size={14} />
            </button>
          )}
          {last && replay && (
            <button className="btn primary" onClick={onClose}>
              Done <Check size={14} />
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------- account step

function AccountStep({ auth }: { auth: AuthState }) {
  const waiting = auth.status === "signing-in";
  const error = auth.status === "signed-out" ? auth.error : undefined;
  return (
    <div className="tour-account">
      <span className="tour-eyebrow">Last step</span>
      <h1>Create your account</h1>
      <p className="lead">Your scripts, notes and conversations are saved to your account and follow you to any PC. It takes under a minute.</p>

      <ol className="tour-steps">
        <li>
          <span className="n">1</span>
          <div>
            <b>Sign up on our website</b>
            <small>Choose an email and password. They're only ever typed in your browser.</small>
          </div>
          <UserPlus size={18} />
        </li>
        <li>
          <span className="n">2</span>
          <div>
            <b>Click the link we email you</b>
            <small>It confirms the address is yours. Check spam if it doesn't arrive.</small>
          </div>
          <Mail size={18} />
        </li>
        <li>
          <span className="n">3</span>
          <div>
            <b>Come back here and sign in</b>
            <small>Your browser hands you back to NotchAI automatically.</small>
          </div>
          <LogIn size={18} />
        </li>
      </ol>

      {error && (
        <div className="tour-error" role="alert">
          {error}
        </div>
      )}

      {waiting ? (
        <div className="tour-waiting">
          <span className="spinner" /> Waiting for you to finish in the browser…
          <button className="btn ghost" onClick={() => window.notch.auth.cancel()}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="tour-cta">
          <button className="btn primary lg" onClick={() => window.notch.auth.signIn("signup")}>
            <UserPlus size={16} /> Create account
          </button>
          <button className="btn lg" onClick={() => window.notch.auth.signIn("login")}>
            <LogIn size={16} /> I already have an account
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- visuals

function Screen({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`mock-screen ${className}`}>
      <div className="mock-bezel">
        <span className="mock-lens" />
      </div>
      {children}
    </div>
  );
}

function HeroVisual() {
  return (
    <Screen>
      <motion.div
        className="mock-notch"
        initial={{ width: 74, height: 22 }}
        animate={{ width: [74, 74, 250, 250, 74], height: [22, 22, 74, 74, 22] }}
        transition={{ duration: 6, repeat: Infinity, times: [0, 0.2, 0.35, 0.8, 1], ease: "easeInOut" }}
      >
        <motion.span className="mock-glow" animate={{ opacity: [0, 0, 1, 1, 0] }} transition={{ duration: 6, repeat: Infinity, times: [0, 0.25, 0.4, 0.8, 1] }} />
        <motion.div className="mock-inner" animate={{ opacity: [0, 0, 1, 1, 0] }} transition={{ duration: 6, repeat: Infinity, times: [0, 0.3, 0.45, 0.75, 0.85] }}>
          <Sparkles size={13} />
          <span>Hi, I'm NotchAI</span>
        </motion.div>
      </motion.div>
      <div className="mock-window" />
    </Screen>
  );
}

function NotchVisual() {
  return (
    <Screen>
      <motion.div
        className="mock-notch wide"
        initial={{ width: 74, height: 22 }}
        animate={{ width: [74, 74, 330, 330, 74], height: [22, 22, 108, 108, 22] }}
        transition={{ duration: 6, repeat: Infinity, times: [0, 0.15, 0.3, 0.8, 1], ease: "easeInOut" }}
      >
        <motion.div className="mock-home" animate={{ opacity: [0, 0, 1, 1, 0] }} transition={{ duration: 6, repeat: Infinity, times: [0, 0.28, 0.4, 0.75, 0.85] }}>
          <div className="mock-np">
            <span className="mock-art" />
            <div>
              <i style={{ width: 70 }} />
              <i style={{ width: 46, opacity: 0.5 }} />
            </div>
          </div>
          <div className="mock-cal">
            <b>Mon</b>
            <i style={{ width: 52 }} />
            <i style={{ width: 36, opacity: 0.5 }} />
          </div>
          <div className="mock-pills">
            <span>
              <Play size={9} /> Teleprompter
            </span>
            <span>
              <Sparkles size={9} /> Ask Luma
            </span>
          </div>
        </motion.div>
      </motion.div>
      <div className="mock-window" />
    </Screen>
  );
}

const LINES = ["Good morning everyone, and", "thanks for joining today.", "I'll keep this short and", "show you what we built."];

function PrompterVisual() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setN((v) => (v + 1) % (LINES.join(" ").split(" ").length + 4)), 380);
    return () => clearInterval(t);
  }, []);
  let seen = 0;
  return (
    <Screen>
      <div className="mock-notch prompter">
        <motion.span className="mock-glow on" animate={{ opacity: [0.5, 1, 0.5] }} transition={{ duration: 1.4, repeat: Infinity }} />
        <div className="mock-script">
          {LINES.map((line, li) => (
            <p key={li}>
              {line.split(" ").map((w, wi) => {
                const idx = seen++;
                return (
                  <span key={wi} className={idx < n ? "read" : idx === n ? "now" : ""}>
                    {w}{" "}
                  </span>
                );
              })}
            </p>
          ))}
        </div>
      </div>
      <div className="mock-caption">
        <Mic size={12} /> Voice follow is on. It scrolls as you speak.
      </div>
    </Screen>
  );
}

function LumaVisual() {
  return (
    <Screen>
      <div className="mock-notch luma">
        <motion.span className="mock-glow on" animate={{ opacity: [0.4, 1, 0.4] }} transition={{ duration: 1.6, repeat: Infinity }} />
        <div className="mock-chat">
          <motion.div className="q" initial={{ opacity: 0, y: 6 }} animate={{ opacity: [0, 1, 1, 1, 0], y: 0 }} transition={{ duration: 7, repeat: Infinity, times: [0, 0.08, 0.5, 0.9, 1] }}>
            Hey Luma, set a timer for 10 minutes
          </motion.div>
          <motion.div className="a" initial={{ opacity: 0 }} animate={{ opacity: [0, 0, 1, 1, 0] }} transition={{ duration: 7, repeat: Infinity, times: [0, 0.2, 0.3, 0.9, 1] }}>
            <Check size={12} /> Timer set for 10 minutes.
          </motion.div>
        </div>
        <div className="mock-wave">
          {Array.from({ length: 22 }).map((_, k) => (
            <motion.i key={k} animate={{ scaleY: [0.25, 0.4 + ((k * 37) % 60) / 100, 0.25] }} transition={{ duration: 0.9 + (k % 5) * 0.12, repeat: Infinity, delay: k * 0.04 }} />
          ))}
        </div>
      </div>
      <div className="mock-caption">
        <AudioLines size={12} /> “Hey Luma” works hands-free.
      </div>
    </Screen>
  );
}

function NotesVisual() {
  return (
    <div className="mock-cards">
      {[
        { icon: <NotebookPen size={15} />, t: "Quick note", s: "“Follow up with Priya on Friday”" },
        { icon: <Sparkles size={15} />, t: "Conversation saved", s: "Tips for sounding confident on camera" },
        { icon: <CalendarDays size={15} />, t: "Next up · in 12 min", s: "Design review" },
        { icon: <ScrollText size={15} />, t: "Synced to your account", s: "3 devices" },
      ].map((c, k) => (
        <motion.div key={c.t} className="mock-card" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 + k * 0.12, type: "spring", stiffness: 260, damping: 24 }}>
          <span className="ic">{c.icon}</span>
          <div>
            <b>{c.t}</b>
            <small>{c.s}</small>
          </div>
        </motion.div>
      ))}
    </div>
  );
}

function PrivacyVisual() {
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    const t = setInterval(() => setHidden((v) => !v), 2600);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="mock-privacy">
      <div className="mock-side">
        <small>What you see</small>
        <Screen className="sm">
          <div className="mock-notch tiny" />
        </Screen>
      </div>
      <div className="mock-side">
        <small>What your audience sees</small>
        <Screen className="sm">
          <motion.div className="mock-notch tiny" animate={{ opacity: hidden ? 0 : 1 }} transition={{ duration: 0.4 }} />
        </Screen>
      </div>
      <div className="mock-toggle">
        <EyeOff size={13} /> Hide from screen share
        <span className={`sw ${hidden ? "on" : ""}`}>
          <i />
        </span>
      </div>
    </div>
  );
}
