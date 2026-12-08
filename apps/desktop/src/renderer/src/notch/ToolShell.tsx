import { useState } from "react";
import { ChevronLeft } from "lucide-react";
import { useNotch } from "./context";
import { ToolSlotProvider } from "./kit";
import { getTool } from "./registry";

export const TOOL_DEFAULT_SIZE: [number, number] = [800, 330];

/** The frame every tool view lives in: a back button, the tool's name and a slot for its controls. */
export function ToolShell() {
  const { tool, open } = useNotch();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const def = getTool(tool);
  if (!def?.View) return null;
  const size = def.size ?? TOOL_DEFAULT_SIZE;
  const { View } = def;
  return (
    <div className="nx">
      <div className="view swap" style={{ height: size[1] }}>
      {def.bare ? (
        <ToolSlotProvider value={null}>
          <View size={size} />
        </ToolSlotProvider>
      ) : (
        <>
          <div className="v-head">
            <button className="iconbtn" title="Back" onClick={() => open("home")}>
              <ChevronLeft size={16} />
            </button>
            <div className="v-title">{def.name}</div>
            <div className="v-act" ref={setSlot} />
          </div>
          <div className="v-body">
            <ToolSlotProvider value={slot}>
              <View size={size} />
            </ToolSlotProvider>
          </div>
        </>
      )}
      </div>
    </div>
  );
}
