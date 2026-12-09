import type { Handle, On, ToolShortcut } from "./types";
import { area as productivity } from "./productivity";
import { area as capture } from "./capture";
import { area as insight } from "./insight";
import { area as sysmon } from "./sysmon";
import { area as dock } from "./dock";
import { area as recorder } from "./recorder";
import { area as inboxArea } from "./inbox";
import { area as pulseArea } from "./pulse";

const areas = [productivity, capture, insight, sysmon, dock, recorder, inboxArea, pulseArea];

export function registerToolIpc(handle: Handle, on: On) {
  for (const a of areas) a.register(handle, on);
}

export const toolShortcuts: ToolShortcut[] = areas.flatMap((a) => a.shortcuts ?? []);
