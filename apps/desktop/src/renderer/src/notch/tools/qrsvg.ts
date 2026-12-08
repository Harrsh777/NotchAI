import qrcode from "qrcode-generator";
import { isDark } from "./colorutil";

export interface QrOptions {
  style: "dots" | "rounded" | "square";
  corner: "square" | "rounded" | "circle";
  bg: "white" | "cream" | "night" | "clear";
  fg: string;
}

const BG = { white: "#ffffff", cream: "#f5efe3", night: "#111216", clear: "none" } as const;

/** Styled QR code as a standalone SVG string (ported from the V4 prototype). */
export function makeQR(text: string, o: QrOptions): string {
  const q = qrcode(0, "M");
  q.addData(text || " ");
  q.make();
  const n = q.getModuleCount();
  const m = 2;
  const S = n + m * 2;
  const bg = BG[o.bg] ?? BG.white;
  let fg = /^#[0-9a-f]{6}$/i.test(o.fg) ? o.fg : "#111214";
  if (o.bg === "night" && isDark(fg)) fg = "#ffffff";
  if (o.bg !== "night" && o.bg !== "clear" && !isDark(fg) && fg.toLowerCase() === "#ffffff") fg = "#111214";
  const finder = (r: number, c: number) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}">`;
  if (bg !== "none") s += `<rect width="${S}" height="${S}" fill="${bg}"/>`;
  s += `<g fill="${fg}">`;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (!q.isDark(r, c) || finder(r, c)) continue;
      const x = c + m;
      const y = r + m;
      s += o.style === "dots" ? `<circle cx="${x + 0.5}" cy="${y + 0.5}" r=".43"/>` : o.style === "rounded" ? `<rect x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".3"/>` : `<rect x="${x}" y="${y}" width="1.02" height="1.02"/>`;
    }
  s += "</g>";
  for (const [r, c] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    const x = c + m;
    const y = r + m;
    if (o.corner === "circle") s += `<circle cx="${x + 3.5}" cy="${y + 3.5}" r="3" fill="none" stroke="${fg}" stroke-width="1"/><circle cx="${x + 3.5}" cy="${y + 3.5}" r="1.55" fill="${fg}"/>`;
    else {
      const R = o.corner === "rounded" ? [1.9, 0.9] : [0, 0];
      s += `<rect x="${x + 0.5}" y="${y + 0.5}" width="6" height="6" rx="${R[0]}" fill="none" stroke="${fg}" stroke-width="1"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="${R[1]}" fill="${fg}"/>`;
    }
  }
  return s + "</svg>";
}
