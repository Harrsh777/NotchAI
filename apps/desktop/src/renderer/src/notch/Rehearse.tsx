import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, Check, Mic, NotebookPen, Square, Volume2, VolumeX } from "lucide-react";
import type { ChatTurn } from "../../../shared/types";
import { FEEDBACK_REQUEST, INTENSITIES, PERSONAS, personaById, setupPrompt, speakable, takeSentences, type Intensity, type PersonaId } from "../lib/rehearse";
import { Speaker, speechAvailable } from "../lib/speech";
import { Markdown } from "../lib/markdown";
import { Transcriber, type TranscriberState } from "../lib/transcriber";
import { uid } from "../lib/hooks";
import { useBus, useNotch } from "./context";

/**
 * Rehearse: Luma plays an investor, client, audience or debate partner. You deliver your pitch (spoken or typed),
 * Luma answers out loud with one question at a time, and the conversation goes back and forth until you end it
 * and get coaching. Luma's voice is the built-in Windows voice; your speech goes through the normal dictation.
 */

type Phase = "setup" | "pitch" | "live" | "feedback";
type Show = { role: "user" | "luma"; text: string };

/** Pause after you stop talking before your answer is sent. People think mid-answer, so this is generous. */
const AUTO_SEND_MS = 1800;
const MAX_CONTEXT = 4000;

export function Rehearse({ onExit }: { onExit: () => void }) {
  const { snap, settings, setLevel, setListening, flash } = useNotch();
  const [phase, setPhase] = useState<Phase>("setup");
  const [persona, setPersona] = useState<PersonaId>("investor");
  const [intensity, setIntensity] = useState<Intensity>("tough");
  const [context, setContext] = useState("");
  const [voice, setVoice] = useState(speechAvailable());
  const [shown, setShown] = useState<Show[]>([]);
  const [answer, setAnswer] = useState("");
  const [thinking, setThinking] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [partial, setPartial] = useState("");
  const [micState, setMicState] = useState<TranscriberState>("idle");
  const [saved, setSaved] = useState(false);

  const phaseRef = useRef<Phase>("setup");
  phaseRef.current = phase;
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const draftRef = useRef("");
  draftRef.current = draft;
  const apiTurns = useRef<ChatTurn[]>([]);
  const pendingId = useRef<string | null>(null);
  const answerBuf = useRef("");
  const speechBuf = useRef("");
  const streamDone = useRef(true);
  const silenced = useRef(false);
  const transcriber = useRef<Transcriber | null>(null);
  const sendTimer = useRef<number | undefined>(undefined);
  const speaker = useRef<Speaker | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const feedbackText = useRef("");

  const p = personaById(persona);
  const listening = micState === "listening" || micState === "starting";

  // ---------- microphone ----------

  const stopMic = useCallback(() => {
    window.clearTimeout(sendTimer.current);
    transcriber.current?.abort();
    transcriber.current = null;
    setMicState("idle");
    setListening(false);
    setLevel(0);
  }, [setLevel, setListening]);

  const sendRef = useRef<(text: string) => void>(() => {});

  const startMic = useCallback(() => {
    if (transcriber.current || phaseRef.current === "setup" || phaseRef.current === "feedback") return;
    speaker.current?.stop();
    setSpeaking(false);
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
        // While pitching, keep collecting: the user taps "Done" themselves. In the Q&A, a pause sends the answer.
        if (phaseRef.current !== "live") return;
        sendTimer.current = window.setTimeout(() => {
          const q = draftRef.current;
          stopMic();
          sendRef.current(q);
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
  }, [flash, setLevel, setListening, stopMic]);

  // ---------- Luma's voice ----------

  useEffect(() => {
    const s = new Speaker({ lang: settings.language || "en-US" });
    s.onIdle(() => {
      setSpeaking(false);
      // Hand the turn back to the user once Luma has finished the whole reply (not just the sentences so far).
      if (streamDone.current && (phaseRef.current === "live" || (phaseRef.current === "pitch" && !draftRef.current))) startMic();
    });
    speaker.current = s;
    return () => s.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const speak = useCallback((text: string) => {
    if (!voiceRef.current || silenced.current) return;
    const t = speakable(text);
    if (!t) return;
    setSpeaking(true);
    speaker.current?.say(t);
  }, []);

  // ---------- streaming replies ----------

  useEffect(
    () =>
      window.notch.ai.onChat((ev) => {
        if (ev.id !== pendingId.current) return;
        if (ev.type === "delta") {
          answerBuf.current += ev.text;
          setAnswer(answerBuf.current);
          speechBuf.current += ev.text;
          const { sentences, rest } = takeSentences(speechBuf.current);
          speechBuf.current = rest;
          sentences.forEach(speak);
        } else if (ev.type === "error") {
          setError(ev.message);
          pendingId.current = null;
          streamDone.current = true;
          setThinking(false);
          setAnswer("");
        } else if (ev.type === "done") {
          const { sentences } = takeSentences(speechBuf.current, true);
          speechBuf.current = "";
          sentences.forEach(speak);
          const full = answerBuf.current.trim();
          answerBuf.current = "";
          setAnswer("");
          pendingId.current = null;
          streamDone.current = true;
          setThinking(false);
          if (full) {
            apiTurns.current = [...apiTurns.current, { role: "assistant", text: full }];
            if (phaseRef.current === "feedback") feedbackText.current = full;
            setShown((s) => [...s, { role: "luma", text: full }]);
          }
          // If nothing is being spoken (voice off, or Luma was interrupted) the user's turn starts straight away.
          if (phaseRef.current === "live" && !speaker.current?.speaking) startMic();
        }
      }),
    [speak, startMic],
  );

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [answer, shown, partial, draft]);

  // ---------- conversation ----------

  const ask = useCallback((turns: ChatTurn[]) => {
    const id = uid();
    pendingId.current = id;
    streamDone.current = false;
    silenced.current = false;
    answerBuf.current = "";
    speechBuf.current = "";
    setAnswer("");
    setError(null);
    setThinking(true);
    window.notch.ai.chat(id, "rehearse", turns);
  }, []);

  const send = useCallback(
    (raw: string) => {
      const text = raw.trim();
      if (!text) return;
      stopMic();
      speaker.current?.stop();
      setSpeaking(false);
      setDraft("");
      setPartial("");
      if (pendingId.current) window.notch.ai.cancel(pendingId.current);
      const first = apiTurns.current.length === 0;
      apiTurns.current = [...apiTurns.current, { role: "user", text: first ? `${setupPrompt({ persona, intensity, context })}\n${text}` : text }];
      setShown((s) => [...s, { role: "user", text }]);
      if (first) setPhase("live");
      phaseRef.current = "live";
      ask(apiTurns.current);
    },
    [ask, context, intensity, persona, stopMic],
  );
  sendRef.current = send;

  const begin = () => {
    apiTurns.current = [];
    feedbackText.current = "";
    setShown([]);
    setSaved(false);
    setPhase("pitch");
    phaseRef.current = "pitch";
    // Luma opens with a line so the user knows it is their turn.
    // With the voice off (or unsupported) there is nothing to wait for, so start listening now.
    if (voice && speechAvailable()) speak(p.opener);
    else startMic();
  };

  const finish = () => {
    stopMic();
    speaker.current?.stop();
    setSpeaking(false);
    if (pendingId.current) window.notch.ai.cancel(pendingId.current);
    if (!apiTurns.current.some((t) => t.role === "assistant")) return onExit();
    setPhase("feedback");
    phaseRef.current = "feedback";
    apiTurns.current = [...apiTurns.current, { role: "user", text: FEEDBACK_REQUEST }];
    ask(apiTurns.current);
  };

  const interrupt = () => {
    // Cut Luma off and take the floor. The rest of this reply is not spoken.
    silenced.current = true;
    speaker.current?.stop();
    setSpeaking(false);
    if (pendingId.current) window.notch.ai.cancel(pendingId.current);
    startMic();
  };

  const toggleMic = () => {
    if (transcriber.current) {
      const q = [draftRef.current, partial].filter(Boolean).join(" ");
      stopMic();
      if (phaseRef.current === "live" && q) send(q);
    } else if (speaking || thinking) interrupt();
    else startMic();
  };
  useBus("toggle-mic", toggleMic);

  const saveFeedback = async () => {
    await window.notch.store.addNote(`**Rehearsal: ${p.label} (${INTENSITIES.find((i) => i.id === intensity)?.label})**\n\n${feedbackText.current}`, "ai");
    setSaved(true);
    flash("Saved to notes");
  };

  useEffect(
    () => () => {
      window.clearTimeout(sendTimer.current);
      transcriber.current?.abort();
      speaker.current?.close();
      if (pendingId.current) window.notch.ai.cancel(pendingId.current);
      setListening(false);
      setLevel(0);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // ---------- views ----------

  if (phase === "setup") {
    return (
      <div className="rehearse">
        <header className="cp-bar">
          <div className="cp-title">
            <button className="icon-btn" onClick={onExit} title="Back to Luma">
              <ArrowLeft size={15} />
            </button>
            <span>Rehearse</span>
          </div>
          <span className="camera-gap" />
          <div className="cp-tools">
            <button
              className="icon-btn"
              onClick={() => setVoice((v) => !v)}
              disabled={!speechAvailable()}
              title={voice ? "Luma speaks out loud (click to mute)" : "Luma's voice is off (click to turn on)"}
            >
              {voice ? <Volume2 size={15} /> : <VolumeX size={15} />}
            </button>
          </div>
        </header>
        <div className="rh-setup">
          <div className="rh-label">Luma plays</div>
          <div className="rh-row">
            {PERSONAS.map((x) => (
              <button key={x.id} className={`chip ${persona === x.id ? "on" : ""}`} onClick={() => setPersona(x.id)}>
                {x.label}
              </button>
            ))}
          </div>
          <div className="rh-hint">{p.blurb}</div>
          <div className="rh-label">How hard</div>
          <div className="rh-row">
            {INTENSITIES.map((x) => (
              <button key={x.id} className={`chip ${intensity === x.id ? "on" : ""}`} onClick={() => setIntensity(x.id)}>
                {x.label}
              </button>
            ))}
          </div>
          <div className="rh-label">What are you presenting? (optional)</div>
          <input
            className="rh-input"
            value={context}
            maxLength={MAX_CONTEXT}
            onChange={(e) => setContext(e.target.value)}
            placeholder="e.g. A B2B tool that cuts invoice chasing by 70%"
            spellCheck={false}
          />
          {snap.scripts.length > 0 && (
            <div className="rh-row">
              {snap.scripts.slice(0, 3).map((s) => (
                <button key={s.id} className="chip" onClick={() => setContext(s.body.slice(0, MAX_CONTEXT))} title="Use this script as background">
                  Use “{s.title.slice(0, 22)}”
                </button>
              ))}
            </div>
          )}
          <button className="rh-start" onClick={begin}>
            <Mic size={14} /> Start rehearsal
          </button>
        </div>
      </div>
    );
  }

  const status = thinking
    ? `${p.label} is thinking…`
    : speaking
      ? `${p.label} is speaking. Tap the mic to interrupt.`
      : listening
        ? phase === "pitch"
          ? "Deliver your pitch. Tap Done when you finish."
          : "Your turn, just talk."
        : phase === "feedback"
          ? "Your coaching"
          : "Tap the mic to answer.";

  return (
    <div className="rehearse">
      <header className="cp-bar">
        <div className="cp-title">
          <button className="icon-btn" onClick={() => (phase === "feedback" ? onExit() : finish())} title={phase === "feedback" ? "Close" : "End and get feedback"}>
            <ArrowLeft size={15} />
          </button>
          <span>{phase === "feedback" ? "Feedback" : p.label}</span>
          {phase !== "feedback" && <span className="mode-chip">{INTENSITIES.find((i) => i.id === intensity)?.label}</span>}
        </div>
        <span className="camera-gap" />
        <div className="cp-tools">
          <button
            className="icon-btn"
            onClick={() => {
              setVoice((v) => !v);
              if (voice) {
                speaker.current?.stop();
                setSpeaking(false);
              }
            }}
            disabled={!speechAvailable()}
            title={voice ? "Mute Luma" : "Unmute Luma"}
          >
            {voice ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>
        </div>
      </header>

      <div className="cp-thread rh-thread" ref={scrollRef}>
        {shown.length === 0 && !draft && !partial && <div className="rh-opener">“{p.opener}”</div>}
        {shown.map((t, i) =>
          t.role === "user" ? (
            <div key={i} className="cp-q">
              {t.text}
            </div>
          ) : (
            <div key={i} className="cp-a">
              {phase === "feedback" && i === shown.length - 1 ? <Markdown text={t.text} /> : t.text}
            </div>
          ),
        )}
        {thinking && (
          <div className="cp-a streaming">{answer ? answer : <span className="thinking"><i /><i /><i /></span>}</div>
        )}
        {phase !== "feedback" && (draft || partial) && <div className="cp-q rh-live">{[draft, partial].filter(Boolean).join(" ")}</div>}
        {error && <div className="cp-error">{error}</div>}
      </div>

      <div className={`rh-status ${listening ? "on" : ""}`}>{status}</div>

      {phase === "feedback" ? (
        <div className="cp-actions">
          <button className="chip" onClick={saveFeedback} disabled={saved || !feedbackText.current}>
            {saved ? <Check size={12} /> : <NotebookPen size={12} />} {saved ? "Saved" : "Save to notes"}
          </button>
          <button
            className="chip"
            onClick={() => {
              setPhase("setup");
              phaseRef.current = "setup";
              setShown([]);
              apiTurns.current = [];
            }}
          >
            Rehearse again
          </button>
        </div>
      ) : (
        <form
          className={`cp-input ${listening ? "listening" : ""}`}
          onSubmit={(e) => {
            e.preventDefault();
            if (transcriber.current) stopMic();
            send([draft, partial].filter(Boolean).join(" "));
          }}
        >
          <input
            value={draft}
            onChange={(e) => !listening && setDraft(e.target.value)}
            readOnly={listening}
            placeholder={phase === "pitch" ? "Speak your pitch, or type it here…" : "Answer by voice, or type…"}
            spellCheck={false}
          />
          <button type="button" className={`mic-btn ${listening ? "on" : ""}`} onClick={toggleMic} title={listening ? "Stop listening" : "Speak (Ctrl+Alt+A)"}>
            {listening ? <Square size={12} fill="currentColor" /> : <Mic size={15} />}
          </button>
          <button type="submit" className="send-btn" disabled={thinking || (!draft.trim() && !partial.trim())} title={phase === "pitch" ? "Done pitching" : "Send"}>
            <ArrowUp size={15} />
          </button>
        </form>
      )}

      {phase !== "feedback" && (
        <div className="cp-actions rh-end">
          {phase === "pitch" && (
            <button className="chip on" onClick={() => send([draft, partial].filter(Boolean).join(" "))} disabled={!draft.trim() && !partial.trim()}>
              Done pitching
            </button>
          )}
          <button className="chip" onClick={finish}>
            End and get feedback
          </button>
        </div>
      )}
    </div>
  );
}
