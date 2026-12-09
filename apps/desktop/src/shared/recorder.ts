// Smart screen recording: types shared by the main process, the recorder page and the notch tile.

export type ZoomIntensity = "low" | "medium" | "high";
export type RecQuality = "1080p" | "1440p" | "4k";

export interface RecorderOptions {
  /** Zoom into whatever the user clicks, types in or scrolls. */
  smartZoom: boolean;
  /** The viewport follows the pointer (gently) instead of always showing the whole screen. */
  cursorTracking: boolean;
  intensity: ZoomIntensity;
  /** Soft ring around the pointer plus a ripple on every click. */
  cursorHighlight: boolean;
  quality: RecQuality;
}

export const DEFAULT_REC: RecorderOptions = { smartZoom: true, cursorTracking: true, intensity: "medium", cursorHighlight: true, quality: "1080p" };

export const QUALITY_HEIGHT: Record<RecQuality, number> = { "1080p": 1080, "1440p": 1440, "4k": 2160 };

export function sanitizeRecorderOptions(v: unknown): RecorderOptions {
  const o = (v ?? {}) as Partial<RecorderOptions>;
  return {
    smartZoom: o.smartZoom !== false,
    cursorTracking: o.cursorTracking !== false,
    intensity: o.intensity === "low" || o.intensity === "high" ? o.intensity : "medium",
    cursorHighlight: o.cursorHighlight !== false,
    quality: o.quality === "1440p" || o.quality === "4k" ? o.quality : "1080p",
  };
}

export type RecorderState = "idle" | "starting" | "recording" | "saving";

export interface RecorderStatus {
  state: RecorderState;
  startedAt?: number;
  error?: string;
  /** Tallest quality this PC's screen can really deliver (px), so the UI can grey out 4K on a 1080p laptop. */
  nativeHeight: number;
  /** Where the last recording went. */
  lastFile?: string;
}

export interface RecordingInfo {
  name: string;
  at: number;
  size: number;
  /** The untouched capture, kept next to the edited one. */
  original?: string;
}

/** What the main process feeds the recorder page while recording (positions are 0..1 across the captured screen). */
export type RecInput =
  | { k: "m"; u: number; v: number }
  | { k: "d"; u: number; v: number; b: string }
  | { k: "u"; u: number; v: number; b: string }
  | { k: "w"; u: number; v: number; d: number }
  | { k: "k" };
