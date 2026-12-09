import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, Check, Copy, Eye, EyeOff, History, Mic, NotebookPen, Plus, Presentation, ScrollText, Sparkles, Square, TriangleAlert, X } from "lucide-react";
import { PROVIDERS, type ActionResult, type AssistantMode, type ChatTurn, type Conversation } from "../../../shared/types";
import { parseIntent } from "../lib/intents";
import { Markdown } from "../lib/markdown";
import { Transcriber, type TranscriberState } from "../lib/transcriber";
import { uid } from "../lib/hooks";
import { useBus, useNotch } from "./context";
import { Rehearse } from "./Rehearse";

const MODES: { id: AssistantMode; label: string }[] = [
  { id: "general", label: "General" },
  { id: "creator", label: "Creator" },
  { id: "professional", label: "Work" },
  { id: "developer", label: "Developer" },
  { id: "student", label: "Study" },
  { id: "interview", label: "Interview" },
];

const AUTO_SEND_MS = 1300;
/** Reopening Luma within this window picks the last conversation back up. */
const RESUME_MS = 30 * 60_000;

function initialConversation(all: Conversation[], id: string | null): Conversation | null {
  if (id) return all.find((c) => c.id === id) ?? null;
  const latest = all[0];
  return latest && Date.now() - latest.updatedAt < RESUME_MS ? latest : null;
}

export function Copilot() {
  const { snap, settings, close, setLevel, setListening, flash, autoListen, startScript, conversationId, initialText, runIntent } = useNotch();
  const [resumed] = useState(() => initialConversation(snap.conversations, conversationId));
  const [turns, setTurns] = useState<ChatTurn[]>(() => resumed?.turns ?? []);
  const [notice, setNotice] = useState<ActionResult | null>(null);
  const convRef = useRef<{ id: string; createdAt: number; title: string }>(
    resumed ? { id: resumed.id, createdAt: resumed.createdAt, title: resumed.title } : { id: uid(), createdAt: Date.now(), title: "" },
  );
  const modelIdRef = useRef(resumed?.model ?? "");
  const [answer, setAnswer] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [partial, setPartial] = useState("");
  const [micState, setMicState] = useState<TranscriberState>("idle");
  const [rehearse, setRehearse] = useState(false);
  const rehearseRef = useRef(false);
  rehearseRef.current = rehearse;
  const [screenContext, setScreenContext] = useState(false);
  const screenContextRef = useRef(false);
  screenContextRef.current = screenContext;
  const mode = settings.assistantMode;
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const transcriber = useRef<Transcriber | null>(null);
  const sendTimer = useRef<number | undefined>(undefined);
  const draftRef = useRef("");
  draftRef.current = draft;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const turnsRef = useRef(turns);
  turnsRef.current = turns;
  const answerRef = useRef("");
  const pendingIdRef = useRef<string | null>(null);

  // ---------- streaming replies ----------

  useEffect(
    () =>
      window.notch.ai.onChat((ev) => {
        if (ev.id !== pendingIdRef.current) return;
        if (ev.type === "meta") modelIdRef.current = ev.modelId;
        else if (ev.type === "delta") {
          answerRef.current += ev.text;
          setAnswer(answerRef.current);
        } else if (ev.type === "error") {
          setError(ev.message);
          pendingIdRef.current = null;
          setPendingId(null);
        } else if (ev.type === "done") {
          const full = answerRef.current;
          answerRef.current = "";
          if (full) {
            const next: ChatTurn[] = [...turnsRef.current, { role: "assistant", text: full }];
            turnsRef.current = next;
            setTurns(next);
            persist(next);
          }
          setAnswer("");
          pendingIdRef.current = null;
          setPendingId(null);
        }
      }),
    [],
  );

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [answer, turns]);

  const persist = (all: ChatTurn[]) => {
    if (!settingsRef.current.saveHistory || !all.length) return;
    const c = convRef.current;
    if (!c.title) c.title = (all.find((t) => t.role === "user")?.text ?? "Conversation").replace(/\s+/g, " ").slice(0, 80);
    void window.notch.store.saveConversation({
      id: c.id,
      title: c.title,
      mode: settingsRef.current.assistantMode,
      model: modelIdRef.current,
      turns: all,
      createdAt: c.createdAt,
      updatedAt: Date.now(),
    });
  };

  const lastAnswerRef = useRef({ answer: "", question: "" });

  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text) return;
      setDraft("");
      setPartial("");
      setError(null);
      // Commands ("save this", "set a timer for 5 minutes", "play lofi on Spotify") run locally, instantly.
      const intent = parseIntent(text);
      if (intent) {
        setNotice(null);
        void runIntent(intent, { lastAnswer: lastAnswerRef.current.answer, lastQuestion: lastAnswerRef.current.question }).then((r) => setNotice(r));
        return;
      }
      setNotice(null);
      if (pendingIdRef.current) window.notch.ai.cancel(pendingIdRef.current);
      const id = uid();
      pendingIdRef.current = id;
      setPendingId(id);
      let image: string | null = null;
      if (screenContextRef.current) {
        image = await window.notch.system.captureScreen().catch(() => null);
        if (pendingIdRef.current !== id) return; // superseded or closed while capturing
        if (!image) flash("Couldn't capture the screen; sending without it", "error");
      }
      const next: ChatTurn[] = [...turnsRef.current, { role: "user", text, ...(image ? { image } : {}) }];
      turnsRef.current = next;
      setTurns(next);
      answerRef.current = "";
      setAnswer("");
      window.notch.ai.chat(id, mode, next);
    },
    [mode, runIntent, flash],
  );

  const newChat = () => {
    if (pendingIdRef.current) window.notch.ai.cancel(pendingIdRef.current);
    pendingIdRef.current = null;
    setPendingId(null);
    answerRef.current = "";
    setAnswer("");
    turnsRef.current = [];
    setTurns([]);
    setNotice(null);
    setError(null);
    convRef.current = { id: uid(), createdAt: Date.now(), title: "" };
    modelIdRef.current = "";
    inputRef.current?.focus();
  };

  // ---------- voice input ----------

  const stopMic = useCallback(() => {
    window.clearTimeout(sendTimer.current);
    transcriber.current?.abort();
    transcriber.current = null;
    setListening(false);
    setLevel(0);
  }, [setLevel, setListening]);

  const startMic = useCallback(() => {
    if (transcriber.current) return;
    setDraft("");
    setPartial("");
    const t = new Transcriber("dictation", {
      onPartial: (s) => {
        window.clearTimeout(sendTimer.current);
        setPartial(s);
      },
      onFinal: (s) => {
        setPartial("");
        setDraft((d) => (d ? `${d} ${s}` : s));
        window.clearTimeout(sendTimer.current);
        // Hands-free: once the speaker pauses, send what they said.
        sendTimer.current = window.setTimeout(() => {
          const q = draftRef.current;
          stopMic();
          send(q);
        }, AUTO_SEND_MS);
      },
      onLevel: setLevel,
      onState: setMicState,
      onError: (m) => {
        flash(m, "error");
        stopMic();
      },
    });
    transcriber.current = t;
    setListening(true);
    void t.start();
  }, [flash, send, setLevel, setListening, stopMic]);

  const toggleMic = useCallback(() => {
    if (rehearseRef.current) return; // Rehearse owns the microphone while it is open
    if (transcriber.current) {
      const q = [draftRef.current, partial].filter(Boolean).join(" ");
      stopMic();
      if (q) send(q);
    } else startMic();
  }, [partial, send, startMic, stopMic]);

  useBus("toggle-mic", toggleMic);
  // "Hey Luma" while Luma is already open: send what followed the wake phrase, or start listening.
  useBus("wake", (rest: string) => {
    if (rehearseRef.current) return;
    if (rest) send(rest);
    else if (!transcriber.current) startMic();
  });

  useEffect(() => {
    if (initialText) send(initialText);
    else if (autoListen) startMic();
    else inputRef.current?.focus();
    return () => stopMic();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => {
    if (pendingIdRef.current) window.notch.ai.cancel(pendingIdRef.current);
  }, []);

  // ---------- actions ----------

  const lastAnswer = answer || [...turns].reverse().find((t) => t.role === "assistant")?.text || "";
  const lastQuestion = [...turns].reverse().find((t) => t.role === "user")?.text ?? "";
  lastAnswerRef.current = { answer: lastAnswer, question: lastQuestion };
  const cycleMode = () => {
    const i = MODES.findIndex((m) => m.id === mode);
    void window.notch.store.updateSettings({ assistantMode: MODES[(i + 1) % MODES.length].id });
  };
  const copy = async () => {
    await window.notch.system.writeClipboard(lastAnswer);
    flash("Copied");
  };
  const saveNote = async () => {
    await window.notch.store.addNote(lastQuestion ? `**${lastQuestion}**\n\n${lastAnswer}` : lastAnswer, "ai");
    flash("Saved to notes");
  };
  const present = async () => {
    const script = await window.notch.store.upsertScript({ title: lastQuestion.slice(0, 48) || "From Luma", body: lastAnswer });
    startScript(script);
  };

  const listening = micState === "listening" || micState === "starting";
  const busy = !!pendingId;
  const ai = settings.ai;
  const modelLabel = ai.provider === "notchai" ? "NotchAI" : (ai.models[ai.provider] ?? PROVIDERS.find((p) => p.id === ai.provider)?.name);
  const shown = turns.slice(-4);

  if (rehearse) return <Rehearse onExit={() => setRehearse(false)} />;

  return (
    <div className="copilot">
      <header className="cp-bar">
        <div className="cp-title">
          <Sparkles size={14} className="accent" />
          <span>Luma</span>
          <button className="mode-chip" onClick={cycleMode} title="Change assistant mode">
            {MODES.find((m) => m.id === mode)?.label}
          </button>
          <button className="model-chip" onClick={() => window.notch.studio.open("settings")} title="Change AI model">
            {modelLabel}
          </button>
        </div>
        <span className="camera-gap" />
        <div className="cp-tools">
          {turns.length > 0 && (
            <button className="icon-btn" onClick={newChat} title="New chat">
              <Plus size={15} />
            </button>
          )}
          <button
            className="icon-btn"
            onClick={() => {
              stopMic();
              if (pendingIdRef.current) window.notch.ai.cancel(pendingIdRef.current);
              setRehearse(true);
            }}
            title="Rehearse: practise a pitch with Luma"
          >
            <Presentation size={14} />
          </button>
          <button className="icon-btn" onClick={() => window.notch.studio.open("history")} title="Conversation history">
            <History size={14} />
          </button>
          <button className="icon-btn" onClick={close} title="Close (Esc)">
            <X size={15} />
          </button>
        </div>
      </header>

      {(shown.length > 0 || busy || error || notice) && (
        <div className="cp-thread" ref={scrollRef}>
          {resumed && turns.length > shown.length && <div className="cp-resumed">Continuing “{convRef.current.title}”</div>}
          {shown.map((t, i) =>
            t.role === "user" ? (
              <div key={i} className="cp-q">
                {t.image && <Eye size={12} className="cp-q-shot" aria-label="Sent with a screenshot" />}
                {t.text}
              </div>
            ) : (
              <div key={i} className="cp-a">
                <Markdown text={t.text} />
              </div>
            ),
          )}
          {busy && (
            <div className="cp-a streaming">
              {answer ? <Markdown text={answer} /> : <span className="thinking"><i /><i /><i /></span>}
            </div>
          )}
          {error && <div className="cp-error">{error}</div>}
          {notice && (
            <div className={`cp-notice ${notice.ok ? "ok" : "warn"}`}>
              {notice.ok ? <Check size={13} /> : <TriangleAlert size={13} />}
              {notice.message}
            </div>
          )}
        </div>
      )}

      {lastAnswer && !busy && (
        <div className="cp-actions">
          <button className="chip" onClick={copy}>
            <Copy size={12} /> Copy
          </button>
          <button className="chip" onClick={saveNote}>
            <NotebookPen size={12} /> Save note
          </button>
          <button className="chip" onClick={present}>
            <ScrollText size={12} /> Read it in teleprompter
          </button>
        </div>
      )}

      <form
        className={`cp-input ${listening ? "listening" : ""} ${screenContext ? "has-context" : ""}`}
        onSubmit={(e) => {
          e.preventDefault();
          if (transcriber.current) toggleMic();
          else send(draft);
        }}
      >
        <input
          ref={inputRef}
          value={listening ? [draft, partial].filter(Boolean).join(" ") : draft}
          onChange={(e) => !listening && setDraft(e.target.value)}
          placeholder={listening ? (micState === "starting" ? "Connecting…" : "Listening… just talk") : turns.length ? "Ask a follow-up…" : "Ask anything, or “set a timer for 5 minutes”…"}
          readOnly={listening}
          spellCheck={false}
        />
        <button
          type="button"
          className={`context-btn ${screenContext ? "on" : ""}`}
          onClick={() => setScreenContext((v) => !v)}
          aria-pressed={screenContext}
          title={screenContext ? "Screen Context on: your screen is captured each time you send" : "Screen Context: let Luma see your screen"}
        >
          {screenContext ? <Eye size={15} /> : <EyeOff size={15} />}
        </button>
        <button type="button" className={`mic-btn ${listening ? "on" : ""}`} onClick={toggleMic} title="Speak (Ctrl+Alt+A)">
          {listening ? <Square size={12} fill="currentColor" /> : <Mic size={15} />}
        </button>
        <button type="submit" className="send-btn" disabled={busy || (!draft.trim() && !listening)} title="Send (Enter)">
          <ArrowUp size={15} />
        </button>
      </form>
    </div>
  );
}
