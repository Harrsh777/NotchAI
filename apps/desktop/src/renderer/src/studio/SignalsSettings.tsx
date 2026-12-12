import { useState } from "react";
import { BellRing, X } from "lucide-react";
import { sanitizeSignals, type SignalsSettings as Sig } from "../../../shared/signals";
import type { Settings } from "../../../shared/types";
import { Card, Row, Toggle } from "./ui";

/** Settings → Notch: choose what the notch shows about your PC, your mail and your plan. */
export function SignalsCard({ s }: { s: Settings }) {
  const g = sanitizeSignals(s.signals);
  const [app, setApp] = useState("");
  const set = (patch: Partial<Sig>) => void window.notch.store.updateSettings({ signals: patch });
  const test = (what: string) => void window.notch.tool.invoke("signals:test", what);
  const mute = () => {
    const a = app.trim().toLowerCase();
    if (a && !g.mutedApps.includes(a)) set({ mutedApps: [...g.mutedApps, a] });
    setApp("");
  };

  return (
    <Card icon={<BellRing />} tone="blue" title="What the notch shows">
      <Row label="Volume bar" hint="When you change the volume, the notch shows a bar for a moment.">
        <button className="btn sm" onClick={() => test("volume")}>
          Preview
        </button>
        <Toggle on={g.volume} onChange={(v) => set({ volume: v })} />
      </Row>
      <Row label="Brightness bar" hint="Same for screen brightness. It works on laptop screens and monitors that Windows can dim.">
        <button className="btn sm" onClick={() => test("brightness")}>
          Preview
        </button>
        <Toggle on={g.brightness} onChange={(v) => set({ brightness: v })} />
      </Row>
      <Row label="Battery" hint="Shows the battery percentage on the home screen, and tells you when it is low (20% and 10%), when you plug in or unplug, and when it is full.">
        <button className="btn sm" onClick={() => test("battery")}>
          Preview
        </button>
        <Toggle on={g.battery} onChange={(v) => set({ battery: v })} />
      </Row>
      <Row label="Wi-Fi" hint="Shows the network you are on. Click it in the notch to open Wi-Fi settings. You also get a heads-up when it connects or drops.">
        <button className="btn sm" onClick={() => test("wifi")}>
          Preview
        </button>
        <Toggle on={g.wifi} onChange={(v) => set({ wifi: v })} />
      </Row>
      <Row label="Bluetooth shortcut" hint="A button next to Wi-Fi that opens Bluetooth settings.">
        <Toggle on={g.bluetooth} onChange={(v) => set({ bluetooth: v })} />
      </Row>
      <Row label="Important emails" hint="A heads-up when an email that needs you arrives, such as a personal question, a deadline, money or security. Newsletters and promotions are ignored. The ones that matter are kept in the Attention tile. Needs a mailbox connected in Mail.">
        <button className="btn sm" onClick={() => test("mail")}>
          Preview
        </button>
        <Toggle on={g.emails} onChange={(v) => set({ emails: v })} />
      </Row>
      <Row label="Notifications from other apps" hint="Shows WhatsApp, Netflix and other app notifications in the notch. NotchAI reads them from Windows on this PC only; nothing is sent anywhere. Off until you turn it on.">
        <button className="btn sm" onClick={() => test("notif")}>
          Preview
        </button>
        <Toggle on={g.notifications} onChange={(v) => set({ notifications: v })} />
      </Row>
      {g.notifications && (
        <Row label="Muted apps" hint="Never show notifications from these apps. Type part of the app's name, like “netflix”.">
          <div style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-end", maxWidth: 380 }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
              {g.mutedApps.map((m) => (
                <button key={m} className="chip on" title="Show this app again" onClick={() => set({ mutedApps: g.mutedApps.filter((x) => x !== m) })}>
                  {m} <X size={11} />
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <input className="input" value={app} placeholder="App name" maxLength={60} onChange={(e) => setApp(e.target.value)} onKeyDown={(e) => e.key === "Enter" && mute()} style={{ width: 160 }} />
              <button className="btn sm" onClick={mute} disabled={!app.trim()}>
                Mute
              </button>
            </div>
          </div>
        </Row>
      )}
      <Row label="Plan" hint="Shows whether you are on Free or Pro in the notch, and celebrates the moment an upgrade goes through.">
        <button className="btn sm" onClick={() => test("plan")}>
          Preview
        </button>
        <Toggle on={g.plan} onChange={(v) => set({ plan: v })} />
      </Row>
    </Card>
  );
}
