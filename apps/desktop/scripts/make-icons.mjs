// Generates the NotchAI app + tray icons (PNG + ICO) procedurally: a black notch pill with an amber glow.
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
function png(size, px) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const clamp = (v) => Math.max(0, Math.min(1, v));
// Signed distance to a rounded rectangle centred at (0,0).
const sdRound = (x, y, hw, hh, r) => { const qx = Math.abs(x) - hw + r, qy = Math.abs(y) - hh + r; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r; };

function draw(size, { tray = false } = {}) {
  const px = Buffer.alloc(size * size * 4); const ss = 4;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
      const u = (x + (sx + 0.5) / ss) / size - 0.5, v = (y + (sy + 0.5) / ss) / size - 0.5;
      let cr = 0, cg = 0, cb = 0, ca = 0;
      if (!tray) { // app icon: dark squircle tile
        const d = sdRound(u, v, 0.47, 0.47, 0.2);
        if (d < 0) { const t = clamp(v + 0.5); cr = 0.07 + 0.03 * (1 - t); cg = 0.07 + 0.03 * (1 - t); cb = 0.09 + 0.04 * (1 - t); ca = 1; }
      }
      // amber glow beneath the pill
      const gd = Math.hypot(u / 0.34, (v - 0.08) / 0.16);
      const glow = clamp(1 - gd) ** 1.6 * (tray ? 0 : 0.95);
      cr = cr * (1 - glow) + 1.0 * glow; cg = cg * (1 - glow) + 0.62 * glow; cb = cb * (1 - glow) + 0.18 * glow; ca = Math.max(ca, glow);
      // the notch pill
      const pd = tray ? sdRound(u, v, 0.44, 0.2, 0.2) : sdRound(u, v + 0.06, 0.3, 0.11, 0.11);
      if (pd < 0) {
        if (tray) { cr = 1; cg = 1; cb = 1; ca = 1; }
        else { cr = 0.01; cg = 0.01; cb = 0.012; ca = 1; }
        // camera dot
        const cd = Math.hypot(u - (tray ? 0.22 : 0.16), v + (tray ? 0 : 0.06));
        if (cd < (tray ? 0.09 : 0.035)) { if (tray) { ca = 0; } else { cr = 0.2; cg = 0.3; cb = 0.55; } }
      }
      r += cr * ca; g += cg * ca; b += cb * ca; a += ca;
    }
    const n = ss * ss, i = (y * size + x) * 4;
    px[i + 3] = Math.round((a / n) * 255);
    if (a > 0) { px[i] = Math.round((r / a) * 255); px[i + 1] = Math.round((g / a) * 255); px[i + 2] = Math.round((b / a) * 255); }
  }
  return png(size, px);
}
function ico(images) {
  const header = Buffer.alloc(6); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length; const dirs = [];
  for (const { size, data } of images) { const d = Buffer.alloc(16); d[0] = size >= 256 ? 0 : size; d[1] = size >= 256 ? 0 : size; d.writeUInt16LE(1, 4); d.writeUInt16LE(32, 6); d.writeUInt32LE(data.length, 8); d.writeUInt32LE(offset, 12); offset += data.length; dirs.push(d); }
  return Buffer.concat([header, ...dirs, ...images.map((i) => i.data)]);
}
const sizes = [16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, data: draw(size) }));
writeFileSync("resources/icon.png", draw(512));
writeFileSync("resources/icon.ico", ico(sizes));
writeFileSync("resources/tray.png", draw(32, { tray: true }));
writeFileSync("resources/tray@2x.png", draw(64, { tray: true }));
console.log("icons written");
