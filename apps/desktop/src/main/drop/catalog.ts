import { OCR_LANGUAGES, TRANSLATE_LANGUAGES, type ActionDef, type ActionId, type ActionOption, type DropFile, type DropKind } from "../../shared/drop";

/**
 * Contextual action engine: which operations make sense for the dropped file(s). Never every action for
 * every file. Unusable files (corrupt, encrypted, unsupported) get no actions at all.
 */

const translateTo = (def = "English"): ActionOption => ({ key: "language", label: "Translate to", type: "select", choices: TRANSLATE_LANGUAGES, default: def });
const ocrLang = (def = "eng"): ActionOption => ({ key: "ocrLanguages", label: "Text language (OCR)", type: "select", choices: [...OCR_LANGUAGES, { value: "eng+hin", label: "English + Hindi" }], default: def });

export const ACTIONS: Record<ActionId, ActionDef> = {
  // ---------- images ----------
  "image.enhance": {
    id: "image.enhance",
    label: "Enhance image",
    description: "Sharper, cleaner, better-balanced copy. The original is kept.",
    icon: "Wand2",
    cloud: false,
    multi: true,
    estimate: "~2 s",
    options: [
      { key: "upscale", label: "Resolution", type: "select", choices: [{ value: "1", label: "Keep size" }, { value: "2", label: "Upscale 2×" }, { value: "4", label: "Upscale 4×" }], default: "1" },
      { key: "strength", label: "Strength", type: "select", choices: [{ value: "subtle", label: "Subtle" }, { value: "balanced", label: "Balanced" }, { value: "strong", label: "Strong" }], default: "balanced" },
      { key: "denoise", label: "Reduce noise", type: "toggle", default: true },
    ],
  },
  "image.compress": {
    id: "image.compress",
    label: "Compress image",
    description: "Smaller file at the quality you pick.",
    icon: "Minimize2",
    cloud: false,
    multi: true,
    estimate: "~1 s",
    options: [
      { key: "quality", label: "Quality", type: "range", min: 30, max: 95, step: 5, default: 75 },
      { key: "format", label: "Format", type: "select", choices: [{ value: "same", label: "Keep format" }, { value: "jpg", label: "JPG" }, { value: "webp", label: "WEBP" }, { value: "png", label: "PNG" }], default: "same" },
      { key: "maxEdge", label: "Max width/height", type: "select", choices: [{ value: "0", label: "Keep size" }, { value: "3840", label: "3840 px" }, { value: "2560", label: "2560 px" }, { value: "1920", label: "1920 px" }, { value: "1280", label: "1280 px" }], default: "0" },
    ],
  },
  "image.convert": {
    id: "image.convert",
    label: "Convert format",
    description: "PNG, JPG or WEBP, keeping orientation and transparency where the format allows.",
    icon: "Repeat",
    cloud: false,
    multi: true,
    estimate: "~1 s",
    options: [
      { key: "format", label: "Convert to", type: "select", choices: [{ value: "png", label: "PNG" }, { value: "jpg", label: "JPG" }, { value: "webp", label: "WEBP" }], default: "png" },
      { key: "background", label: "Fill transparent areas (JPG)", type: "select", choices: [{ value: "#ffffff", label: "White" }, { value: "#000000", label: "Black" }], default: "#ffffff", showIf: { key: "format", values: ["jpg"] } },
    ],
  },
  "image.removeBg": {
    id: "image.removeBg",
    label: "Remove background",
    description: "Cut out the subject on this PC. Saves a transparent PNG.",
    icon: "Scissors",
    cloud: false,
    multi: true,
    estimate: "~3 s (first use downloads a 44 MB model)",
  },
  "image.ocr": {
    id: "image.ocr",
    label: "Extract text (OCR)",
    description: "Read the text in the image, on this PC. Copy, edit or save it.",
    icon: "ScanText",
    cloud: false,
    multi: true,
    estimate: "~3 s",
    options: [ocrLang()],
  },
  "image.toPdf": {
    id: "image.toPdf",
    label: "Create PDF",
    description: "One page per image, in the order you dropped them.",
    icon: "FileText",
    cloud: false,
    multi: true,
    estimate: "~1 s",
    options: [
      { key: "pageSize", label: "Page size", type: "select", choices: [{ value: "fit", label: "Fit to image" }, { value: "a4", label: "A4" }, { value: "letter", label: "Letter" }], default: "fit" },
    ],
  },

  // ---------- PDF ----------
  "pdf.summarize": {
    id: "pdf.summarize",
    label: "Summarise PDF",
    description: "Key points, names, dates, action items and an executive summary.",
    icon: "Sparkles",
    cloud: true,
    multi: false,
    estimate: "~20 s",
  },
  "pdf.text": {
    id: "pdf.text",
    label: "Extract text",
    description: "Text in reading order. Scanned pages are read with OCR on this PC.",
    icon: "Type",
    cloud: false,
    multi: false,
    estimate: "~1 s per page (OCR slower)",
    options: [ocrLang()],
  },
  "pdf.translate": {
    id: "pdf.translate",
    label: "Translate PDF",
    description: "A translated PDF that keeps headings, paragraphs and pages.",
    icon: "Languages",
    cloud: true,
    multi: false,
    estimate: "~10 s per page",
    options: [translateTo()],
  },
  "pdf.convert": {
    id: "pdf.convert",
    label: "Convert PDF",
    description: "To Word (DOCX), plain text, or page images.",
    icon: "Repeat",
    cloud: false,
    multi: false,
    estimate: "~1 s per page",
    options: [
      { key: "format", label: "Convert to", type: "select", choices: [{ value: "docx", label: "Word (DOCX)" }, { value: "txt", label: "Text (TXT)" }, { value: "png", label: "Page images (PNG)" }, { value: "jpg", label: "Page images (JPG)" }], default: "docx" },
      { key: "dpi", label: "Image resolution", type: "select", choices: [{ value: "96", label: "96 DPI" }, { value: "150", label: "150 DPI" }, { value: "300", label: "300 DPI" }], default: "150", showIf: { key: "format", values: ["png", "jpg"] } },
      { key: "pages", label: "Pages", type: "text", default: "", placeholder: "All, or e.g. 1-3,5", showIf: { key: "format", values: ["png", "jpg"] } },
    ],
  },
  "pdf.tables": {
    id: "pdf.tables",
    label: "Extract tables",
    description: "Finds tables and exports them to Excel or CSV.",
    icon: "Table",
    cloud: false,
    multi: false,
    estimate: "~1 s per page",
    options: [{ key: "format", label: "Export as", type: "select", choices: [{ value: "xlsx", label: "Excel (XLSX)" }, { value: "csv", label: "CSV" }], default: "xlsx" }],
  },
  "pdf.ask": {
    id: "pdf.ask",
    label: "Ask AI about this PDF",
    description: "Chat with the document. Answers cite page numbers.",
    icon: "MessageSquareText",
    cloud: true,
    multi: true,
    estimate: "Ready in seconds",
  },
  "pdf.images": {
    id: "pdf.images",
    label: "Extract images",
    description: "Saves every embedded picture as a PNG.",
    icon: "Images",
    cloud: false,
    multi: false,
    estimate: "~1 s per page",
    options: [{ key: "minSize", label: "Skip images smaller than", type: "select", choices: [{ value: "32", label: "32 px" }, { value: "100", label: "100 px" }, { value: "200", label: "200 px" }], default: "100" }],
  },
  "pdf.compress": {
    id: "pdf.compress",
    label: "Compress PDF",
    description: "Lossless clean-up, or strong compression that turns pages into images.",
    icon: "Minimize2",
    cloud: false,
    multi: false,
    estimate: "~1 s per page",
    options: [
      {
        key: "mode",
        label: "Mode",
        type: "select",
        choices: [{ value: "lossless", label: "Lossless (keeps text)" }, { value: "strong", label: "Strong (pages become images)" }],
        default: "lossless",
      },
      { key: "quality", label: "Image quality", type: "range", min: 30, max: 90, step: 5, default: 60, showIf: { key: "mode", values: ["strong"] } },
    ],
  },

  // ---------- documents (DOCX, TXT, RTF, MD, PPTX) ----------
  "doc.summarize": { id: "doc.summarize", label: "Summarise", description: "Key points, names, dates, action items and an executive summary.", icon: "Sparkles", cloud: true, multi: false, estimate: "~15 s" },
  "doc.ask": { id: "doc.ask", label: "Ask AI about this", description: "Chat with the document and find specific information.", icon: "MessageSquareText", cloud: true, multi: true, estimate: "Ready in seconds" },
  "doc.text": { id: "doc.text", label: "Extract text", description: "Plain text you can copy, edit or save.", icon: "Type", cloud: false, multi: false, estimate: "~1 s" },
  "doc.translate": { id: "doc.translate", label: "Translate", description: "Translated copy that keeps the structure.", icon: "Languages", cloud: true, multi: false, estimate: "~10 s per page", options: [translateTo(), { key: "format", label: "Save as", type: "select", choices: [{ value: "docx", label: "Word (DOCX)" }, { value: "pdf", label: "PDF" }, { value: "txt", label: "Text" }], default: "docx" }] },
  "doc.rewrite": {
    id: "doc.rewrite",
    label: "Rewrite professionally",
    description: "Clearer, more polished wording. Facts stay the same.",
    icon: "PenLine",
    cloud: true,
    multi: false,
    estimate: "~15 s",
    options: [
      { key: "tone", label: "Tone", type: "select", choices: [{ value: "professional", label: "Professional" }, { value: "concise", label: "Concise" }, { value: "friendly", label: "Friendly" }, { value: "formal", label: "Formal" }], default: "professional" },
      { key: "format", label: "Save as", type: "select", choices: [{ value: "docx", label: "Word (DOCX)" }, { value: "txt", label: "Text" }], default: "docx" },
    ],
  },
  "doc.extract": {
    id: "doc.extract",
    label: "Extract key information",
    description: "Names, dates, amounts, contacts and decisions, with where they appear.",
    icon: "ListChecks",
    cloud: true,
    multi: false,
    estimate: "~15 s",
  },
  "doc.convert": {
    id: "doc.convert",
    label: "Convert",
    description: "To PDF, Word or plain text.",
    icon: "Repeat",
    cloud: false,
    multi: false,
    estimate: "~2 s",
    options: [{ key: "format", label: "Convert to", type: "select", choices: [{ value: "pdf", label: "PDF" }, { value: "docx", label: "Word (DOCX)" }, { value: "txt", label: "Text (TXT)" }], default: "pdf" }],
  },
  "doc.compare": { id: "doc.compare", label: "Compare documents", description: "What's the same, what's different, and what conflicts.", icon: "GitCompare", cloud: true, multi: true, estimate: "~30 s" },

  // ---------- spreadsheets ----------
  "sheet.convert": {
    id: "sheet.convert",
    label: "Convert",
    description: "Excel ⇄ CSV.",
    icon: "Repeat",
    cloud: false,
    multi: false,
    estimate: "~1 s",
    options: [{ key: "format", label: "Convert to", type: "select", choices: [{ value: "csv", label: "CSV" }, { value: "xlsx", label: "Excel (XLSX)" }], default: "csv" }],
  },

  // ---------- audio ----------
  "audio.transcribe": {
    id: "audio.transcribe",
    label: "Transcribe audio",
    description: "Timestamped transcript with speakers. Export TXT, DOCX or SRT.",
    icon: "AudioLines",
    cloud: true,
    multi: false,
    estimate: "about ⅓ of the audio length",
    options: [
      { key: "language", label: "Spoken language", type: "select", choices: [], default: "" },
      { key: "speakers", label: "Identify speakers", type: "toggle", default: true },
    ],
  },
  "audio.summarize": { id: "audio.summarize", label: "Summarise audio", description: "Summary, discussion points, action items and key timestamps.", icon: "Sparkles", cloud: true, multi: false, estimate: "transcription + ~20 s", options: [{ key: "language", label: "Spoken language", type: "select", choices: [], default: "" }] },
  "audio.keypoints": { id: "audio.keypoints", label: "Extract key points", description: "The important points, with timestamps.", icon: "ListChecks", cloud: true, multi: false, estimate: "transcription + ~15 s", options: [{ key: "language", label: "Spoken language", type: "select", choices: [], default: "" }] },
  "audio.translate": { id: "audio.translate", label: "Translate transcript", description: "Transcribe, then translate, keeping timestamps.", icon: "Languages", cloud: true, multi: false, estimate: "transcription + ~20 s", options: [{ key: "language", label: "Spoken language", type: "select", choices: [], default: "" }, { ...translateTo(), key: "target" }] },
  "audio.convert": {
    id: "audio.convert",
    label: "Convert audio",
    description: "MP3, WAV, FLAC, M4A or OGG.",
    icon: "Repeat",
    cloud: false,
    multi: true,
    estimate: "~2 s per minute",
    options: [
      { key: "format", label: "Convert to", type: "select", choices: [{ value: "mp3", label: "MP3" }, { value: "wav", label: "WAV" }, { value: "flac", label: "FLAC" }, { value: "m4a", label: "M4A (AAC)" }, { value: "ogg", label: "OGG (Vorbis)" }], default: "mp3" },
      { key: "bitrate", label: "Bitrate", type: "select", choices: [{ value: "128", label: "128 kbps" }, { value: "192", label: "192 kbps" }, { value: "256", label: "256 kbps" }, { value: "320", label: "320 kbps" }], default: "192", showIf: { key: "format", values: ["mp3", "m4a", "ogg"] } },
    ],
  },

  // ---------- video ----------
  "video.audio": {
    id: "video.audio",
    label: "Extract audio",
    description: "Save the soundtrack as MP3 or WAV.",
    icon: "Music",
    cloud: false,
    multi: true,
    estimate: "~2 s per minute",
    options: [{ key: "format", label: "Format", type: "select", choices: [{ value: "mp3", label: "MP3" }, { value: "wav", label: "WAV" }], default: "mp3" }],
  },
  "video.subtitles": { id: "video.subtitles", label: "Generate subtitles", description: "Timed SRT subtitles from the speech.", icon: "Captions", cloud: true, multi: false, estimate: "about ⅓ of the video length", options: [{ key: "language", label: "Spoken language", type: "select", choices: [], default: "" }] },
  "video.transcribe": { id: "video.transcribe", label: "Transcribe video", description: "Timestamped transcript with speakers.", icon: "AudioLines", cloud: true, multi: false, estimate: "about ⅓ of the video length", options: [{ key: "language", label: "Spoken language", type: "select", choices: [], default: "" }, { key: "speakers", label: "Identify speakers", type: "toggle", default: true }] },
  "video.summarize": {
    id: "video.summarize",
    label: "Summarise video",
    description: "What's said and what's shown, in one summary.",
    icon: "Sparkles",
    cloud: true,
    multi: false,
    estimate: "transcription + ~30 s",
    options: [{ key: "language", label: "Spoken language", type: "select", choices: [], default: "" }, { key: "visual", label: "Look at video frames too", type: "toggle", default: true }],
  },
  "video.frames": {
    id: "video.frames",
    label: "Extract frames",
    description: "A thumbnail, frames at set times, or every N seconds.",
    icon: "Film",
    cloud: false,
    multi: false,
    estimate: "~5 s",
    options: [
      { key: "mode", label: "Frames", type: "select", choices: [{ value: "thumbnail", label: "Thumbnail" }, { value: "interval", label: "Every N seconds" }, { value: "times", label: "At specific times" }], default: "thumbnail" },
      { key: "interval", label: "Every (seconds)", type: "number", min: 1, max: 3600, step: 1, default: 10, showIf: { key: "mode", values: ["interval"] } },
      { key: "times", label: "Times", type: "text", default: "0:05, 0:30", placeholder: "e.g. 0:05, 1:30, 75", showIf: { key: "mode", values: ["times"] } },
      { key: "format", label: "Image format", type: "select", choices: [{ value: "jpg", label: "JPG" }, { value: "png", label: "PNG" }], default: "jpg" },
    ],
  },
  "video.convert": {
    id: "video.convert",
    label: "Convert video",
    description: "MP4, WEBM, MOV, MKV or GIF. Cancel any time.",
    icon: "Repeat",
    cloud: false,
    multi: false,
    estimate: "~0.5–2× the video length",
    options: [
      { key: "format", label: "Convert to", type: "select", choices: [{ value: "mp4", label: "MP4 (H.264)" }, { value: "webm", label: "WEBM (VP9)" }, { value: "mov", label: "MOV (H.264)" }, { value: "mkv", label: "MKV (H.264)" }, { value: "gif", label: "Animated GIF" }], default: "mp4" },
      { key: "resolution", label: "Resolution", type: "select", choices: [{ value: "0", label: "Keep" }, { value: "2160", label: "4K" }, { value: "1080", label: "1080p" }, { value: "720", label: "720p" }, { value: "480", label: "480p" }], default: "0" },
      { key: "quality", label: "Quality", type: "select", choices: [{ value: "high", label: "High" }, { value: "balanced", label: "Balanced" }, { value: "small", label: "Small file" }], default: "balanced" },
    ],
  },

  // ---------- ZIP ----------
  "zip.extract": {
    id: "zip.extract",
    label: "Extract ZIP",
    description: "Safely unpacks into a folder you choose.",
    icon: "FolderOpen",
    cloud: false,
    multi: false,
    estimate: "~1 s per 100 MB",
    options: [{ key: "dest", label: "Extract to", type: "folder", default: "", placeholder: "Next to the output folder", hint: "A new folder is created inside it." }],
  },
  "zip.inspect": { id: "zip.inspect", label: "Inspect contents", description: "Files, types, sizes and folder structure, without extracting.", icon: "ListTree", cloud: false, multi: false, estimate: "instant" },
  "zip.summarize": { id: "zip.summarize", label: "Summarise contents", description: "Reads the documents inside and gives an overview. Nothing is run.", icon: "Sparkles", cloud: true, multi: false, estimate: "~30 s" },
  "zip.search": {
    id: "zip.search",
    label: "Search files",
    description: "Find files by name or by text inside them.",
    icon: "Search",
    cloud: false,
    multi: false,
    estimate: "~2 s",
    options: [{ key: "query", label: "Search for", type: "text", default: "", placeholder: "File name or text" }],
  },
};

const BY_KIND: Record<DropKind, ActionId[]> = {
  image: ["image.enhance", "image.compress", "image.convert", "image.removeBg", "image.ocr", "image.toPdf"],
  pdf: ["pdf.summarize", "pdf.text", "pdf.translate", "pdf.convert", "pdf.tables", "pdf.ask", "pdf.images", "pdf.compress"],
  document: ["doc.summarize", "doc.ask", "doc.text", "doc.translate", "doc.rewrite", "doc.extract", "doc.convert", "doc.compare"],
  presentation: ["doc.summarize", "doc.ask", "doc.text", "doc.extract", "doc.translate", "doc.compare"],
  spreadsheet: ["doc.summarize", "doc.ask", "sheet.convert", "doc.text", "doc.compare"],
  audio: ["audio.transcribe", "audio.summarize", "audio.keypoints", "audio.translate", "audio.convert"],
  video: ["video.audio", "video.subtitles", "video.transcribe", "video.summarize", "video.frames", "video.convert"],
  archive: ["zip.extract", "zip.inspect", "zip.summarize", "zip.search"],
  unknown: [],
};

/** Families that can share multi-file document actions (Ask / Compare). */
const TEXTUAL = new Set<DropKind>(["pdf", "document", "presentation", "spreadsheet"]);

export function actionsFor(files: DropFile[]): ActionDef[] {
  const usable = files.filter((f) => !f.issue);
  if (!usable.length) return [];
  if (usable.length === 1) {
    const f = usable[0];
    let ids = BY_KIND[f.kind];
    // Comparing needs two or more files.
    ids = ids.filter((id) => id !== "doc.compare");
    if (f.kind === "spreadsheet" && f.format !== "XLSX") ids = ids.filter((id) => id !== "doc.text");
    // GIFs: no OCR/background removal on animations.
    if (f.kind === "image" && f.format === "GIF") ids = ["image.convert", "image.compress", "image.toPdf"];
    return ids.map((id) => ACTIONS[id]);
  }
  const kinds = new Set(usable.map((f) => f.kind));
  if (kinds.size === 1) {
    const kind = usable[0].kind;
    const ids = BY_KIND[kind].filter((id) => ACTIONS[id].multi);
    if (TEXTUAL.has(kind) && !ids.includes("doc.compare")) ids.push("doc.compare");
    return ids.map((id) => ACTIONS[id]);
  }
  // Mixed drop: only what works across all of them.
  if ([...kinds].every((k) => TEXTUAL.has(k))) return [ACTIONS["doc.ask"], ACTIONS["doc.compare"]];
  return [];
}

/** Server-validated: the job's files must actually support the requested action. */
export function actionAllowed(action: ActionId, files: DropFile[]) {
  return actionsFor(files).some((a) => a.id === action);
}

/** Resolves option values against the definition: unknown keys dropped, types and ranges enforced. */
export function normalizeOptions(def: ActionDef, raw: Record<string, unknown>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const o of def.options ?? []) {
    const v = raw?.[o.key];
    if (o.type === "toggle") out[o.key] = typeof v === "boolean" ? v : Boolean(o.default);
    else if (o.type === "number" || o.type === "range") {
      const n = Number(v);
      out[o.key] = Number.isFinite(n) ? Math.min(o.max ?? Infinity, Math.max(o.min ?? -Infinity, n)) : Number(o.default);
    } else if (o.type === "select" && o.choices && o.choices.length) {
      out[o.key] = o.choices.some((c) => c.value === v) ? String(v) : String(o.default);
    } else out[o.key] = typeof v === "string" ? v.slice(0, 1000) : String(o.default);
  }
  return out;
}
