import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AudioLines,
  Cloud,
  AppWindow,
  LogOut,
  ShieldCheck,
  UserRound,
  Bot,
  CalendarDays,
  CreditCard,
  Link2,
  Mail,
  LifeBuoy,
  History,
  MessageSquareText,
  RefreshCw,
  CheckCircle2,
  Copy,
  Download,
  FileUp,
  Inbox,
  Keyboard,
  LayoutDashboard,
  Mic,
  MonitorSmartphone,
  NotebookPen,
  Palette,
  Play,
  Plus,
  ChevronUp,
  ChevronDown,
  GripVertical,
  X,
  ScrollText,
  Search,
  Settings2,
  Shield,
  Sparkles,
  Trash2,
  TriangleAlert,
  XCircle,
} from "lucide-react";
import type { UpdateStatus } from "../../../shared/update";
import { sanitizeTiles, TILE_CATALOG } from "../../../shared/tiles";
import { OCR_LANGUAGES, TRANSLATE_LANGUAGES, type DropUsageSummary } from "../../../shared/drop";
import type { AccountUser, Accent, ActivityEvent, AssistantMode, AuthState, Conversation, DisplayInfo, DockStyle, HealthInfo, Note, Script, Settings, StoreSnapshot, StudioSection, Theme, WakeState } from "../../../shared/types";
import { notchLook, SCALE_MAX, SCALE_MIN, type EdgeLight, type NotchShape } from "../../../shared/types";
import { applyTheme, useAuth, useCalendar, useStore } from "../lib/hooks";
import { Onboarding } from "./Onboarding";
import { Markdown } from "../lib/markdown";
import { formatDuration, wordCount } from "../lib/script";
import { ProviderSettings } from "./ProviderSettings";
import { Card, Row, Tile, Toggle, Toaster, initials, toast, type Tone } from "./ui";
import { BillingPage } from "./Billing";
import { HelpPage } from "./Help";
import type { PlanId } from "../../../shared/billing";
import { SharePage } from "./Share";
import { CloudPage } from "./Cloud";
import { MailPage } from "./Mail";
import { InboxPage } from "./Inbox";
import { PulseCard } from "./PulseSettings";
import { SignalsCard } from "./SignalsSettings";
import { moveOnto, moveToPage, nudge, pagesOf, toLayout, visibleKeys } from "../../../shared/tileorder";

export function Studio() {
  const snap = useStore();
  const auth = useAuth();
  const [tour, setTour] = useState(false);
  const params = useMemo(() => new URLSearchParams(location.search), []);
  const [section, setSection] = useState<StudioSection>((params.get("section") as StudioSection) || "scripts");
  const [nonce, setNonce] = useState<{ new?: boolean; welcome?: boolean; focus?: string }>({
    new: params.get("new") === "1",
    welcome: params.get("welcome") === "1",
    focus: params.get("focus") ?? undefined,
  });

  useEffect(
    () =>
      window.notch.studio.onNavigate((p) => {
        setSection(p.section);
        setNonce({ new: p.new === "1", welcome: p.welcome === "1", focus: p.focus });
      }),
    [],
  );
  useEffect(() => {
    if (snap) applyTheme(document.documentElement, snap.settings);
  }, [snap]);
  const [plan, setPlan] = useState<PlanId>("free");
  const signedIn = auth?.status === "signed-in";
  useEffect(() => {
    if (!signedIn) return;
    window.notch.billing
      .status()
      .then((b) => setPlan(b.plan))
      .catch(() => {});
  }, [signedIn]);

  // The plan changes in the background (right after checkout, or when a paid period ends): keep the sidebar current.
  useEffect(() => window.notch.tool.on("signals:plan", (p: { plan: PlanId }) => setPlan(p.plan)), []);

  if (!snap || !auth) return null;
  // Everything lives behind an account: signed-out users get the walkthrough and then sign-in.
  if (auth.status !== "signed-in") return <Onboarding auth={auth} />;
  const go = (s: StudioSection, focus?: string) => {
    setSection(s);
    setNonce(focus ? { focus } : {});
  };
  const nav = (s: StudioSection, label: string, tone: Tone, icon: ReactNode, badge?: number) => (
    <NavItem key={s} icon={<Tile tone={tone} size={20}>{icon}</Tile>} label={label} on={section === s} onClick={() => go(s)} badge={badge} />
  );
  return (
    <div className="studio">
      {tour && <Onboarding auth={auth} replay onClose={() => setTour(false)} />}
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-logo" src="./logo.png" alt="" draggable={false} />
          <span>NotchAI</span>
          {plan !== "free" && <span className="brand-plan">{PLAN_LABEL[plan]}</span>}
        </div>
        {nav("scripts", "Scripts", "orange", <ScrollText />, snap.scripts.length)}
        {nav("notes", "Notes", "yellow", <NotebookPen />, snap.notes.length)}
        {nav("history", "History", "purple", <History />, snap.conversations.length)}
        <div className="nav-label">Share &amp; send</div>
        {nav("cloud", "Cloud", "blue", <Cloud />)}
        {nav("share", "Shared links", "teal", <Link2 />)}
        {nav("mail", "Email", "blue", <Mail />)}
        {nav("inbox", "Mailbox", "red", <Inbox />)}
        <div className="nav-label">General</div>
        {nav("account", "Account", "blue", <UserRound />)}
        {nav("billing", "Billing", "green", <CreditCard />)}
        {nav("settings", "Settings", "gray", <Settings2 />)}
        {nav("help", "Help", "indigo", <LifeBuoy />)}
        <div className="sidebar-foot">
          <UpdateBanner />
          <ServerBadge />
          <button className="user-foot" onClick={() => go("account")} title={auth.user.email}>
            <span className="avatar">{initials(auth.user.email)}</span>
            <span className="user-meta">
              <span className="user-name">{auth.user.email.split("@")[0]}</span>
              <span className="user-plan">{PLAN_LABEL[plan]} plan</span>
            </span>
          </button>
        </div>
      </aside>
      <main className="main">
        {section !== "scripts" && section !== "help" && <div className="titlebar-drag" />}
        {section === "scripts" && <ScriptsPage snap={snap} startNew={!!nonce.new} onConsumed={() => setNonce({})} />}
        {section === "notes" && <NotesPage notes={snap.notes} />}
        {section === "history" && <HistoryPage conversations={snap.conversations} saving={snap.settings.saveHistory} />}
        {section === "cloud" && <CloudPage />}
        {section === "share" && <SharePage />}
        {section === "mail" && <MailPage />}
        {section === "inbox" && <InboxPage />}
        {section === "account" && <AccountPage auth={auth} onTour={() => setTour(true)} onBilling={() => go("billing")} plan={plan} />}
        {section === "billing" && <BillingPage onPlan={setPlan} />}
        {section === "settings" && <SettingsPage settings={snap.settings} welcome={!!nonce.welcome} focus={nonce.focus} />}
        {section === "help" && <HelpPage topic={nonce.focus} onOpen={go} />}
      </main>
      <Toaster />
    </div>
  );
}

const PLAN_LABEL: Record<PlanId, string> = { free: "Free", pro: "Pro", enterprise: "Enterprise" };

function NavItem({ icon, label, on, onClick, badge }: { icon: ReactNode; label: string; on: boolean; onClick(): void; badge?: number }) {
  return (
    <button className={`nav-item ${on ? "on" : ""}`} onClick={onClick}>
      {icon}
      <span>{label}</span>
      {!!badge && <span className="nav-badge">{badge}</span>}
    </button>
  );
}

function useUpdate() {
  const [u, setU] = useState<UpdateStatus | null>(null);
  useEffect(() => {
    let live = true;
    void window.notch.update.status().then((s) => live && setU(s));
    const off = window.notch.update.onChange(setU);
    return () => {
      live = false;
      off();
    };
  }, []);
  return u;
}

/** Sidebar notice: appears once a new version has been downloaded. */
function UpdateBanner() {
  const u = useUpdate();
  if (!u || (u.state !== "ready" && u.state !== "downloading")) return null;
  return (
    <div className="update-banner">
      {u.state === "ready" ? (
        <>
          <span>
            <b>NotchAI {u.version}</b> is ready
          </span>
          <button className="btn sm primary" onClick={() => void window.notch.update.install()}>
            Restart to update
          </button>
        </>
      ) : (
        <span>Downloading {u.version}… {u.percent ?? 0}%</span>
      )}
    </div>
  );
}

function UpdateRow() {
  const u = useUpdate();
  const [checking, setChecking] = useState(false);
  if (!u) return null;
  const check = async () => {
    setChecking(true);
    await window.notch.update.check();
    setChecking(false);
  };
  const text =
    u.state === "unsupported"
      ? "Updates work in the installed app, not in development."
      : u.state === "checking" || checking
        ? "Checking for updates…"
        : u.state === "downloading"
          ? `Downloading ${u.version}… ${u.percent ?? 0}%`
          : u.state === "ready"
            ? `Version ${u.version} is ready to install.`
            : u.state === "error"
              ? (u.error ?? "Couldn't check for updates.")
              : u.state === "uptodate"
                ? "You're on the latest version."
                : "NotchAI checks for updates automatically.";
  return (
    <Row label={`Version ${u.current}`} hint="New versions download in the background and install when you restart. Your settings and data are kept.">
      <div className="row">
        <span className={`status ${u.state === "error" ? "bad" : u.state === "ready" || u.state === "uptodate" ? "ok" : ""}`}>{text}</span>
        {u.state === "ready" ? (
          <button className="btn sm primary" onClick={() => void window.notch.update.install()}>
            Restart to update
          </button>
        ) : (
          <button className="btn sm" onClick={() => void check()} disabled={checking || u.state === "unsupported" || u.state === "checking" || u.state === "downloading"}>
            Check for updates
          </button>
        )}
      </div>
    </Row>
  );
}

function ServerBadge() {
  const [h, setH] = useState<HealthInfo | null>(null);
  useEffect(() => {
    const check = () => window.notch.ai.health().then(setH);
    check();
    const t = setInterval(check, 15_000);
    return () => clearInterval(t);
  }, []);
  if (!h) return null;
  return (
    <div className={`server-badge ${h.ok ? "ok" : "bad"}`} title={h.ok ? `Models: ${h.models?.join(", ")}` : h.error}>
      <span className="dot" />
      {h.ok ? "AI services connected" : "AI server offline"}
    </div>
  );
}

// ======================= Scripts =======================

function ScriptsPage({ snap, startNew, onConsumed }: { snap: StoreSnapshot; startNew: boolean; onConsumed(): void }) {
  const [selected, setSelected] = useState<string | null>(snap.settings.activeScriptId ?? snap.scripts[0]?.id ?? null);
  const [query, setQuery] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const create = async (title = "Untitled script", body = "") => {
    const s = await window.notch.store.upsertScript({ title, body });
    setSelected(s.id);
  };

  useEffect(() => {
    if (startNew) {
      void create();
      onConsumed();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startNew]);

  const list = snap.scripts.filter((s) => !query || `${s.title} ${s.body}`.toLowerCase().includes(query.toLowerCase()));
  const current = snap.scripts.find((s) => s.id === selected) ?? null;

  const importFile = async (file: File) => {
    const text = await file.text();
    await create(file.name.replace(/\.(txt|md|markdown)$/i, ""), text);
    toast(`Imported “${file.name}”`);
  };

  return (
    <div className="split">
      <section className="list-pane">
        <header className="pane-head">
          <h2>Scripts</h2>
          <div className="row">
            <button className="icon-btn" title="Import .txt / .md" onClick={() => fileRef.current?.click()}>
              <FileUp size={16} />
            </button>
            <button className="icon-btn" title="New script" onClick={() => create()}>
              <Plus size={17} />
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".txt,.md,.markdown,text/plain"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importFile(f);
              e.target.value = "";
            }}
          />
        </header>
        <label className="search">
          <Search size={14} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" />
        </label>
        <div className="list">
          {list.map((s) => {
            const words = wordCount(s.body);
            return (
              <button key={s.id} className={`list-item ${s.id === selected ? "on" : ""}`} onClick={() => setSelected(s.id)}>
                <span className="li-title">{s.title || "Untitled script"}</span>
                <span className="li-meta">
                  {words} words · {formatDuration((words / snap.settings.prompter.wpm) * 60)} · {relativeDate(s.updatedAt)}
                </span>
              </button>
            );
          })}
          {!list.length && <div className="empty-hint">{query ? "No matches." : "No scripts yet. Create one with +, import a .txt or .md file, or paste from the notch."}</div>}
        </div>
      </section>
      <section className="editor-pane">
        {current ? (
          <ScriptEditor key={current.id} script={current} pace={snap.settings.prompter.wpm} />
        ) : (
          <>
            <div className="doc-top" />
            <EmptyState />
          </>
        )}
      </section>
    </div>
  );
}

function relativeDate(at: number) {
  const days = Math.floor((Date.now() - at) / 86_400_000);
  if (days <= 0) return new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (days === 1) return "Yesterday";
  if (days < 7) return new Date(at).toLocaleDateString(undefined, { weekday: "long" });
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function EmptyState() {
  return (
    <div className="empty-state">
      <Tile tone="orange" size={44}>
        <ScrollText />
      </Tile>
      <h2>Write once, read naturally</h2>
      <p>Your script appears right under your webcam, so you keep eye contact while you read.</p>
    </div>
  );
}

const PACES = [120, 140, 160];
const KEY_WORDS = /\b(Ctrl|Alt|Shift|Win|Esc|Enter|Tab|Space)\b/g;

/** Read-only rendering of a script the way the teleprompter treats it: paragraphs, **highlights** and key names. */
function ScriptBody({ text }: { text: string }) {
  const paragraphs = text.split(/\n\s*\n/);
  const inline = (line: string, key: string) =>
    line.split(/(\*\*[^*]+\*\*)/g).map((part, i) => {
      if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={`${key}-${i}`}>{part.slice(2, -2)}</strong>;
      return part.split(KEY_WORDS).map((seg, j) => (j % 2 ? <kbd key={`${key}-${i}-${j}`}>{seg}</kbd> : seg));
    });
  return (
    <>
      {paragraphs.map((p, i) => (
        <p key={i}>{inline(p.trim(), String(i))}</p>
      ))}
    </>
  );
}

function ScriptEditor({ script, pace }: { script: Script; pace: number }) {
  const [title, setTitle] = useState(script.title);
  const [body, setBody] = useState(script.body);
  const [saved, setSaved] = useState(true);
  const [editing, setEditing] = useState(!script.body.trim());
  const timer = useRef<number | undefined>(undefined);
  const area = useRef<HTMLTextAreaElement>(null);

  const queueSave = (patch: Partial<Script>) => {
    setSaved(false);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      await window.notch.store.upsertScript({ id: script.id, ...patch });
      setSaved(true);
    }, 400);
  };
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
    },
    [],
  );
  // Grow the textarea with its content so the page scrolls, not the field.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [body, editing]);

  const words = wordCount(body);
  const present = async () => {
    window.clearTimeout(timer.current);
    await window.notch.store.upsertScript({ id: script.id, title, body });
    await window.notch.store.updateSettings({ activeScriptId: script.id });
    window.notch.notch.present(script.id);
    toast("Starting the teleprompter in the notch");
  };
  const remove = async () => {
    if (confirm(`Delete “${title || "Untitled script"}”?`)) {
      await window.notch.store.deleteScript(script.id);
      toast("Script deleted");
    }
  };

  return (
    <>
      <header className="doc-top">
        <span className="save-state">{saved ? "Saved" : "Saving…"}</span>
        <button className="icon-btn" title="Delete script" onClick={remove}>
          <Trash2 size={16} />
        </button>
        <button className="btn primary" onClick={present} disabled={!body.trim()}>
          <Play size={13} fill="currentColor" /> Present
        </button>
      </header>
      <div className="doc-scroll">
        <article className="doc">
          <input
            className="doc-title"
            value={title}
            placeholder="Untitled script"
            onChange={(e) => {
              setTitle(e.target.value);
              queueSave({ title: e.target.value, body });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                setEditing(true);
              }
            }}
          />
          <div className="doc-meta">
            <span>{words} words</span>
            <span className="dot-sep" />
            <span>
              ≈ {formatDuration((words / pace) * 60)} at {pace} wpm
            </span>
            <div className="segmented" title="Reading pace without voice follow">
              {PACES.map((p) => (
                <button key={p} className={pace === p ? "on" : ""} onClick={() => window.notch.store.updateSettings({ prompter: { wpm: p } })}>
                  {p}
                </button>
              ))}
            </div>
          </div>
          {editing ? (
            <textarea
              ref={area}
              className="doc-edit"
              value={body}
              autoFocus
              placeholder={"Start writing, or paste your script here…\n\nLeave a blank line between paragraphs."}
              onChange={(e) => {
                setBody(e.target.value);
                queueSave({ title, body: e.target.value });
              }}
              onBlur={() => body.trim() && setEditing(false)}
              onKeyDown={(e) => e.key === "Escape" && body.trim() && setEditing(false)}
              spellCheck
            />
          ) : (
            <div className="doc-body" onClick={() => setEditing(true)} title="Click to edit">
              <ScriptBody text={body} />
            </div>
          )}
          <div className="doc-hint">
            Wrap words in <code>**double asterisks**</code> to highlight them while you read. Click the text to edit · Esc to preview.
          </div>
        </article>
      </div>
    </>
  );
}

// ======================= Notes =======================

function NotesPage({ notes }: { notes: Note[] }) {
  const [query, setQuery] = useState("");
  const list = notes.filter((n) => !query || n.text.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="page wide">
      <header className="page-head">
        <div>
          <h1>Notes</h1>
          <p className="sub">Dictate with Ctrl + Alt + J, or save answers from Luma.</p>
        </div>
        <div className="row">
          <label className="search inline">
            <Search size={14} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes" />
          </label>
          <button className="btn" onClick={() => window.notch.store.exportNotes()} disabled={!notes.length}>
            <Download size={14} /> Export
          </button>
        </div>
      </header>
      {list.length ? (
        <div className="notes-grid">
          {list.map((n) => (
            <article key={n.id} className="note-card">
              <div className="note-text">{n.text}</div>
              <footer>
                <span className="note-src">
                  {n.source === "voice" ? <Mic size={12} /> : n.source === "ai" ? <Sparkles size={12} /> : <NotebookPen size={12} />}
                  {new Date(n.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                </span>
                <span className="row">
                  <button className="icon-btn" title="Copy" onClick={() => { window.notch.system.writeClipboard(n.text); toast("Copied to clipboard"); }}>
                    <Copy size={14} />
                  </button>
                  <button className="icon-btn" title="Delete" onClick={() => window.notch.store.deleteNote(n.id)}>
                    <Trash2 size={14} />
                  </button>
                </span>
              </footer>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <Tile tone="yellow" size={44}>
            <NotebookPen />
          </Tile>
          <h2>{query ? "No matching notes" : "No notes yet"}</h2>
          <p>Press Ctrl + Alt + J anywhere and just start talking.</p>
        </div>
      )}
    </div>
  );
}

// ======================= Settings =======================

const THEMES: { id: Theme; label: string }[] = [
  { id: "midnight", label: "Midnight" },
  { id: "graphite", label: "Graphite" },
  { id: "glass", label: "Glass" },
  { id: "liquid", label: "Liquid Glass" },
];
const DOCK_LOOKS: { id: DockStyle; label: string }[] = [
  { id: "glass", label: "Glass" },
  { id: "midnight", label: "Midnight" },
  { id: "snow", label: "Snow" },
  { id: "aurora", label: "Aurora" },
  { id: "ember", label: "Ember" },
  { id: "neon", label: "Neon" },
  { id: "stars", label: "Stars" },
];
const ACCENTS: Accent[] = ["amber", "violet", "cyan", "rose", "lime"];
const LANGUAGES: [string, string][] = [
  ["en-US", "English (US)"],
  ["en-GB", "English (UK)"],
  ["en-IN", "English (India)"],
  ["en-AU", "English (Australia)"],
  ["hi-IN", "Hindi"],
  ["es-US", "Spanish (US)"],
  ["es-ES", "Spanish (Spain)"],
  ["fr-FR", "French"],
  ["de-DE", "German"],
  ["it-IT", "Italian"],
  ["pt-BR", "Portuguese (Brazil)"],
  ["ja-JP", "Japanese"],
  ["ko-KR", "Korean"],
  ["zh-CN", "Chinese (Mandarin)"],
];
const MODES: [AssistantMode, string][] = [
  ["general", "General"],
  ["creator", "Creator"],
  ["professional", "Work"],
  ["developer", "Developer"],
  ["student", "Study"],
  ["interview", "Interview practice"],
];

type SettingsTab = "general" | "notch" | "dock" | "ai" | "prompter" | "privacy" | "shortcuts";
const SETTINGS_TABS: { id: SettingsTab; label: string; icon: ReactNode }[] = [
  { id: "general", label: "General", icon: <Settings2 size={14} /> },
  { id: "notch", label: "Notch", icon: <MonitorSmartphone size={14} /> },
  { id: "dock", label: "Dock", icon: <AppWindow size={14} /> },
  { id: "ai", label: "AI & Voice", icon: <Sparkles size={14} /> },
  { id: "prompter", label: "Teleprompter", icon: <ScrollText size={14} /> },
  { id: "privacy", label: "Privacy", icon: <Shield size={14} /> },
  { id: "shortcuts", label: "Shortcuts", icon: <Keyboard size={14} /> },
];
/** Which tab holds each deep-linkable card. */
const TAB_OF_CARD: Record<string, SettingsTab> = { layout: "notch", ai: "ai", notchdrop: "ai", wake: "ai", calendar: "general", shortcuts: "shortcuts", dock: "dock" };

function SettingsPage({ settings: s, welcome, focus }: { settings: Settings; welcome: boolean; focus?: string }) {
  const [wake, setWake] = useState<WakeState>({ state: "off" });
  useEffect(() => {
    window.notch.wake.status().then(setWake);
    return window.notch.wake.onChange(setWake);
  }, []);
  const [tab, setTabState] = useState<SettingsTab>(() => {
    try {
      const t = localStorage.getItem("notchai.settingsTab") as SettingsTab | null;
      return t && SETTINGS_TABS.some((x) => x.id === t) ? t : "general";
    } catch {
      return "general";
    }
  });
  const setTab = (t: SettingsTab) => {
    setTabState(t);
    try {
      localStorage.setItem("notchai.settingsTab", t);
    } catch {
      /* storage unavailable */
    }
  };
  // A deep link (e.g. "open the AI settings") switches to the tab that holds that card, then scrolls to it.
  useEffect(() => {
    if (!focus) return;
    const t = TAB_OF_CARD[focus];
    if (t) setTab(t);
    const id = setTimeout(() => document.getElementById(focus)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    return () => clearTimeout(id);
  }, [focus]);
  const update = window.notch.store.updateSettings;
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [shortcuts, setShortcuts] = useState<{ accelerator: string; label: string; registered: boolean }[]>([]);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    window.notch.system.displays().then(setDisplays);
    window.notch.system.shortcuts().then(setShortcuts);
  }, []);

  const target = displays.find((d) => d.id === s.displayId) ?? displays.find((d) => d.internal) ?? displays.find((d) => d.primary);
  const cal = (target && s.calibration[String(target.id)]) || { x: 0, y: 0 };
  const setCal = (patch: Partial<{ x: number; y: number }>) => target && update({ calibration: { ...s.calibration, [String(target.id)]: { ...cal, ...patch } } });

  const test = async () => {
    setTesting(true);
    setHealth(await window.notch.ai.health());
    setTesting(false);
  };

  return (
    <div className="page settings">
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="sub">Everything you create stays on this PC.</p>
        </div>
      </header>

      <nav className="set-tabs" role="tablist" aria-label="Settings sections">
        {SETTINGS_TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
            {t.icon}
            {t.label}
          </button>
        ))}
      </nav>

      {welcome && (
        <div className="welcome">
          <Sparkles size={18} className="accent" />
          <div>
            <b>Welcome to NotchAI.</b> Your notch lives at the top-centre of your laptop screen, right under the webcam. Hover it to open, or
            press <kbd>Ctrl Alt N</kbd>. Try <kbd>Ctrl Alt P</kbd> for the teleprompter and <kbd>Ctrl Alt A</kbd> to ask Luma anything.
          </div>
        </div>
      )}

      {tab === "notch" && <SignalsCard s={s} />}
      {tab === "notch" && <PulseCard s={s} />}

      {tab === "notch" && (
        <Card icon={<MonitorSmartphone />} tone="graphite" title="Notch & camera">
          <Row label="Screen" hint="The notch sits on the screen with your webcam. Automatic picks your laptop's built-in display.">
            <select value={s.displayId ?? "auto"} onChange={(e) => update({ displayId: e.target.value === "auto" ? null : Number(e.target.value) })}>
              <option value="auto">Automatic (built-in screen)</option>
              {displays.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label} — {d.bounds.width}×{d.bounds.height}
                  {d.internal ? " · built-in" : ""}
                  {d.primary ? " · primary" : ""}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Line up with camera" hint="Nudge the notch until it sits directly under your lens.">
            <div className="row">
              <input type="range" min={-400} max={400} step={2} value={cal.x} onChange={(e) => setCal({ x: Number(e.target.value) })} />
              <span className="value">{cal.x > 0 ? `+${cal.x}` : cal.x}px</span>
              <button className="btn sm" onClick={() => setCal({ x: 0, y: 0 })} disabled={!cal.x && !cal.y}>
                Center
              </button>
            </div>
          </Row>
          <Row label="Open the notch" hint={s.hoverToExpand ? "The notch expands as soon as the pointer rests on it." : "The notch opens only when you click it."}>
            <div className="segmented">
              <button className={!s.hoverToExpand ? "on" : ""} onClick={() => update({ hoverToExpand: false })}>
                On click
              </button>
              <button className={s.hoverToExpand ? "on" : ""} onClick={() => update({ hoverToExpand: true })}>
                On hover
              </button>
            </div>
          </Row>
        </Card>
      )}

      {tab === "privacy" && (
        <Card icon={<Shield />} tone="blue" title="Privacy">
          <Row label="Hide from screen share & recordings" hint="Teams, Zoom, Meet, OBS and screenshots won't see the notch. Only you will.">
            <Toggle on={s.hideFromCapture} onChange={(v) => update({ hideFromCapture: v })} />
          </Row>
          <Row label="Meeting detection" hint="Notices when a Google Meet, Teams or Zoom call is going on and shows it in the notch. It only reads the titles of open call windows and which apps are using the microphone. Off by default.">
            <Toggle
              on={s.meetingDetect}
              onChange={(v) => {
                update({ meetingDetect: v });
                window.setTimeout(() => void window.notch.tool.invoke("meetwatch:poke"), 300);
              }}
            />
          </Row>
          <Row
            label="Take notes automatically"
            hint={s.meetingDetect ? "When a call starts, the notch hears the PC's sound and keeps a live transcript. When the call ends it writes notes and saves them to Notes. The sound is sent to NotchAI's speech service only during the call." : "Turn on Meeting detection first."}
          >
            <Toggle on={s.meetingDetect && s.meetingAutoNotes} onChange={(v) => s.meetingDetect && update({ meetingAutoNotes: v })} />
          </Row>
          <Row
            label="Microphone"
            hint="Audio is streamed to Amazon Transcribe only while the glow is on (teleprompter voice follow, Ask Luma, dictation). Nothing is recorded or stored."
          >
            <span className="pill-note">
              <Mic size={12} /> On demand only
            </span>
          </Row>
          <Row label="Save Luma conversations" hint="Kept on this PC only, so you can continue them later from History. Turning this off deletes saved conversations.">
            <Toggle on={s.saveHistory} onChange={(v) => update({ saveHistory: v })} />
          </Row>
          <Row label="Delete all data" hint="Removes every script, note, conversation, setting, API key and calendar link stored on this PC.">
            <button className="btn danger" onClick={() => window.notch.store.deleteAll()}>
              <Trash2 size={14} /> Delete everything
            </button>
          </Row>
        </Card>
      )}

      {tab === "notch" && (
        <Card icon={<Palette />} tone="purple" title="Appearance">
          <Row
            label="Theme"
            hint={
              s.theme === "liquid"
                ? s.hideFromCapture
                  ? "Liquid Glass bends the real desktop behind the notch. Rendering stays on your GPU; nothing is recorded."
                  : "Liquid Glass needs “Hide from screen share & recordings” on; until then it shows frosted glass."
                : undefined
            }
          >
            <div className="segmented">
              {THEMES.map((t) => (
                <button key={t.id} className={s.theme === t.id ? "on" : ""} onClick={() => update({ theme: t.id })}>
                  {t.label}
                </button>
              ))}
            </div>
          </Row>
          <Row label="Accent" hint="Used for the voice glow and highlights.">
            <div className="swatches">
              {ACCENTS.map((a) => (
                <button key={a} data-accent={a} className={`swatch ${s.accent === a ? "on" : ""}`} onClick={() => update({ accent: a })} title={a} />
              ))}
            </div>
          </Row>
          <Row label={s.theme === "liquid" ? "Glass tint" : "Opacity"}>
            <div className="row">
              <input type="range" min={0.6} max={1} step={0.02} value={s.opacity} onChange={(e) => update({ opacity: Number(e.target.value) })} />
              <span className="value">{Math.round(s.opacity * 100)}%</span>
            </div>
          </Row>
        </Card>
      )}

      {tab === "notch" && (
        <Card id="tiles" icon={<LayoutDashboard />} tone="purple" title="Home tiles">
          <TilesSettings s={s} />
        </Card>
      )}

      {tab === "notch" && (
        <Card id="look" icon={<Sparkles />} tone="purple" title="Notch look">
          <NotchLookSettings s={s} />
        </Card>
      )}

      {tab === "notch" && (
        <Card id="layout" icon={<LayoutDashboard />} tone="mint" title="Notch layout">
          <LayoutSettings s={s} />
        </Card>
      )}

      {tab === "prompter" && (
        <Card icon={<ScrollText />} tone="orange" title="Teleprompter">
          <Row label="Voice follow" hint="Scrolls as you speak, waits when you pause, catches up if you skip ahead.">
            <Toggle on={s.prompter.voiceFollow} onChange={(v) => update({ prompter: { voiceFollow: v } })} />
          </Row>
          <Row label="Pace without voice follow">
            <div className="row">
              <input type="range" min={60} max={260} step={5} value={s.prompter.wpm} onChange={(e) => update({ prompter: { wpm: Number(e.target.value) } })} />
              <span className="value">{s.prompter.wpm} wpm</span>
            </div>
          </Row>
          <Row label="Text size">
            <div className="row">
              <input type="range" min={16} max={48} step={1} value={s.prompter.fontSize} onChange={(e) => update({ prompter: { fontSize: Number(e.target.value) } })} />
              <span className="value">{s.prompter.fontSize}px</span>
            </div>
          </Row>
          <Row label="Alignment">
            <div className="segmented">
              {(["left", "center"] as const).map((a) => (
                <button key={a} className={s.prompter.align === a ? "on" : ""} onClick={() => update({ prompter: { align: a } })}>
                  {a === "left" ? "Left" : "Center"}
                </button>
              ))}
            </div>
          </Row>
          <Row label="Width">
            <div className="segmented">
              {(["compact", "wide"] as const).map((w) => (
                <button key={w} className={s.prompter.width === w ? "on" : ""} onClick={() => update({ prompter: { width: w } })}>
                  {w === "compact" ? "Compact" : "Wide"}
                </button>
              ))}
            </div>
          </Row>
          <Row label="Countdown">
            <div className="segmented">
              {[0, 3, 5].map((c) => (
                <button key={c} className={s.prompter.countdown === c ? "on" : ""} onClick={() => update({ prompter: { countdown: c } })}>
                  {c ? `${c}s` : "Off"}
                </button>
              ))}
            </div>
          </Row>
          <Row label="Mirror text" hint="For beam-splitter teleprompter glass.">
            <Toggle on={s.prompter.mirror} onChange={(v) => update({ prompter: { mirror: v } })} />
          </Row>
        </Card>
      )}

      {tab === "ai" && (
        <Card id="ai" icon={<Sparkles />} tone="indigo" title="AI model">
          <ProviderSettings settings={s} />
        </Card>
      )}

      {tab === "ai" && (
        <Card id="notchdrop" icon={<FileUp />} tone="teal" title="NotchDrop">
          <DropSettingsPanel s={s} />
        </Card>
      )}

      {tab === "ai" && (
        <Card id="wake" icon={<AudioLines />} tone="pink" title="“Hey Luma”">
          <Row
            label="Listen for “Hey Luma”"
            hint="Uses Windows' built-in offline speech recognition. Listening happens entirely on this PC; nothing is sent anywhere until you say the wake phrase. Try “Hey Luma, set a timer for 10 minutes”."
          >
            <Toggle on={s.wakeWord} onChange={(v) => update({ wakeWord: v })} />
          </Row>
          {s.wakeWord && (
            <Row label="Status">
              <span className={`status ${wake.state === "listening" ? "ok" : wake.state === "error" ? "bad" : ""}`}>
                {wake.state === "listening" ? <CheckCircle2 size={14} /> : wake.state === "error" ? <XCircle size={14} /> : <RefreshCw size={14} />}
                {wake.state === "listening" ? "Listening for “Hey Luma”" : wake.state === "error" ? wake.message ?? "Couldn't start" : "Starting…"}
              </span>
            </Row>
          )}
          <Row label="Things you can say" hint="These work typed or spoken, with any AI provider, and run instantly on your PC.">
            <div className="examples">
              {["Save this", "Note that the demo moved to Friday", "Set a timer for 5 minutes", "Play lofi beats on Spotify", "Pause the music", "Open Calculator", "Open my notes"].map((x) => (
                <span key={x} className="pill-note">
                  {x}
                </span>
              ))}
            </div>
          </Row>
        </Card>
      )}

      {tab === "general" && (
        <Card id="calendar" icon={<CalendarDays />} tone="red" title="Calendar">
          <CalendarSettings />
        </Card>
      )}

      {tab === "ai" && (
        <Card icon={<Bot />} tone="green" title="Voice & AI">
          <Row label="Spoken language">
            <select value={s.language} onChange={(e) => update({ language: e.target.value })}>
              {LANGUAGES.map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Luma's mode" hint="Changes how Luma answers. You can also switch from the notch.">
            <select value={s.assistantMode} onChange={(e) => update({ assistantMode: e.target.value as AssistantMode })}>
              {MODES.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </Row>
          <Row label="NotchAI cloud" hint="Runs your voice transcription and the built-in AI models. Uses your account, so there's nothing to configure.">
            <div className="row">
              <button className="btn sm" onClick={test} disabled={testing}>
                {testing ? "Testing…" : "Test connection"}
              </button>
              {health &&
                (health.ok ? (
                  <span className="status ok">
                    <CheckCircle2 size={14} /> Connected · {health.models?.[0]}
                  </span>
                ) : (
                  <span className="status bad">
                    <XCircle size={14} /> {health.error}
                  </span>
                ))}
            </div>
          </Row>
        </Card>
      )}

      {tab === "shortcuts" && (
        <Card id="shortcuts" icon={<Keyboard />} tone="gray" title="Keyboard shortcuts">
          <div className="shortcuts">
            {shortcuts.map((k) => (
              <div key={k.accelerator} className="shortcut">
                <span>{k.label}</span>
                <span className="keys">
                  {!k.registered && (
                    <span className="status bad" title="Another app is already using this shortcut">
                      <TriangleAlert size={12} /> in use
                    </span>
                  )}
                  {k.accelerator
                    .replace("Control", "Ctrl")
                    .split("+")
                    .map((part) => (
                      <kbd key={part} className="key">
                        {part === "Up" ? "↑" : part === "Down" ? "↓" : part}
                      </kbd>
                    ))}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === "dock" && (
        <Card id="dock" icon={<AppWindow />} tone="blue" title="Dock">
          <Row label="Show the dock" hint="Show a dock with your pinned and running apps at the bottom of the screen. The Windows taskbar auto-hides while it's on and comes back when you turn it off.">
            <Toggle on={s.dock} onChange={(v) => update({ dock: v })} />
          </Row>
          {s.dock && (
            <Row label="Style" hint="Glass or Midnight are calm; Snow, Aurora, Ember, Neon and Stars are animated and react when you hover.">
              <div className="segmented" style={{ flexWrap: "wrap" }}>
                {DOCK_LOOKS.map((t) => (
                  <button key={t.id} className={s.dockStyle === t.id ? "on" : ""} onClick={() => update({ dockStyle: t.id })}>
                    {t.label}
                  </button>
                ))}
              </div>
            </Row>
          )}
          {s.dock && (
            <Row label="Icon size" hint="How big the dock's icons are. It shows the apps you've pinned to the Windows taskbar.">
              <div className="row">
                <input type="range" min={32} max={72} step={2} value={s.dockSize} onChange={(e) => update({ dockSize: Number(e.target.value) })} />
                <span className="value">{s.dockSize}px</span>
              </div>
            </Row>
          )}
        </Card>
      )}

      {tab === "general" && (
        <Card icon={<RefreshCw />} tone="green" title="Updates">
          <UpdateRow />
        </Card>
      )}

      {tab === "general" && (
        <Card icon={<Settings2 />} tone="gray" title="General">
          <Row label="Launch at login" hint="Start NotchAI quietly in the tray when you sign in to Windows.">
            <Toggle on={s.launchAtLogin} onChange={(v) => update({ launchAtLogin: v })} />
          </Row>
          <Row label="Morning hello" hint="The first time you open your laptop each morning, the notch greets you with a friendly hello.">
            <button className="btn sm" onClick={() => void window.notch.tool.invoke("hello:preview")}>
              Preview
            </button>
            <Toggle on={s.morningHello} onChange={(v) => update({ morningHello: v })} />
          </Row>
        </Card>
      )}
    </div>
  );
}

// ======================= Notch layout =======================

function TilesSettings({ s }: { s: Settings }) {
  const update = window.notch.store.updateSettings;
  const { order, hidden } = sanitizeTiles(s.tiles);
  const names = new Map(TILE_CATALOG.map((t) => [t.key, t.name]));
  // Tiles the user built are not in the catalogue; they are kept (as "Custom tile") so saving never drops them.
  const all = [...new Set([...TILE_CATALOG.map((t) => t.key), ...order, ...hidden])];
  const visible = visibleKeys(all, s.tiles);
  const removed = hidden.filter((k) => all.includes(k));
  const pages = pagesOf(visible);
  const nameOf = (k: string) => names.get(k) ?? "Custom tile";
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const save = (next: string[], nextHidden: string[] = hidden) => update({ tiles: toLayout(next, nextHidden) });
  const remove = (k: string) => save(visible.filter((x) => x !== k), [...hidden.filter((x) => x !== k), k]);
  // A tile switched back on lands at the end of the board.
  const restore = (k: string) => save([...visible, k], hidden.filter((x) => x !== k));
  const drop = (target: string) => {
    if (drag && drag !== target) save(moveOnto(visible, drag, target));
    setDrag(null);
    setOver(null);
  };

  return (
    <>
      <div className="setting-row stacked">
        <div className="setting-label">
          <span>Arrange the open notch</span>
          <small>
            Drag a tile by its handle, use the arrows, or pick a page. Page 1 is the first thing you see. You can also press the pencil in the open notch and drag tiles there.
          </small>
        </div>
      </div>
      {pages.map((keys, pi) => (
        <div key={pi} className="tile-page">
          <div
            className={`tile-page-head${over === `page:${pi}` ? " over" : ""}`}
            onDragOver={(e) => drag && (e.preventDefault(), setOver(`page:${pi}`))}
            onDrop={(e) => {
              e.preventDefault();
              if (drag) save(moveToPage(visible, drag, pi));
              setDrag(null);
              setOver(null);
            }}
          >
            Page {pi + 1}
            <small>{pi === 0 ? "Shown first" : ""}</small>
          </div>
          {keys.map((k) => {
            const i = visible.indexOf(k);
            return (
              <div
                key={k}
                className={`tile-row${drag === k ? " dragging" : ""}${over === k ? " over" : ""}`}
                draggable
                onDragStart={(e) => {
                  setDrag(k);
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", k);
                }}
                onDragEnd={() => (setDrag(null), setOver(null))}
                onDragOver={(e) => drag && (e.preventDefault(), setOver(k))}
                onDrop={(e) => (e.preventDefault(), drop(k))}
              >
                <GripVertical size={16} className="tile-grip" aria-hidden />
                <span className="tile-name">{nameOf(k)}</span>
                <select className="tile-page-sel" aria-label={`Page for ${nameOf(k)}`} value={pi} onChange={(e) => save(moveToPage(visible, k, Number(e.target.value)))}>
                  {pages.map((_, n) => (
                    <option key={n} value={n}>
                      Page {n + 1}
                    </option>
                  ))}
                  {pages[pages.length - 1].length > 1 || pages[pages.length - 1][0] !== k ? <option value={pages.length}>New page</option> : null}
                </select>
                <button className="btn sm" title="Move up" aria-label={`Move ${nameOf(k)} up`} disabled={i === 0} onClick={() => save(nudge(visible, k, -1))}>
                  <ChevronUp size={14} />
                </button>
                <button className="btn sm" title="Move down" aria-label={`Move ${nameOf(k)} down`} disabled={i === visible.length - 1} onClick={() => save(nudge(visible, k, 1))}>
                  <ChevronDown size={14} />
                </button>
                <button className="btn sm ghost" title="Remove from the notch" aria-label={`Remove ${nameOf(k)}`} onClick={() => remove(k)}>
                  <X size={14} />
                </button>
              </div>
            );
          })}
        </div>
      ))}
      {removed.length > 0 && (
        <div className="tile-page">
          <div className="tile-page-head">
            Removed<small>Not shown in the notch</small>
          </div>
          {removed.map((k) => (
            <div key={k} className="tile-row removed">
              <span className="tile-name">{nameOf(k)}</span>
              <button className="btn sm" onClick={() => restore(k)}>
                <Plus size={13} /> Add back
              </button>
            </div>
          ))}
        </div>
      )}
      <Row label="Reset" hint="Back to the original arrangement with every tile shown.">
        <button className="btn sm" disabled={!order.length && !hidden.length} onClick={() => update({ tiles: { order: [], hidden: [] } })}>
          Reset tiles
        </button>
      </Row>
    </>
  );
}

const SHAPE_CARDS: { id: NotchShape; name: string; hint: string }[] = [
  { id: "notch", name: "Notch", hint: "Grows out of the screen edge" },
  { id: "island", name: "Island", hint: "A pill floating just below the edge" },
  { id: "line", name: "Line", hint: "A slim bar until you open it" },
];
const EDGE_CARDS: { id: EdgeLight; name: string; hint: string }[] = [
  { id: "off", name: "Off", hint: "No light" },
  { id: "soft", name: "Soft glow", hint: "A calm light around the edge" },
  { id: "breathe", name: "Breathe", hint: "The glow swells and fades" },
  { id: "comet", name: "Comet", hint: "One light travels along the outline" },
];

/** A tiny drawing of the notch for the shape cards. */
function ShapePreview({ shape }: { shape: NotchShape }) {
  const base = { background: "#000", border: "1px solid rgba(255,255,255,.14)", margin: "0 auto" } as const;
  const box =
    shape === "notch" ? { ...base, width: 54, height: 16, borderTop: "none", borderRadius: "0 0 10px 10px" } : shape === "island" ? { ...base, width: 54, height: 14, borderRadius: 8, marginTop: 5 } : { ...base, width: 54, height: 4, borderTop: "none", borderRadius: "0 0 3px 3px" };
  return (
    <div style={{ height: 28, borderTop: "1px solid rgba(255,255,255,.2)" }}>
      <div style={box} />
    </div>
  );
}

function NotchLookSettings({ s }: { s: Settings }) {
  const update = window.notch.store.updateSettings;
  const look = notchLook(s.layout);
  const card = (on: boolean) => ({ textAlign: "left" as const, padding: 10, borderRadius: 12, border: `1px solid ${on ? "var(--accent)" : "rgba(255,255,255,.12)"}`, background: on ? "rgba(255,255,255,.07)" : "rgba(255,255,255,.03)", color: "inherit", cursor: "pointer" });
  return (
    <>
      <Row label="Shape" hint="How the notch sits on screen. Island floats below the edge; Line shrinks to a thin bar when closed.">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, width: "100%" }}>
          {SHAPE_CARDS.map((c) => (
            <button key={c.id} type="button" style={card(look.shape === c.id)} aria-pressed={look.shape === c.id} onClick={() => update({ layout: { shape: c.id } })}>
              <ShapePreview shape={c.id} />
              <b style={{ display: "block", marginTop: 6 }}>{c.name}</b>
              <small style={{ opacity: 0.65 }}>{c.hint}</small>
            </button>
          ))}
        </div>
      </Row>
      <Row label="Edge light" hint="A soft light along the notch's outline, in your accent colour.">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, width: "100%" }}>
          {EDGE_CARDS.map((c) => (
            <button key={c.id} type="button" style={card(look.edge === c.id)} aria-pressed={look.edge === c.id} onClick={() => update({ layout: { edge: c.id } })}>
              <b style={{ display: "block" }}>{c.name}</b>
              <small style={{ opacity: 0.65 }}>{c.hint}</small>
            </button>
          ))}
        </div>
      </Row>
      <Row label="Size" hint="Scales the whole notch, open and closed.">
        <div className="row">
          <input type="range" min={SCALE_MIN} max={SCALE_MAX} step={0.05} value={look.scale} onChange={(e) => update({ layout: { scale: Number(e.target.value) } })} />
          <span className="value">{Math.round(look.scale * 100)}%</span>
          {look.scale !== 1 && (
            <button className="btn sm" onClick={() => update({ layout: { scale: 1 } })}>
              Reset
            </button>
          )}
        </div>
      </Row>
    </>
  );
}

function LayoutSettings({ s }: { s: Settings }) {
  const update = window.notch.store.updateSettings;
  const L = s.layout;
  return (
    <>
      <div className="setting-row stacked">
        <div className="setting-label">
          <span>Tiles</span>
          <small>The open notch is a swipeable board of tiles: teleprompter, weather, reminders, timer, clipboard, search and more. Scroll or use the dots to change page; build your own from the “+” tile.</small>
        </div>
      </div>
      <Row label="Time in the closed notch" hint="Shows the time beside the camera when nothing else is playing.">
        <Toggle on={L.idleClock} onChange={(v) => update({ layout: { idleClock: v } })} />
      </Row>
      <Row label="Date in the closed notch">
        <Toggle on={L.idleDate} onChange={(v) => update({ layout: { idleDate: v } })} />
      </Row>
      <Row label="24-hour clock">
        <Toggle on={L.clock24h} onChange={(v) => update({ layout: { clock24h: v } })} />
      </Row>
    </>
  );
}

// ======================= NotchDrop =======================

function DropSettingsPanel({ s }: { s: Settings }) {
  const update = window.notch.store.updateSettings;
  const [dir, setDir] = useState("");
  const [usage, setUsage] = useState<DropUsageSummary | null>(null);
  const [cleared, setCleared] = useState<string | null>(null);
  useEffect(() => {
    void window.notch.drop.outputDir().then(setDir);
    void window.notch.drop.usage().then(setUsage);
  }, [s.drop.outputDir]);
  const ocrChoices = [...OCR_LANGUAGES, { value: "eng+hin", label: "English + Hindi" }];
  return (
    <>
      <Row label="How it works" hint="Drag any file onto the notch (or open the notch and choose one). NotchDrop identifies it and offers actions: convert, compress, OCR, summarise, translate, transcribe, extract, ask AI.">
        <span className="pill-note">
          <FileUp size={12} /> Drag onto the notch
        </span>
      </Row>
      <Row label="Save files to" hint={dir}>
        <div className="row">
          <button className="btn sm" onClick={() => void window.notch.drop.openOutputDir()}>
            Open
          </button>
          <button className="btn sm" onClick={() => void window.notch.drop.chooseFolder("output")}>
            Change…
          </button>
          {s.drop.outputDir && (
            <button className="btn sm" onClick={() => update({ drop: { outputDir: "" } })}>
              Reset
            </button>
          )}
        </div>
      </Row>
      <Row
        label="Ask before using the cloud"
        hint="Images, PDF text extraction, OCR, conversions, ZIP and background removal run on this PC. Summaries, translation, Q&A and transcription send the file's text or audio to the AI model / Amazon Transcribe — NotchDrop asks first unless you turn this off."
      >
        <Toggle on={s.drop.cloudConsent === "ask"} onChange={(v) => update({ drop: { cloudConsent: v ? "ask" : "always" } })} />
      </Row>
      <Row label="OCR language" hint="Language of text in images and scanned PDFs. Language data downloads once on first use.">
        <select value={s.drop.ocrLanguages} onChange={(e) => update({ drop: { ocrLanguages: e.target.value } })}>
          {ocrChoices.map((l) => (
            <option key={l.value} value={l.value}>
              {l.label}
            </option>
          ))}
        </select>
      </Row>
      <Row label="Translate to" hint="Default target language for translations.">
        <select value={s.drop.translateTo} onChange={(e) => update({ drop: { translateTo: e.target.value } })}>
          {TRANSLATE_LANGUAGES.map((l) => (
            <option key={l.value} value={l.value}>
              {l.label}
            </option>
          ))}
        </select>
      </Row>
      <Row label="AI usage this month" hint="NotchDrop requests and tokens on this PC. Counts only; no content is kept.">
        <span className="status">
          {usage ? `${usage.requests} requests · ${(usage.inputTokens + usage.outputTokens).toLocaleString()} tokens` : "…"}
        </span>
      </Row>
      <Row label="Temporary files" hint="Working files are deleted after every job. Clear anything left over (e.g. after a crash) and close open document chats.">
        <div className="row">
          <button
            className="btn sm"
            onClick={async () => {
              const freed = await window.notch.drop.clearTemp();
              setCleared(freed > 0 ? `Freed ${(freed / 1024 / 1024).toFixed(1)} MB` : "Nothing to clear");
            }}
          >
            <Trash2 size={13} /> Clear
          </button>
          {cleared && <span className="status ok">{cleared}</span>}
        </div>
      </Row>
    </>
  );
}

// ======================= Calendar =======================

function CalendarSettings() {
  const cal = useCalendar();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    setBusy(true);
    setError(null);
    const r = await window.notch.calendar.add(url);
    setBusy(false);
    if (r.ok) setUrl("");
    else setError(r.error ?? "Couldn't add that calendar.");
  };
  return (
    <>
      <Row
        label="Calendar links"
        hint="Paste your calendar's private iCal (.ics) address. It's stored encrypted on this PC and only used to read your events. Your next event shows in the notch."
      >
        <div className="col">
          {cal?.feeds.map((f) => (
            <div key={f.index} className="feed-row">
              <span className={`status ${f.ok ? "ok" : "bad"}`}>
                {f.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                <b>{f.label}</b>
              </span>
              <small>{f.ok ? `${f.count} event${f.count === 1 ? "" : "s"} this week` : f.error}</small>
              <button className="icon-btn" title="Remove" onClick={() => window.notch.calendar.remove(f.index)}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <div className="row">
            <input
              className="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && url.trim() && !busy && add()}
              placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
              spellCheck={false}
            />
            <button className="btn sm" onClick={add} disabled={!url.trim() || busy}>
              {busy ? "Checking…" : "Add"}
            </button>
          </div>
          {error && <span className="status bad">{error}</span>}
          {!!cal?.feeds.length && (
            <div className="row">
              <button className="btn sm" onClick={() => window.notch.calendar.refresh()}>
                <RefreshCw size={13} /> Refresh now
              </button>
              {cal.lastSync > 0 && <small className="muted">Synced {new Date(cal.lastSync).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</small>}
            </div>
          )}
        </div>
      </Row>
      <details className="how">
        <summary>Where do I find this link?</summary>
        <ul>
          <li>
            <b>Google Calendar</b>: calendar.google.com → Settings → pick your calendar → Integrate calendar → “Secret address in iCal format”.
          </li>
          <li>
            <b>Outlook / Microsoft 365</b>: outlook.com → Settings → Calendar → Shared calendars → Publish a calendar → copy the ICS link.
          </li>
          <li>
            <b>iCloud</b>: Calendar app → share calendar → Public Calendar → copy the link (webcal:// works).
          </li>
        </ul>
      </details>
    </>
  );
}

// ======================= History =======================

const MODE_LABEL: Record<string, string> = Object.fromEntries(MODES);

function HistoryPage({ conversations, saving }: { conversations: Conversation[]; saving: boolean }) {
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(conversations[0]?.id ?? null);
  const q = query.toLowerCase();
  const list = conversations.filter((c) => !q || c.title.toLowerCase().includes(q) || c.turns.some((t) => t.text.toLowerCase().includes(q)));
  const current = list.find((c) => c.id === openId) ?? list[0];
  return (
    <div className="page wide">
      <header className="page-head">
        <div>
          <h1>History</h1>
          <p className="sub">{saving ? "Your Luma conversations, saved on this PC." : "Saving is off. Turn on “Save Luma conversations” in Settings → Privacy."}</p>
        </div>
        <div className="row">
          <label className="search inline">
            <Search size={14} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search conversations" />
          </label>
          <button
            className="btn danger"
            disabled={!conversations.length}
            onClick={() => confirm("Delete all saved conversations?") && window.notch.store.deleteConversation()}
          >
            <Trash2 size={14} /> Clear all
          </button>
        </div>
      </header>
      {current ? (
        <div className="history">
          <nav className="history-list">
            {list.map((c) => (
              <button key={c.id} className={`history-item ${c.id === current.id ? "on" : ""}`} onClick={() => setOpenId(c.id)}>
                <span className="history-title">{c.title || "Conversation"}</span>
                <span className="history-meta">
                  {new Date(c.updatedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · {c.turns.length} messages
                </span>
              </button>
            ))}
          </nav>
          <article className="history-view">
            <header className="row">
              <div className="history-head">
                <h2>{current.title || "Conversation"}</h2>
                <small className="muted">
                  {MODE_LABEL[current.mode] ?? current.mode}
                  {current.model ? ` · ${current.model}` : ""}
                </small>
              </div>
              <button className="btn sm primary" onClick={() => window.notch.store.continueConversation(current.id)}>
                <MessageSquareText size={13} /> Continue in notch
              </button>
              <button className="icon-btn" title="Delete" onClick={() => window.notch.store.deleteConversation(current.id)}>
                <Trash2 size={14} />
              </button>
            </header>
            <div className="history-turns">
              {current.turns.map((t, i) =>
                t.role === "user" ? (
                  <div key={i} className="h-q">
                    {t.text}
                  </div>
                ) : (
                  <div key={i} className="h-a">
                    <Markdown text={t.text} />
                  </div>
                ),
              )}
            </div>
          </article>
        </div>
      ) : (
        <div className="empty-state">
          <Tile tone="purple" size={44}>
            <History />
          </Tile>
          <h2>{query ? "No matching conversations" : "No conversations yet"}</h2>
          <p>Ask Luma something with Alt + A. It'll show up here.</p>
        </div>
      )}
    </div>
  );
}

// ======================= Account =======================

const EVENT_LABEL: Record<string, string> = {
  login: "Signed in",
  login_failed: "Failed sign-in attempt",
  login_unverified: "Sign-in before email verification",
  app_authorized: "Authorized the NotchAI app",
  app_token_issued: "NotchAI app signed in",
  app_token_failed: "NotchAI app sign-in failed",
  logout: "Signed out",
  password_reset_requested: "Password reset requested",
  password_reset: "Password changed",
  signup_confirmed: "Email verified",
  chat: "Asked Luma",
  voice_session: "Started voice",
  sync_push: "Synced changes",
  data_deleted: "Cloud data deleted",
  rate_limited: "Rate limited",
};

function AccountPage({ auth, onTour, onBilling, plan }: { auth: Extract<AuthState, { status: "signed-in" }>; onTour: () => void; onBilling: () => void; plan: PlanId }) {
  const user: AccountUser = auth.user;
  const [events, setEvents] = useState<ActivityEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const sync = auth.sync;

  const load = () => window.notch.account.activity().then(setEvents).catch(() => setError("Couldn't load your activity."));
  useEffect(() => {
    void load();
  }, []);

  const remove = async () => {
    setBusy(true);
    setDeleteError(null);
    const r = await window.notch.account.deleteAccount(password);
    setBusy(false);
    if (!r.ok) setDeleteError(r.error ?? "Couldn't delete the account.");
  };

  return (
    <div className="page settings">
      <header className="page-head">
        <div>
          <h1>Account</h1>
          <p className="sub">Signed in as {user.email}</p>
        </div>
      </header>

      <div className="s-group bill-current">
        <span className="avatar" style={{ width: 44, height: 44, fontSize: 15 }}>
          {initials(user.email)}
        </span>
        <div>
          <h3>{user.email}</h3>
          <p>{PLAN_LABEL[plan]} plan</p>
        </div>
        <div className="row">
          <button className="btn" onClick={onBilling}>
            <CreditCard size={14} /> {plan === "free" ? "Upgrade" : "Manage plan"}
          </button>
        </div>
      </div>

      <Card icon={<Cloud />} tone="blue" title="Your data">
        <Row label="Cloud sync" hint="Scripts, notes, conversations and appearance settings are saved to your account and follow you to any PC. API keys and calendar links stay on this PC.">
          <div className="row">
            <span className={`status ${sync.state === "idle" ? "ok" : sync.state === "error" ? "bad" : ""}`}>
              {sync.state === "syncing" ? "Syncing…" : sync.state === "offline" ? "Offline. Will sync when you're back online." : sync.state === "error" ? sync.error : sync.lastSync ? `Up to date · ${new Date(sync.lastSync).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` : "Up to date"}
            </span>
            <button className="btn sm" onClick={() => window.notch.account.syncNow()} disabled={sync.state === "syncing"}>
              Sync now
            </button>
          </div>
        </Row>
        <Row label="Walkthrough" hint="A quick tour of everything NotchAI can do.">
          <button className="btn sm" onClick={onTour}>
            Replay walkthrough
          </button>
        </Row>
        <Row label="Sign out" hint="Your data stays safe in your account. Nobody else signing in on this PC can see it.">
          <button className="btn" onClick={() => window.notch.auth.signOut()}>
            <LogOut size={14} /> Sign out
          </button>
        </Row>
      </Card>

      <Card icon={<ShieldCheck />} tone="green" title="Recent security activity">
        {error && <span className="status bad">{error}</span>}
        {!events && !error && <span className="muted">Loading…</span>}
        {events && !events.length && <span className="muted">Nothing yet.</span>}
        {events && events.length > 0 && (
          <ul className="activity">
            {events.slice(0, 25).map((e, i) => (
              <li key={i} className={e.ok ? "" : "bad"}>
                <span className="act-name">{EVENT_LABEL[e.event] ?? e.event.replace(/_/g, " ")}</span>
                <span className="act-meta">
                  {new Date(e.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                  {e.ip ? ` · ${e.ip}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
        <small className="muted">If you see something you don't recognise, change your password from the sign-in page.</small>
      </Card>

      <Card icon={<Trash2 />} tone="red" title="Delete account">
        <Row label="Delete my account and data" hint="Permanently removes your account and everything saved to it, on all devices. This can't be undone.">
          {!confirming ? (
            <button className="btn danger" onClick={() => setConfirming(true)}>
              <Trash2 size={14} /> Delete account
            </button>
          ) : (
            <div className="col">
              <input className="text" type="password" placeholder="Enter your password to confirm" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
              {deleteError && <span className="status bad">{deleteError}</span>}
              <div className="row">
                <button className="btn danger" onClick={remove} disabled={!password || busy}>
                  {busy ? "Deleting…" : "Delete forever"}
                </button>
                <button className="btn" onClick={() => { setConfirming(false); setPassword(""); setDeleteError(null); }}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </Row>
      </Card>
    </div>
  );
}
