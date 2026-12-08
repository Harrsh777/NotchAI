import { createRoot } from "react-dom/client";
import { useMemo, useRef } from "react";
import "../../src/renderer/src/styles/base.css";
import "../../src/renderer/src/styles/notch.css";
import "../../src/renderer/src/styles/notch-share.css";
import { installMock } from "./mock";
import { Ctx } from "../../src/renderer/src/notch/context";
import { Drop } from "../../src/renderer/src/notch/Drop";
import { DEFAULT_SETTINGS } from "../../src/shared/types";

const { files } = installMock();
const q = new URLSearchParams(location.search);

function Harness() {
  const bus = useMemo(() => new EventTarget(), []);
  const pending = useRef<{ files: File[]; text: string } | null>(q.get("files") === "text" ? { files: [], text: "Meeting at 3pm\nRoom 4\n\nAgenda\n- Budget\n- Launch plan" } : { files: [new File(["x"], "x.pdf")], text: "" });
  const ctx: any = {
    settings: { ...DEFAULT_SETTINGS, drop: { ...DEFAULT_SETTINGS.drop, cloudConsent: "ask" } },
    snap: {}, view: "drop", open() {}, close() {}, flash: (t: string) => ((window as any).__flash = t), bus, dragging: false, pendingDrop: null,
    consumeDrop: () => { const p = pending.current; pending.current = null; return p; },
  };
  return (
    <Ctx.Provider value={ctx}>
      <div className="harness-notch">
        <Drop />
      </div>
    </Ctx.Provider>
  );
}
createRoot(document.getElementById("root")!).render(<Harness />);
void files;
