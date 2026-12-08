import type { ActionId } from "../../shared/drop";
import type { Handler } from "./job-types";
import { imageHandlers } from "./processors/image";
import { pdfHandlers } from "./processors/pdf";
import { docHandlers } from "./processors/document";
import { mediaHandlers } from "./processors/media";
import { zipHandlers } from "./processors/zip";

/** Operation dispatcher: action id -> processor. Each processor module owns one family of file types. */
export const HANDLERS: Partial<Record<ActionId, Handler>> = {
  ...imageHandlers,
  ...pdfHandlers,
  ...docHandlers,
  ...mediaHandlers,
  ...zipHandlers,
};
