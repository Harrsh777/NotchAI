import type { Handle, On, ToolShortcut } from "./types";
import { area as productivity } from "./productivity";
import { area as capture } from "./capture";
import { area as insight } from "./insight";
import { area as sysmon } from "./sysmon";
import { area as dock } from "./dock";
import { area as recorder } from "./recorder";
import { area as inboxArea } from "./inbox";
import { area as pulseArea } from "./pulse";
import { area as meetwatchArea } from "./meetwatch";
import { area as signalsArea } from "./signals";
import { area as vaultArea } from "./vault";

import { area as keysoundArea } from "./keysound";
import { area as convertArea } from "./convert";
import { area as screentimeArea } from "./screentime";

const areas = [productivity, capture, insight, sysmon, dock, recorder, inboxArea, pulseArea, meetwatchArea, signalsArea, vaultArea, keysoundArea, convertArea, screentimeArea];

export function registerToolIpc(handle: Handle, on: On) {
  for (const a of areas) a.register(handle, on);
}

export const toolShortcuts: ToolShortcut[] = areas.flatMap((a) => a.shortcuts ?? []);
