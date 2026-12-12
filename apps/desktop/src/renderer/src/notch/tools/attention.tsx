import { BellRing, Mail, Trash2, X } from "lucide-react";
import { EmptyState, ToolActions, type ToolDef } from "../kit";
import { clearNotifs, dismissMail, openSettingsPage, useSignals } from "../../lib/signals";
import { shortAgo, sanitizeSignals } from "../../../../shared/signals";
import { useNotch } from "../context";

/**
 * "Needs attention": the emails that matter (picked by the inbox's own scoring, newsletters and promotions are
 * left out) and the latest notifications from other apps, in one place.
 */

function Face() {
  const s = useSignals();
  const n = s.hot.length;
  const top = s.hot[0];
  return (
    <>
      <div className="fh">
        <Mail size={13} />
        <span>Attention</span>
        <span className="fh-r">{n ? n : ""}</span>
      </div>
      <div className="f-bot">
        <span className="clamp">{top ? `${top.from}: ${top.subject}` : s.notifs[0] ? `${s.notifs[0].app}: ${s.notifs[0].title}` : "Nothing needs you"}</span>
      </div>
    </>
  );
}

function View() {
  const s = useSignals();
  const { settings } = useNotch();
  const sg = sanitizeSignals(settings.signals);
  const now = Date.now();
  return (
    <div className="att">
      <ToolActions>
        {s.notifs.length > 0 && (
          <button className="iconbtn" title="Clear notifications" aria-label="Clear notifications" onClick={clearNotifs}>
            <Trash2 size={14} />
          </button>
        )}
      </ToolActions>
      <div className="att-cols">
        <div className="att-col">
          <div className="att-h">
            <Mail size={12} /> Important emails
          </div>
          <div className="att-list">
            {!sg.emails ? (
              <EmptyState icon={<Mail size={22} />}>Important-email alerts are off. Turn them on in Settings → Notch.</EmptyState>
            ) : s.hot.length === 0 ? (
              <EmptyState icon={<Mail size={22} />}>Nothing urgent. Newsletters and promotions are ignored. Connect a mailbox in Mail if you haven't.</EmptyState>
            ) : (
              s.hot.map((m) => (
                <div key={m.id} className="att-item" onClick={() => void window.notch.studio.open("inbox")}>
                  <div className="att-t">
                    <b>{m.from}</b>
                    <span>{shortAgo(now - m.at)}</span>
                  </div>
                  <div className="att-s">{m.subject}</div>
                  <div className="att-r">{m.needsReply ? "Needs a reply" : m.reason || m.category}</div>
                  <button
                    className="iconbtn att-x"
                    title="Done with this"
                    aria-label="Dismiss"
                    onClick={(e) => {
                      e.stopPropagation();
                      dismissMail(m.id);
                    }}
                  >
                    <X size={12} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
        <div className="att-col">
          <div className="att-h">
            <BellRing size={12} /> App notifications
          </div>
          <div className="att-list">
            {!sg.notifications ? (
              <EmptyState icon={<BellRing size={22} />}>Notifications from WhatsApp, Netflix and other apps appear here once you turn them on in Settings → Notch.</EmptyState>
            ) : s.notifDenied ? (
              <EmptyState icon={<BellRing size={22} />}>
                Windows didn't allow reading notifications.{" "}
                <button className="linkbtn" onClick={() => openSettingsPage("notifications")}>
                  Open notification privacy settings
                </button>
              </EmptyState>
            ) : s.notifs.length === 0 ? (
              <EmptyState icon={<BellRing size={22} />}>No new notifications.</EmptyState>
            ) : (
              s.notifs.map((n) => (
                <div key={n.id} className="att-item plain">
                  <div className="att-t">
                    <b>{n.app}</b>
                    <span>{shortAgo(now - n.at)}</span>
                  </div>
                  <div className="att-s">{n.title}</div>
                  {n.body && <div className="att-r">{n.body}</div>}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export const tool: ToolDef = { key: "attention", name: "Attention", icon: BellRing, span: "w", Face, View, size: [640, 380], keywords: "email mail important notifications whatsapp alerts hot inbox attention" };
