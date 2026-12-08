import { open } from "node:fs/promises";
import { extname } from "node:path";
import { DROP_LIMITS, type DropFile, type DropIssue, type DropKind } from "../../shared/drop";

/**
 * File identification from content, not names: magic bytes first, then container inspection
 * (ZIP central directory for Office files, OLE streams for legacy / password-protected Office, ISO-BMFF brands
 * for MP4/MOV/M4A, EBML doctype for WebM/MKV). The extension is only used to break ties (e.g. CSV vs TXT).
 */

export interface Detection {
  kind: DropKind;
  format: string;
  mime: string;
  /** Normalised extension that matches the content, e.g. "jpg". */
  ext: string;
  issue?: DropIssue;
  issueText?: string;
}

const HEAD = 64 * 1024;
const TAIL = 128 * 1024;

const startsWith = (b: Buffer, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (b: Buffer, at: number, len: number) => b.subarray(at, at + len).toString("latin1");

function d(kind: DropKind, format: string, mime: string, ext: string, extra: Partial<Detection> = {}): Detection {
  return { kind, format, mime, ext, ...extra };
}

const UNSUPPORTED = (format: string, text: string): Detection => ({ kind: "unknown", format, mime: "application/octet-stream", ext: "", issue: "unsupported", issueText: text });

/** Text files: no NUL bytes and (almost) valid UTF-8 / UTF-16 with BOM. */
function looksLikeText(b: Buffer) {
  if (b.length === 0) return false;
  if (startsWith(b, [0xff, 0xfe]) || startsWith(b, [0xfe, 0xff])) return true;
  let bad = 0;
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === 0) return false;
    if (c < 9 || (c > 13 && c < 32 && c !== 27)) bad++;
  }
  if (bad / b.length > 0.01) return false;
  // Reject binary that happens to have no NULs: require valid UTF-8 for the sample (allow a cut-off trailing char).
  const s = b.toString("utf8");
  const replacements = (s.match(/�/g) ?? []).length;
  return replacements <= 2 || replacements / s.length < 0.002;
}

/** Names of entries in a ZIP's central directory (enough to tell DOCX/XLSX/PPTX from a plain ZIP). */
export function zipEntryNames(tail: Buffer, max = 4000): string[] | null {
  // End of central directory record: PK\x05\x06, searched from the end (a comment may follow it).
  let eocd = -1;
  for (let i = tail.length - 22; i >= Math.max(0, tail.length - 65_557); i--) {
    if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 0x05 && tail[i + 3] === 0x06) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const names: string[] = [];
  // Walk central directory headers present in the tail buffer (PK\x01\x02).
  for (let i = 0; i < eocd - 46 && names.length < max; i++) {
    if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 0x01 && tail[i + 3] === 0x02) {
      const nameLen = tail.readUInt16LE(i + 28);
      const extraLen = tail.readUInt16LE(i + 30);
      const commentLen = tail.readUInt16LE(i + 32);
      names.push(tail.subarray(i + 46, i + 46 + nameLen).toString("utf8"));
      i += 45 + nameLen + extraLen + commentLen;
    }
  }
  return names;
}

function oleKind(sample: Buffer, ext: string): Detection {
  const s = sample.toString("utf16le");
  if (s.includes("EncryptionInfo") || s.includes("EncryptedPackage")) {
    const fmt = ext === "xlsx" ? "XLSX" : ext === "pptx" ? "PPTX" : "DOCX";
    const kind: DropKind = fmt === "XLSX" ? "spreadsheet" : fmt === "PPTX" ? "presentation" : "document";
    return d(kind, fmt, "application/octet-stream", ext || fmt.toLowerCase(), { issue: "encrypted", issueText: "This Office file is password-protected. Open it, remove the password and drop it again." });
  }
  if (s.includes("WordDocument")) return d("document", "DOC", "application/msword", "doc", { issue: "legacy", issueText: "Old Word 97–2003 (.doc) files can't be processed. Save it as .docx in Word and drop it again." });
  if (s.includes("Workbook") || s.includes("Book")) return d("spreadsheet", "XLS", "application/vnd.ms-excel", "xls", { issue: "legacy", issueText: "Old Excel 97–2003 (.xls) files can't be processed. Save it as .xlsx and drop it again." });
  if (s.includes("PowerPoint Document")) return d("presentation", "PPT", "application/vnd.ms-powerpoint", "ppt", { issue: "legacy", issueText: "Old PowerPoint 97–2003 (.ppt) files can't be processed. Save it as .pptx and drop it again." });
  return UNSUPPORTED("OLE", "This looks like an old Microsoft compound file NotchDrop doesn't support.");
}

function isoBmff(b: Buffer, ext: string): Detection | null {
  if (ascii(b, 4, 4) !== "ftyp") return null;
  const brands = [ascii(b, 8, 4), ...Array.from({ length: Math.min(8, (b.readUInt32BE(0) - 16) / 4) }, (_, i) => ascii(b, 16 + i * 4, 4))].map((x) => x.trim());
  const major = brands[0];
  if (major === "qt") return d("video", "MOV", "video/quicktime", "mov");
  if (["M4A", "M4B", "M4P"].includes(major)) return d("audio", "M4A", "audio/mp4", "m4a");
  if (/^(heic|heix|mif1|msf1|avif)$/.test(major)) return UNSUPPORTED(major.toUpperCase(), "HEIC/AVIF photos aren't supported yet. Convert to JPG first.");
  if (major.startsWith("3g")) return d("video", "3GP", "video/3gpp", "3gp");
  // Plain "isom"/"mp42" MP4s can be audio-only; trust an .m4a/.aac extension for those.
  if (ext === "m4a" || ext === "aac") return d("audio", "M4A", "audio/mp4", "m4a");
  return d("video", "MP4", "video/mp4", "mp4");
}

function mp3Frame(b: Buffer) {
  // MPEG audio frame sync (11 bits set), layer III, not "reserved" version/bitrate.
  if (b[0] !== 0xff || (b[1] & 0xe0) !== 0xe0) return false;
  const layer = (b[1] >> 1) & 3;
  const bitrate = b[2] >> 4;
  return layer === 1 && bitrate !== 0 && bitrate !== 15;
}

export function detectBuffer(head: Buffer, tail: Buffer, size: number, name: string): Detection {
  const ext = extname(name).slice(1).toLowerCase();
  if (size === 0) return { kind: "unknown", format: "Empty", mime: "application/octet-stream", ext, issue: "empty", issueText: "This file is empty." };

  // ----- images -----
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return d("image", "PNG", "image/png", "png");
  if (startsWith(head, [0xff, 0xd8, 0xff])) return d("image", "JPEG", "image/jpeg", "jpg");
  if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 4) === "WEBP") return d("image", "WEBP", "image/webp", "webp");
  if (startsWith(head, [0x49, 0x49, 0x2a, 0x00]) || startsWith(head, [0x4d, 0x4d, 0x00, 0x2a])) return d("image", "TIFF", "image/tiff", "tiff");
  if (ascii(head, 0, 2) === "BM" && head.length >= 26 && head.readUInt32LE(2) <= size + 16 && [12, 40, 52, 56, 64, 108, 124].includes(head.readUInt32LE(14)))
    return d("image", "BMP", "image/bmp", "bmp");
  if (ascii(head, 0, 6) === "GIF87a" || ascii(head, 0, 6) === "GIF89a") return d("image", "GIF", "image/gif", "gif");

  // ----- PDF (header may be preceded by junk, the spec allows it within the first 1 KB) -----
  const pdfAt = head.subarray(0, 1024).indexOf("%PDF-");
  // Password protection is checked when the PDF is opened (owner-password-only PDFs still open fine).
  if (pdfAt >= 0) return d("pdf", "PDF", "application/pdf", "pdf");

  // ----- containers -----
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04]) || startsWith(head, [0x50, 0x4b, 0x05, 0x06])) {
    const names = zipEntryNames(tail) ?? zipEntryNames(head) ?? [];
    if (names.includes("[Content_Types].xml")) {
      if (names.some((n) => n.startsWith("word/"))) return d("document", "DOCX", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx");
      if (names.some((n) => n.startsWith("xl/"))) return d("spreadsheet", "XLSX", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx");
      if (names.some((n) => n.startsWith("ppt/"))) return d("presentation", "PPTX", "application/vnd.openxmlformats-officedocument.presentationml.presentation", "pptx");
    }
    if (names.includes("mimetype") && names.some((n) => n === "content.xml")) return UNSUPPORTED("ODF", "OpenDocument files aren't supported yet. Save as .docx / .xlsx and drop it again.");
    return d("archive", "ZIP", "application/zip", "zip");
  }
  if (startsWith(head, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return oleKind(head, ext);
  if (startsWith(head, [0x52, 0x61, 0x72, 0x21])) return UNSUPPORTED("RAR", "RAR archives aren't supported. Only ZIP archives are.");
  if (startsWith(head, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return UNSUPPORTED("7Z", "7-Zip archives aren't supported. Only ZIP archives are.");
  if (ascii(head, 0, 5) === "{\\rtf") return d("document", "RTF", "application/rtf", "rtf");

  // ----- audio / video -----
  if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 4) === "WAVE") return d("audio", "WAV", "audio/wav", "wav");
  if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 4) === "AVI ") return d("video", "AVI", "video/x-msvideo", "avi");
  if (ascii(head, 0, 4) === "fLaC") return d("audio", "FLAC", "audio/flac", "flac");
  if (ascii(head, 0, 4) === "OggS") {
    // Ogg can carry Theora video; treat it as audio unless the first page is a Theora header.
    if (head.subarray(0, 512).includes("theora")) return d("video", "OGV", "video/ogg", "ogv");
    return d("audio", "OGG", "audio/ogg", "ogg");
  }
  if (startsWith(head, [0x1a, 0x45, 0xdf, 0xa3])) {
    const s = head.subarray(0, 64).toString("latin1");
    if (s.includes("webm")) return d("video", "WEBM", "video/webm", "webm");
    return d("video", "MKV", "video/x-matroska", "mkv");
  }
  const bmff = isoBmff(head, ext);
  if (bmff) return bmff;
  if (ascii(head, 0, 3) === "ID3" || mp3Frame(head)) return d("audio", "MP3", "audio/mpeg", "mp3");
  if (head[0] === 0xff && (head[1] === 0xf1 || head[1] === 0xf9)) return d("audio", "AAC", "audio/aac", "aac");

  // ----- executables and other known binaries: never treated as anything else -----
  if (ascii(head, 0, 2) === "MZ") return UNSUPPORTED("EXE", "Programs can't be processed. NotchDrop never runs dropped files.");

  // ----- plain text -----
  if (looksLikeText(head)) {
    if (ext === "csv" || ext === "tsv") return d("spreadsheet", ext.toUpperCase(), ext === "csv" ? "text/csv" : "text/tab-separated-values", ext);
    if (ext === "md" || ext === "markdown") return d("document", "Markdown", "text/markdown", "md");
    if (["txt", "text", "log", ""].includes(ext)) return d("document", "TXT", "text/plain", "txt");
    if (["json", "xml", "html", "htm", "yaml", "yml", "ini", "srt", "vtt"].includes(ext)) return d("document", ext.toUpperCase(), "text/plain", ext);
    return d("document", "TXT", "text/plain", "txt");
  }

  const claimed: Record<string, string> = {
    pdf: "PDF", png: "PNG", jpg: "JPEG", jpeg: "JPEG", webp: "WEBP", docx: "DOCX", xlsx: "XLSX", pptx: "PPTX", zip: "ZIP", mp3: "MP3", wav: "WAV", mp4: "MP4", mov: "MOV", m4a: "M4A", flac: "FLAC",
  };
  if (claimed[ext])
    return { kind: "unknown", format: claimed[ext], mime: "application/octet-stream", ext, issue: "corrupt", issueText: `This file is named .${ext} but its contents aren't a valid ${claimed[ext]}. It may be damaged or incomplete.` };
  return UNSUPPORTED(ext ? ext.toUpperCase() : "Unknown", ext ? `.${ext} files aren't supported by NotchDrop.` : "NotchDrop doesn't recognise this file type.");
}

/** Reads just the head and tail of the file: never loads large files into memory. */
export async function detectFile(path: string, name: string): Promise<Detection & { size: number }> {
  const fh = await open(path, "r");
  try {
    const { size } = await fh.stat();
    const head = Buffer.alloc(Math.min(HEAD, size));
    await fh.read(head, 0, head.length, 0);
    const tailLen = Math.min(TAIL, size);
    const tail = Buffer.alloc(tailLen);
    await fh.read(tail, 0, tailLen, size - tailLen);
    const det = detectBuffer(head, tail, size, name);
    const limit = DROP_LIMITS.maxSize[det.kind];
    if (!det.issue && limit && size > limit) {
      return { ...det, size, issue: "too-large", issueText: `This file is ${(size / 1024 / 1024).toFixed(0)} MB. NotchDrop handles ${det.format} files up to ${(limit / 1024 / 1024).toFixed(0)} MB.` };
    }
    return { ...det, size };
  } finally {
    await fh.close();
  }
}

export function toDropFile(id: string, name: string, det: Detection & { size: number }): DropFile {
  return {
    id,
    name,
    ext: det.ext,
    size: det.size,
    kind: det.kind,
    format: det.format,
    mime: det.mime,
    ...(det.issue ? { issue: det.issue, issueText: det.issueText } : {}),
  };
}
