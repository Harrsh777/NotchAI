import { useState } from "react";
import { Newspaper } from "lucide-react";
import { EVERY_OPTIONS, TOPICS, type PulseSettings as Pulse, type PulseTopic } from "../../../shared/pulse";
import type { Settings } from "../../../shared/types";
import { Card, Row, Toggle, toast } from "./ui";

/** Settings → Notch: the things that keep the notch alive (news peeks, weather events, break reminders). */
export function PulseCard({ s }: { s: Settings }) {
  const p = s.pulse;
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Pulse>) => void window.notch.store.updateSettings({ pulse: patch });
  const toggleTopic = (t: PulseTopic) => set({ topics: p.topics.includes(t) ? p.topics.filter((x) => x !== t) : [...p.topics, t] });

  const preview = async () => {
    setBusy(true);
    try {
      const r = (await window.notch.tool.invoke("pulse:preview")) as { ok: boolean; error?: string };
      if (!r.ok) toast(r.error ?? "Couldn't show a headline right now.", true);
    } catch {
      toast("Couldn't load the news right now.", true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card icon={<Newspaper />} tone="orange" title="Alive notch: news, weather and breaks">
      <Row label="News in the notch" hint="The notch widens for a few seconds with a headline. Hover to hold it, click to open the card, scroll for the next story.">
        <button className="btn sm" onClick={() => void preview()} disabled={busy}>
          Preview
        </button>
        <Toggle on={p.news} onChange={(v) => set({ news: v })} />
      </Row>
      {p.news && (
        <>
          <Row label="Topics" hint="Pick what you want to see. Stories are chosen for being genuinely interesting, not for shouting.">
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end", maxWidth: 380 }}>
              {TOPICS.map((t) => (
                <button key={t.id} className={`chip ${p.topics.includes(t.id) ? "on" : ""}`} aria-pressed={p.topics.includes(t.id)} onClick={() => toggleTopic(t.id)}>
                  {t.label}
                </button>
              ))}
            </div>
          </Row>
          <Row label="How often" hint="15 minutes is a good pace. Every 2 minutes is 30 interruptions an hour.">
            <div style={{ display: "flex", gap: 6 }}>
              {EVERY_OPTIONS.map((m) => (
                <button key={m} className={`chip ${p.everyMin === m ? "on" : ""}`} aria-pressed={p.everyMin === m} onClick={() => set({ everyMin: m })}>
                  {m} min
                </button>
              ))}
            </div>
          </Row>
          <Row label="Only when I'm idle" hint="Wait until you have stopped typing and clicking for a moment.">
            <Toggle on={p.onlyIdle} onChange={(v) => set({ onlyIdle: v })} />
          </Row>
        </>
      )}
      <Row label="Weather alerts" hint={`Only when something happens in ${p.city.name}: rain on the way, bad air, sunset. Change the city in the Weather tile.`}>
        <Toggle on={p.weather} onChange={(v) => set({ weather: v })} />
      </Row>
      <Row label="Take a break" hint="After an hour of work the notch suggests you stand up and stretch. A break of 5 minutes or more resets the clock.">
        <Toggle on={p.breaks} onChange={(v) => set({ breaks: v })} />
      </Row>
      <Row label="Stays quiet when it should" hint="No peeks while your microphone or camera is in use, while presenting, or in a fullscreen app or game. They wait until you are done.">
        <span style={{ opacity: 0.6, fontSize: 12 }}>Always on</span>
      </Row>
    </Card>
  );
}
