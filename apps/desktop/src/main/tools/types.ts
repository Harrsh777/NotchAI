import type { IpcMainEvent, IpcMainInvokeEvent } from "electron";

/** The helpers main/index.ts hands to every IPC registrar (they enforce the "trusted sender" check). */
export type Handle = <A extends unknown[], R>(channel: string, fn: (e: IpcMainInvokeEvent, ...args: A) => R) => void;
export type On = <A extends unknown[]>(channel: string, fn: (e: IpcMainEvent, ...args: A) => void) => void;

export interface ToolShortcut {
  accelerator: string;
  label: string;
  run: () => void;
}

/** One area of the notch's tiles on the main-process side. Channels are named `tool:<area>:<op>` (the renderer calls window.notch.tool.invoke("<area>:<op>")). */
export interface ToolArea {
  register(handle: Handle, on: On): void;
  shortcuts?: ToolShortcut[];
}
