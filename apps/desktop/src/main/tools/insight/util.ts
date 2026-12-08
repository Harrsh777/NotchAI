/** Small pure helpers for the insight tiles (kept free of Electron imports so tests can load them). */

export function validCoords(lat: unknown, lon: unknown): lat is number {
  return typeof lat === "number" && typeof lon === "number" && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

/** A safe file name (no folders, no reserved characters) that always ends in the given extension. */
export function safeFileName(name: unknown, ext: "png" | "svg", fallback = "qr-code"): string {
  let base = typeof name === "string" ? name : "";
  base = base.split(/[\\/]/).pop() ?? "";
  base = base.replace(/\.(png|svg)$/i, "");
  // eslint-disable-next-line no-control-regex
  base = base.replace(/[<>:"|?*\u0000-\u001f]/g, "").replace(/^[. ]+|[. ]+$/g, "").slice(0, 80);
  if (!base || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base)) base = fallback;
  return `${base}.${ext}`;
}

/** `reg query "HKCU\Control Panel\Desktop" /v WallPaper` -> the path (with %VARS% expanded through `env`). */
export function parseRegWallpaper(out: string, env: Record<string, string | undefined> = process.env): string | null {
  const m = /WallPaper\s+REG_(?:EXPAND_)?SZ\s+(.*?)\s*$/im.exec(out);
  const raw = m?.[1]?.trim();
  if (!raw) return null;
  return raw.replace(/%([^%]+)%/g, (all, k: string) => env[k] ?? env[k.toUpperCase()] ?? all);
}

export const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;
