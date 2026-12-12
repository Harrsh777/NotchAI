import { useEffect, useRef, useState } from "react";
import { AudioLines, Copy, FileText, Headphones, Send, Square, Trash2, Zap } from "lucide-react";
import { copyText, EmptyState, fmtT, setLive, Toggle, ToolActions, useLocal, type ToolDef } from "../kit";
import { useNotch } from "../context";
import { Markdown } from "../../lib/markdown";
import { useLatest } from "../../lib/hooks";
import { activate, answerNow, askTyped, autoStartNotes, clearMeeting, makeNotes, onMeetingAnswered, onMeetingAsk, setAnswerMine, setAuto, setDetected, setMeetingContext, setMic, start, stop, useMeeting, type Answer } from "../../lib/meeting";
import "../../styles/tiles-meeting.css";

/** Seconds a popped-open answer stays before the notch tucks away again (never while the pointer is on it). */
const AUTO_CLOSE_S = 14;

function useElapsed(since: number | null) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!since) return;
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [since]);
  return since ? Math.max(0, Math.floor((Date.now() - since) / 1000)) : 0;
}

function AnswerCard({ a }: { a: Answer }) {
  return (
    <div className="mt-card">
      <div className="mt-q">
        {!a.auto && <em>You asked</em>}
        <span>{a.question}</span>
      </div>
      {a.state === "thinking" && (
        <span className="mt-think" aria-label="Thinking">
          <i />
          <i />
          <i />
        </span>
      )}
      {a.text && (
        <div className="mt-a">
          <Markdown text={a.text} />
        </div>
      )}
      {a.state === "error" && <div className="mt-err">{a.error ?? "Couldn't get an answer."}</div>}
      {a.state === "done" && (
        <div className="mt-meta">
          {a.firstWordMs != null && <span>first word in {(a.firstWordMs / 1000).toFixed(1)}s</span>}
          <button className="iconbtn" title="Copy answer" aria-label="Copy answer" onClick={() => copyText(a.text)}>
            <Copy size={12} />
          </button>
        </div>
      )}
    </div>
  );
}

function View() {
  const m = useMeeting();
  const { flash } = useNotch();
  const [ctx, setCtx] = useLocal("meet.ctx", "");
  const [pop, setPop] = useLocal("meet.pop", true);
  const [typed, setTyped] = useState("");
  const txRef = useRef<HTMLDivElement>(null);
  const active = m.status !== "idle";
  const secs = useElapsed(m.startedAt);

  useEffect(() => setMeetingContext(ctx), [ctx]);
  useEffect(() => {
    const el = txRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [m.lines.length, m.partialThem, m.partialYou]);

  const submit = () => {
    const q = typed.trim();
    if (!q) return;
    setTyped("");
    askTyped(q);
  };
  const answer = () => {
    if (!answerNow()) flash("Nothing heard yet. Type a question instead.", "warn", 2600);
  };

  const showHero = !active && !m.lines.length && !m.answers.length;
  const wait = m.status === "connecting" || m.status === "reconnecting";
  const label = m.status === "connecting" ? "Connecting…" : m.status === "reconnecting" ? "Reconnecting…" : m.status === "listening" ? `Listening ${fmtT(secs)}` : "Stopped";

  return (
    <div className="mt" data-hold="0" onMouseEnter={(e) => (e.currentTarget.dataset.hold = "1")} onMouseLeave={(e) => (e.currentTarget.dataset.hold = "0")}>
      <ToolActions>
        <label className="mt-opt" title="Answer questions as soon as they are asked">
          Auto-answer <Toggle small on={m.auto} onClick={() => setAuto(!m.auto)} />
        </label>
        <label className="mt-opt" title="Also transcribe what you say, from your microphone (uses a second speech session)">
          My mic <Toggle small on={m.mic} onClick={() => setMic(!m.mic)} />
        </label>
        {m.mic && (
          <label className="mt-opt" title="Also answer questions you say out loud. Handy to try it alone; leave it off in a real call, where your questions are for other people">
            Answer me too <Toggle small on={m.answerMine} onClick={() => setAnswerMine(!m.answerMine)} />
          </label>
        )}
        <label className="mt-opt" title="Open the notch by itself when a question is answered">
          Pop up <Toggle small on={pop} onClick={() => setPop(!pop)} />
        </label>
        {(m.lines.length > 0 || m.answers.length > 0) && (
          <button className="iconbtn" title="Clear transcript and answers" aria-label="Clear" onClick={clearMeeting}>
            <Trash2 size={14} />
          </button>
        )}
      </ToolActions>

      {m.error && <div className="mt-warn">{m.error}</div>}

      {m.detected && (
        <div className="mt-live">
          <i className="mt-dot" />
          <span>
            Meeting going on · <b>{m.detected.app}</b>
            {m.detected.title && m.detected.title !== m.detected.app ? ` · ${m.detected.title}` : ""}
          </span>
          {!active && (
            <>
              <button className="btn primary" onClick={() => activate()}>
                <Headphones size={13} /> Start listening
              </button>
              <button className="btn" onClick={() => start("notes")} title="Only write a transcript and notes, no answers">
                Notes only
              </button>
            </>
          )}
          {active && !m.auto && (
            <button className="btn" onClick={() => setAuto(true)} title="Answer questions as they are asked">
              <Zap size={13} /> Answer questions
            </button>
          )}
        </div>
      )}

      {(m.lines.length >= 2 || m.notes.state !== "idle") && (
        <div className="mt-notes">
          <button className="btn" disabled={m.notes.state === "writing" || m.lines.length < 2} onClick={() => makeNotes()}>
            <FileText size={13} /> {m.notes.state === "writing" ? "Writing notes…" : m.notes.text ? "Rewrite notes" : "Make notes"}
          </button>
          {m.notes.state === "done" && <span className="mt-fine">{m.notes.saved ? "Saved to Notes" : "Not saved yet"}</span>}
          {m.notes.state === "error" && <span className="mt-err">{m.notes.error}</span>}
          {m.notes.text && (
            <div className="mt-notebody">
              <Markdown text={m.notes.text} />
              <button className="iconbtn" title="Copy notes" aria-label="Copy notes" onClick={() => copyText(m.notes.text)}>
                <Copy size={12} />
              </button>
            </div>
          )}
        </div>
      )}

      {showHero ? (
        <div className="mt-hero">
          <div className="mt-orb">
            <AudioLines size={28} />
          </div>
          <h3>Answers for your meeting, live</h3>
          <p>Press Listen, then join Google Meet, Teams, Zoom or anything else. Whatever is said on the call appears here, and questions are answered in seconds. It hears the PC's sound, so headphones are fine.</p>
          <button className="btn primary mt-go" onClick={() => activate()}>
            <Headphones size={16} /> Listen
          </button>
          <textarea className="input mt-ctx" value={ctx} maxLength={600} onChange={(e) => setCtx(e.target.value)} onFocus={() => window.notch.notch.focus()} placeholder="Optional: who you are and what this meeting is about, so answers fit (e.g. “Backend engineer interviewing for an ML role”)" />
          <span className="mt-fine">The call's sound is streamed to NotchAI's speech service only while you are listening. Nothing is recorded or saved; the transcript stays here until you clear it. The question and the last minute of the call are sent to your AI model to write each answer.</span>
        </div>
      ) : (
        <>
          <div className="mt-cols">
            <div className="mt-col">
              <div className="mt-colh">Live transcript</div>
              <div className="mt-scroll" ref={txRef}>
                {m.lines.length === 0 && !m.partialThem && !m.partialYou ? (
                  <div className="mt-empty">{!active ? "Nothing yet." : m.heard ? "Listening for speech…" : "Waiting for sound from the meeting. It hears what other people say through your speakers or headphones; turn on My mic above so it hears you too."}</div>
                ) : (
                  <>
                    {m.lines.map((l) => (
                      <p key={l.id} className={`mt-line ${l.who}`}>
                        <span className="mt-who">{l.who === "you" ? "You" : "Them"}</span>
                        {l.text}
                      </p>
                    ))}
                    {m.partialThem && (
                      <p className="mt-line live">
                        <span className="mt-who">Them</span>
                        {m.partialThem}
                      </p>
                    )}
                    {m.partialYou && (
                      <p className="mt-line live you">
                        <span className="mt-who">You</span>
                        {m.partialYou}
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
            <div className="mt-col">
              <div className="mt-colh">
                <Zap size={11} /> Answers
              </div>
              <div className="mt-scroll">
                {m.answers.length === 0 ? (
                  <EmptyState icon={<Zap size={22} />}>{m.auto ? "When someone asks a question, the answer appears here." : "Auto-answer is off. Press Answer now, or type a question."}</EmptyState>
                ) : (
                  m.answers.map((a) => <AnswerCard key={a.id} a={a} />)
                )}
              </div>
            </div>
          </div>

          <div className="mt-bar">
            <span className={`mt-state ${active ? (wait ? "wait" : "on") : ""}`}>
              <i className="mt-dot" />
              {label}
            </span>
            <input
              className="input mt-ask"
              value={typed}
              placeholder="Type a question…"
              onFocus={() => window.notch.notch.focus()}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submit()}
            />
            <button className="iconbtn" title="Ask" aria-label="Ask" disabled={!typed.trim() || !active} onClick={submit}>
              <Send size={14} />
            </button>
            <button className="btn" disabled={!active} onClick={answer} title="Answer what was just said, even if it wasn't a clear question">
              <Zap size={13} /> Answer now
            </button>
            {active ? (
              <button className="btn stop" onClick={stop}>
                <Square size={11} fill="currentColor" /> Stop
              </button>
            ) : (
              <button className="btn primary" onClick={() => start()}>
                <Headphones size={14} /> Listen
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Face() {
  const m = useMeeting();
  const on = m.status !== "idle";
  const last = m.answers[0];
  return (
    <>
      <div className="fh">
        <AudioLines size={13} />
        <span>Meeting</span>
        <span className="fh-r">{on ? "Live" : m.detected ? "In a call" : ""}</span>
      </div>
      <div className="f-bot">
        <span className="clamp">{on ? (last ? last.question : m.auto ? "Listening…" : "Taking notes…") : m.detected ? `${m.detected.app} meeting going on` : "Live answers for any call"}</span>
      </div>
    </>
  );
}

/**
 * Always mounted: shows "Listening" on the collapsed notch, and opens the tile by itself when a question comes in
 * (without taking keyboard focus from the call window), tucking it away again a few seconds after the answer.
 */
function Engine() {
  const m = useMeeting();
  const n = useNotch();
  const [pop] = useLocal("meet.pop", true);
  const cur = useLatest({ view: n.view, tool: n.tool, pop, open: n.open, close: n.close });
  const popped = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (m.status !== "idle") setLive("meeting", { kind: "info", text: m.status === "listening" ? (m.auto ? "Listening" : "Taking notes") : "Connecting…" });
    else if (m.detected) setLive("meeting", { kind: "info", text: "In a meeting" });
    else setLive("meeting", null);
  }, [m.status, m.auto, m.detected]);
  useEffect(() => () => setLive("meeting", null), []);

  // Meeting detection: the main process reports calls (only when the setting is on) and, with automatic notes on,
  // triggers listening through a user gesture so the PC's sound can be captured.
  useEffect(() => {
    (window as unknown as { __notchMeetingAuto?: () => void }).__notchMeetingAuto = autoStartNotes;
    void window.notch.tool.invoke("meetwatch:state").then((s) => setDetected(s ?? null)).catch(() => {});
    const off = window.notch.tool.on("meetwatch:state", (s: { app: string; title: string; since: number } | null) => setDetected(s ?? null));
    return () => {
      off();
      delete (window as unknown as { __notchMeetingAuto?: () => void }).__notchMeetingAuto;
    };
  }, []);

  useEffect(
    () =>
      onMeetingAsk(() => {
        window.clearTimeout(timer.current);
        const c = cur.current;
        // Only when the notch is free: never over the teleprompter, Luma, or a tile the user is working in.
        if (c.pop && c.view === "idle") {
          popped.current = true;
          c.open("tool", { tool: "meeting", passive: true });
        }
      }),
    [cur],
  );

  useEffect(
    () =>
      onMeetingAnswered(() => {
        if (!popped.current) return;
        const arm = () => {
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => {
            const c = cur.current;
            if (!(c.view === "tool" && c.tool === "meeting")) {
              popped.current = false;
              return;
            }
            if (document.querySelector('.mt[data-hold="1"]')) return arm(); // the pointer is on it: keep reading
            popped.current = false;
            c.close();
          }, AUTO_CLOSE_S * 1000);
        };
        arm();
      }),
    [cur],
  );

  useEffect(() => () => window.clearTimeout(timer.current), []);
  return null;
}

export const tool: ToolDef = { key: "meeting", name: "Meeting", icon: AudioLines, span: "w", Face, Engine, View, size: [700, 440], keywords: "meet teams zoom call listen live answer transcript interview copilot captions" };
