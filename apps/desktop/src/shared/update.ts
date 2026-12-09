/** Automatic app updates: the state shared by the main process, the preload bridge and the settings UI. */
export type UpdateState = "idle" | "checking" | "downloading" | "ready" | "uptodate" | "error" | "unsupported";

export interface UpdateStatus {
  state: UpdateState;
  /** The version running now. */
  current: string;
  /** The newer version being downloaded or waiting to be installed. */
  version?: string;
  /** 0-100 while downloading. */
  percent?: number;
  error?: string;
  /** When the last check finished (epoch ms). */
  checkedAt?: number;
}
