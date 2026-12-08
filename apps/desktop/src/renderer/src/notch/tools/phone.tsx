import { Smartphone } from "lucide-react";
import { ComingSoon, type ToolDef } from "../kit";

// Owner: capture. Replace this stub with the real tile.
export const tool: ToolDef = {
  key: "phone",
  name: "Phone link",
  icon: Smartphone,
  size: [820,410],
  View: () => <ComingSoon name="Phone link" />,
};
