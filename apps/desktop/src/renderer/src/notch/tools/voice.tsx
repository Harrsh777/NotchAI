import { Mic } from "lucide-react";
import { ComingSoon, type ToolDef } from "../kit";

// Owner: capture. Replace this stub with the real tile.
export const tool: ToolDef = {
  key: "voice",
  name: "Voice memos",
  icon: Mic,
  size: [800,340],
  View: () => <ComingSoon name="Voice memos" />,
};
