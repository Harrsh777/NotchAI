import { useEffect } from "react";
import { Bell, Droplet, Moon, Phone, Pill, Footprints, type LucideIcon } from "lucide-react";
import { useNow } from "../lib/hooks";
import type { AlertInfo } from "./context";

export const ALERT_ICONS: Record<string, LucideIcon> = { bell: Bell, moon: Moon, drop: Droplet, pill: Pill, call: Phone, walk: Footprints };

/** The reminder that pops out of the notch: icon, title, time; Snooze / Done appear on hover. */
export function AlertPane({ alert, onDone, onSnooze, onExpire }: { alert: AlertInfo; onDone: () => void; onSnooze: () => void; onExpire: () => void }) {
  const Icon = ALERT_ICONS[alert.icon ?? "bell"] ?? Bell;
  useNow(60_000);
  useEffect(() => {
    const t = setTimeout(onExpire, 12_000);
    return () => clearTimeout(t);
  }, [alert, onExpire]);
  return (
    <div className="nx">
      <div className="alertp">
      <div className={`al-ic ic-${alert.icon ?? "bell"}`}>
        <Icon size={28} />
      </div>
      <div className="al-tx">
        <b>{alert.title}</b>
        <span>{alert.note || "Reminder"}</span>
      </div>
      <div className="al-r">
        <span className="al-time">{alert.time ?? ""}</span>
        <div className="al-act">
          {alert.onSnooze && (
            <button className="btn sm" onClick={onSnooze}>
              Snooze 5m
            </button>
          )}
          <button className="btn sm primary" onClick={onDone}>
            Done
          </button>
        </div>
      </div>
      </div>
    </div>
  );
}
