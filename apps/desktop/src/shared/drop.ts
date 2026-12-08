// NotchDrop: types shared by the main process (processing), preload bridge and the notch UI.

export type DropKind = "image" | "pdf" | "document" | "spreadsheet" | "presentation" | "audio" | "video" | "archive" | "unknown";

export type DropIssue = "unsupported" | "corrupt" | "encrypted" | "too-large" | "legacy" | "empty";

export interface DropFile {
  /** Opaque id; the renderer never sends paths back, only ids the main process handed out. */
  id: string;
  name: string;
  ext: string;
  size: number;
  kind: DropKind;
  /** Detected format from the file signature, e.g. "PNG", "PDF", "DOCX", "MP4". */
  format: string;
  mime: string;
  /** Set when the file can't be processed (unsupported, corrupt, password-protected, too large...). */
  issue?: DropIssue;
  issueText?: string;
  /** Small JPEG/PNG data URL for images (and PDFs' first page, when cheap to make). */
  thumb?: string;
  meta?: { width?: number; height?: number; pages?: number; duration?: number; entries?: number; hasAlpha?: boolean };
}

export type ActionId =
  | "image.enhance"
  | "image.compress"
  | "image.convert"
  | "image.removeBg"
  | "image.ocr"
  | "image.toPdf"
  | "pdf.summarize"
  | "pdf.text"
  | "pdf.translate"
  | "pdf.convert"
  | "pdf.tables"
  | "pdf.ask"
  | "pdf.images"
  | "pdf.compress"
  | "doc.summarize"
  | "doc.text"
  | "doc.translate"
  | "doc.rewrite"
  | "doc.extract"
  | "doc.ask"
  | "doc.convert"
  | "doc.compare"
  | "sheet.convert"
  | "audio.transcribe"
  | "audio.summarize"
  | "audio.keypoints"
  | "audio.translate"
  | "audio.convert"
  | "video.audio"
  | "video.subtitles"
  | "video.transcribe"
  | "video.summarize"
  | "video.frames"
  | "video.convert"
  | "zip.extract"
  | "zip.inspect"
  | "zip.summarize"
  | "zip.search";

export interface ActionChoice {
  value: string;
  label: string;
}

export interface ActionOption {
  key: string;
  label: string;
  type: "select" | "number" | "text" | "toggle" | "range" | "folder";
  choices?: ActionChoice[];
  default: string | number | boolean;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  hint?: string;
  /** Only show this option when another option has one of these values. */
  showIf?: { key: string; values: (string | number | boolean)[] };
}

export interface ActionDef {
  id: ActionId;
  label: string;
  description: string;
  /** lucide-react icon name, resolved in the UI. */
  icon: string;
  /** Sends content to a cloud service (AI model or speech-to-text): needs consent. */
  cloud: boolean;
  /** Works on several files at once. */
  multi: boolean;
  /** Rough expectation shown on the card, e.g. "~5 s", "~1 min per 10 pages". */
  estimate?: string;
  options?: ActionOption[];
}

export interface DropJobRequest {
  action: ActionId;
  fileIds: string[];
  options: Record<string, string | number | boolean>;
}

export interface JobOutput {
  path: string;
  name: string;
  size: number;
  mime: string;
  /** Small data URL preview for images / first PDF page / video frame. */
  preview?: string;
}

export interface ZipEntryInfo {
  path: string;
  size: number;
  compressed: number;
  dir: boolean;
  type: string;
}

export interface DocSessionInfo {
  id: string;
  title: string;
  files: string[];
  pages: number;
  chars: number;
  /** Retrieval is used when the document is too large to send whole. */
  retrieval: boolean;
}

export interface JobResult {
  jobId: string;
  ok: boolean;
  cancelled?: boolean;
  error?: string;
  outputs: JobOutput[];
  /** Editable text result (OCR, summary, transcript...). */
  text?: string;
  textFormat?: "markdown" | "plain";
  /** Suggested file name stem when saving `text`. */
  textName?: string;
  /** ZIP inspection / search. */
  entries?: ZipEntryInfo[];
  stats?: Record<string, string | number>;
  /** "Ask AI" opens a document chat. */
  session?: DocSessionInfo;
  usage?: AiUsage;
  warnings?: string[];
  ms?: number;
}

export interface JobProgress {
  jobId: string;
  stage: string;
  /** 0..100, only when actually measurable. */
  percent?: number;
}

export interface AiUsage {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  /** True when token counts are estimated (the provider didn't report usage). */
  estimated?: boolean;
}

export interface DropUsageSummary {
  month: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  byProvider: Record<string, { requests: number; inputTokens: number; outputTokens: number }>;
}

export type AskEvent =
  | { askId: string; type: "delta"; text: string }
  | { askId: string; type: "sources"; pages: number[] }
  | { askId: string; type: "done"; usage?: AiUsage }
  | { askId: string; type: "error"; message: string };

export interface DropSettings {
  /** Ask before sending document contents to a cloud AI / speech service. */
  cloudConsent: "ask" | "always";
  /** Where generated files are written. Empty = Downloads\NotchAI. */
  outputDir: string;
  /** Tesseract language codes joined with "+", e.g. "eng" or "eng+hin". */
  ocrLanguages: string;
  /** Default target language for translations. */
  translateTo: string;
}

export const DROP_LIMITS = {
  maxFiles: 20,
  /** Per-kind maximum input sizes in bytes. */
  maxSize: {
    image: 60 * 1024 * 1024,
    pdf: 300 * 1024 * 1024,
    document: 100 * 1024 * 1024,
    spreadsheet: 100 * 1024 * 1024,
    presentation: 200 * 1024 * 1024,
    audio: 1024 * 1024 * 1024,
    video: 4 * 1024 * 1024 * 1024,
    archive: 2 * 1024 * 1024 * 1024,
    unknown: 0,
  } as Record<DropKind, number>,
  maxImagePixels: 120_000_000,
  maxPdfPages: 2000,
  /** ZIP safety. */
  zipMaxEntries: 20_000,
  zipMaxTotal: 8 * 1024 * 1024 * 1024,
  zipMaxRatio: 200,
  /** Audio/video sent to speech-to-text. */
  maxTranscribeSeconds: 4 * 3600,
};

export const TRANSLATE_LANGUAGES: ActionChoice[] = [
  "English", "Hindi", "Spanish", "French", "German", "Italian", "Portuguese", "Dutch", "Russian", "Japanese", "Korean",
  "Chinese (Simplified)", "Arabic", "Turkish", "Bengali", "Tamil", "Telugu", "Marathi", "Gujarati", "Urdu", "Indonesian", "Vietnamese", "Polish", "Swedish",
].map((l) => ({ value: l, label: l }));

export const OCR_LANGUAGES: ActionChoice[] = [
  { value: "eng", label: "English" },
  { value: "hin", label: "Hindi" },
  { value: "spa", label: "Spanish" },
  { value: "fra", label: "French" },
  { value: "deu", label: "German" },
  { value: "ita", label: "Italian" },
  { value: "por", label: "Portuguese" },
  { value: "rus", label: "Russian" },
  { value: "jpn", label: "Japanese" },
  { value: "kor", label: "Korean" },
  { value: "chi_sim", label: "Chinese (Simplified)" },
  { value: "ara", label: "Arabic" },
  { value: "ben", label: "Bengali" },
  { value: "tam", label: "Tamil" },
];
