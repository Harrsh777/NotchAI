/** Pure geometry for the screenshot overlay: the user drags in CSS pixels, the capture is in device pixels. */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Size {
  w: number;
  h: number;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);

/** Overlay selection (CSS px of a `view`-sized page) -> pixel rect inside an `img`-sized capture; null if empty or invalid. */
export function cropRect(sel: Rect, view: Size, img: Size): Rect | null {
  const vals = [sel.x, sel.y, sel.w, sel.h, view.w, view.h, img.w, img.h].map(num);
  if (vals.some(Number.isNaN) || view.w <= 0 || view.h <= 0 || img.w <= 0 || img.h <= 0) return null;
  const x0 = Math.max(0, Math.min(view.w, sel.x));
  const y0 = Math.max(0, Math.min(view.h, sel.y));
  const x1 = Math.max(0, Math.min(view.w, sel.x + sel.w));
  const y1 = Math.max(0, Math.min(view.h, sel.y + sel.h));
  const kx = img.w / view.w;
  const ky = img.h / view.h;
  const x = Math.max(0, Math.min(img.w - 1, Math.round(Math.min(x0, x1) * kx)));
  const y = Math.max(0, Math.min(img.h - 1, Math.round(Math.min(y0, y1) * ky)));
  const w = Math.min(img.w - x, Math.round(Math.abs(x1 - x0) * kx));
  const h = Math.min(img.h - y, Math.round(Math.abs(y1 - y0) * ky));
  return w < 1 || h < 1 ? null : { x, y, w, h };
}
