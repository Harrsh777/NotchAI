/** Colour maths shared by the colour picker, QR and wallpaper tiles (ported from the V4 prototype). */
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function hex2rgb(h: string): [number, number, number] {
  h = h.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgb2hex = (r: number, g: number, b: number) =>
  "#" + [r, g, b].map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");

/** h in degrees, s and l in 0..1 */
export function rgb2hsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const M = Math.max(r, g, b);
  const m = Math.min(r, g, b);
  const l = (M + m) / 2;
  let h = 0;
  let s = 0;
  if (M !== m) {
    const d = M - m;
    s = l > 0.5 ? d / (2 - M - m) : d / (M + m);
    h = M === r ? (g - b) / d + (g < b ? 6 : 0) : M === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}
export function hsl2hex(h: number, s: number, l: number) {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return rgb2hex(f(0) * 255, f(8) * 255, f(4) * 255);
}
/** "#abc", "#aabbcc" or "rgb(1, 2, 3)" to "#aabbcc" */
export function normColor(c: string) {
  c = c.trim();
  if (c.startsWith("#")) return c.length === 4 ? rgb2hex(...hex2rgb(c)) : c.toLowerCase();
  const m = c.match(/\d+/g);
  return m && m.length >= 3 ? rgb2hex(+m[0], +m[1], +m[2]) : "#ffffff";
}
export const isDark = (h: string) => {
  const [r, g, b] = hex2rgb(h);
  return (r * 299 + g * 587 + b * 114) / 1000 < 128;
};

/** The accent colour of an image (weighted towards vivid mid-tones), as the prototype's extractAccent. Pass any CanvasImageSource-sized thing. */
export function accentFromPixels(d: ArrayLike<number>): string {
  let sx = 0;
  let sy = 0;
  let ws = 0;
  let ss = 0;
  for (let i = 0; i < d.length; i += 4) {
    const [h, s, l] = rgb2hsl(d[i], d[i + 1], d[i + 2]);
    const w = s * (1 - Math.abs(l - 0.5) * 2) ** 1.5;
    sx += Math.cos((h * Math.PI) / 180) * w;
    sy += Math.sin((h * Math.PI) / 180) * w;
    ws += w;
    ss += s * w;
  }
  if (ws < 20) return "#e8e8ea";
  const h = ((Math.atan2(sy, sx) * 180) / Math.PI + 360) % 360;
  return hsl2hex(h, clamp(ss / ws, 0.5, 0.8), 0.68);
}
