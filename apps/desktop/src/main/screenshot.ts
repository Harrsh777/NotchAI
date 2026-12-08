import { desktopCapturer, screen } from "electron";

// Claude/Bedrock downscale anything larger anyway; this keeps a screenshot to a few hundred KB.
const MAX_EDGE = 1568;

/** JPEG data URL of the display under the cursor. The notch excludes itself when "hide from capture" is on. */
export async function captureActiveScreen(): Promise<string | null> {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const { width, height } = display.size;
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: { width: Math.round(width * scale), height: Math.round(height * scale) },
  });
  const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0];
  if (!source || source.thumbnail.isEmpty()) return null;
  return `data:image/jpeg;base64,${source.thumbnail.toJPEG(75).toString("base64")}`;
}
