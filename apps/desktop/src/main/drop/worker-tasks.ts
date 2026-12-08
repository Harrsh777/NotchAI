import * as pdf from "./processors/pdf-core";
import * as office from "./processors/office";
import * as zip from "./processors/zip-core";
import { imagesToPdf } from "./processors/image-pdf";

/**
 * Everything that may run on the background worker thread. Each task takes one serialisable payload and a
 * progress callback, and returns a serialisable result. No Electron imports anywhere below this file.
 */
export const TASKS = {
  "pdf.info": pdf.pdfInfo,
  "pdf.text": pdf.pdfText,
  "pdf.render": pdf.pdfRender,
  "pdf.images": pdf.pdfImages,
  "pdf.tables": pdf.pdfTables,
  "pdf.layout": pdf.pdfLayout,
  "pdf.compress": pdf.pdfCompress,
  "pdf.fromImages": imagesToPdf,
  "office.text": office.officeText,
  "office.blocks": office.officeBlocks,
  "office.sheets": office.sheetRead,
  "zip.inspect": zip.zipInspect,
  "zip.extract": zip.zipExtract,
  "zip.texts": zip.zipReadTexts,
  "zip.search": zip.zipSearch,
} as const;

export type TaskName = keyof typeof TASKS;
export type TaskPayload<N extends TaskName> = Parameters<(typeof TASKS)[N]>[0];
export type TaskResult<N extends TaskName> = Awaited<ReturnType<(typeof TASKS)[N]>>;
export type Progress = (stage: string, percent?: number) => void;
