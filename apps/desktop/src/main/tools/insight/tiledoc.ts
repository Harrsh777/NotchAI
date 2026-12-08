/** Documents for user-built tiles, served from the `notchai-tile:` scheme with their own locked-down CSP. Pure logic (no Electron imports) so it can be tested. */

export const TILE_SCHEME = "notchai-tile";
export const MAX_TILE_CODE = 200_000;
const MAX_DOCS = 300;

/** No network, no parent access, no navigation: the tile can only run its own inline script and draw. */
export const TILE_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "media-src data: blob:",
  "font-src data:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

const HEAD = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;color:#f2f2f4;font-family:-apple-system,system-ui,"Segoe UI",sans-serif;background:transparent;overflow:hidden}</style></head><body>`;

export function wrapTileDoc(code: string) {
  return `${HEAD}${code}</body></html>`;
}

/** Holds the HTML of the tiles the renderer has registered, keyed by an unguessable id. */
export class TileDocs {
  private docs = new Map<string, string>();
  constructor(private newId: () => string) {}

  put(code: string): string {
    if (typeof code !== "string" || code.length > MAX_TILE_CODE) throw new Error("That tile is too large.");
    const id = this.newId();
    this.docs.set(id, wrapTileDoc(code));
    while (this.docs.size > MAX_DOCS) this.docs.delete(this.docs.keys().next().value as string);
    return id;
  }
  drop(id: string) {
    this.docs.delete(id);
  }
  get(id: string) {
    return this.docs.get(id);
  }
  url(id: string) {
    return `${TILE_SCHEME}://tile/${id}`;
  }

  /** The protocol handler: GET notchai-tile://tile/<id> */
  respond(rawUrl: string): Response {
    let id = "";
    try {
      const u = new URL(rawUrl);
      if (u.protocol !== `${TILE_SCHEME}:` || u.hostname !== "tile") throw new Error("bad host");
      id = u.pathname.replace(/^\//, "");
    } catch {
      return new Response("Not found", { status: 404 });
    }
    const html = /^[a-f0-9-]{8,64}$/.test(id) ? this.docs.get(id) : undefined;
    if (html === undefined) return new Response("Not found", { status: 404 });
    return new Response(html, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": TILE_CSP,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
      },
    });
  }
}
