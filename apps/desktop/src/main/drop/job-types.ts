import type { AiUsage, DocSessionInfo, DropFile, ZipEntryInfo } from "../../shared/drop";
import type { Settings, TranscribeSession } from "../../shared/types";

/** A dropped file as the main process knows it: the path never leaves the main process. */
export interface RegFile {
  info: DropFile;
  path: string;
}

export type AiTask =
  | "summarize"
  | "summarize-notes"
  | "translate"
  | "rewrite"
  | "extract"
  | "compare"
  | "qa"
  | "keypoints"
  | "media-summary"
  | "video-summary"
  | "zip-summary"
  | "email-compose"
  | "email-edit";

export interface AiRequest {
  task: AiTask;
  /** The document content (already chunked by the caller to a sensible size). */
  text: string;
  /** Extra instruction, e.g. target language, tone, the user's question. */
  instruction?: string;
  /** One JPEG/PNG data URL (video contact sheet). */
  image?: string;
  maxTokens?: number;
}

export interface AiClient {
  /** "NotchAI (Amazon Bedrock)" or the BYOK provider's name, for consent prompts and usage. */
  readonly provider: string;
  complete(req: AiRequest, opts: { signal: AbortSignal; onDelta?(text: string): void }): Promise<{ text: string; usage: AiUsage }>;
}

export interface SpeechClient {
  /** Presigned Amazon Transcribe streaming URL for file transcription. */
  session(languageCode: string, speakers: boolean): Promise<TranscribeSession>;
}

export interface JobCtx {
  jobId: string;
  files: RegFile[];
  options: Record<string, string | number | boolean>;
  signal: AbortSignal;
  /** Private temp folder for intermediate files; deleted when the job ends (success, failure or cancel). */
  work: string;
  /** Output folder chosen in settings (Downloads\NotchAI by default). */
  outDir: string;
  /** Unique, sanitised destination path inside the output folder. */
  outPath(name: string, dir?: string): Promise<string>;
  /** Report progress. Only pass `percent` when it's actually measured. */
  progress(stage: string, percent?: number): void;
  ai: AiClient;
  speech: SpeechClient;
  settings: Settings;
  /** Store a document for "Ask AI" follow-up questions. */
  openSession?(s: DocSession): DocSessionInfo;
}

/** Text of a document split by page (or slide / sheet / section), for chunking and page references. */
export interface DocPage {
  /** 1-based page / slide / sheet number. */
  n: number;
  label?: string;
  text: string;
}

/** Document structure used for conversions (PDF→DOCX, DOCX→PDF) and structure-preserving translation. */
export type Block =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "table"; rows: string[][] }
  | { type: "image"; path: string; width: number; height: number }
  | { type: "pagebreak" };

export interface DocSession {
  title: string;
  files: string[];
  pages: DocPage[];
}

export interface HandlerResult {
  /** Files written to the output folder; validated before success is reported. */
  files?: string[];
  text?: string;
  textFormat?: "markdown" | "plain";
  textName?: string;
  entries?: ZipEntryInfo[];
  stats?: Record<string, string | number>;
  session?: DocSessionInfo;
  usage?: AiUsage;
  warnings?: string[];
}

export type Handler = (ctx: JobCtx) => Promise<HandlerResult>;

export class DropError extends Error {
  constructor(message: string, public code: "invalid" | "unsupported" | "limit" | "cloud" | "tool" | "cancelled" = "invalid") {
    super(message);
  }
}

export function throwIfAborted(signal: AbortSignal) {
  if (signal.aborted) throw new DropError("Cancelled.", "cancelled");
}

export function addUsage(a: AiUsage | undefined, b: AiUsage | undefined): AiUsage | undefined {
  if (!a) return b;
  if (!b) return a;
  return { requests: a.requests + b.requests, inputTokens: a.inputTokens + b.inputTokens, outputTokens: a.outputTokens + b.outputTokens, estimated: a.estimated || b.estimated };
}
