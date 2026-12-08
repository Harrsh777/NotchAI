import test from "node:test";
import assert from "node:assert/strict";
import { TILE_CSP, TileDocs, MAX_TILE_CODE } from "../src/main/tools/insight/tiledoc";
import { parseRegWallpaper, safeFileName, validCoords, PNG_DATA_URL } from "../src/main/tools/insight/util";
import { makeQR } from "../src/renderer/src/notch/tools/qrsvg";
import { accentFromPixels, hex2rgb, hsl2hex, normColor, rgb2hex, rgb2hsl } from "../src/renderer/src/notch/tools/colorutil";

let n = 0;
const docs = () => new TileDocs(() => `abcdef0${++n}-0000-4000-8000-000000000000`);

test("tile CSP forbids network, parents and navigation", () => {
  for (const d of ["default-src 'none'", "connect-src 'none'", "script-src 'unsafe-inline'", "form-action 'none'", "base-uri 'none'"]) assert.ok(TILE_CSP.includes(d), d);
  assert.ok(!/https?:|'self'|frame-ancestors|\*/.test(TILE_CSP.replace("data: blob:", "")));
});

test("tile protocol serves a registered document with its own CSP", async () => {
  const t = docs();
  const id = t.put(`<div id=a></div><script>document.title='x'</script>`);
  const r = t.respond(t.url(id));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-security-policy"), TILE_CSP);
  assert.match(r.headers.get("content-type")!, /text\/html/);
  const body = await r.text();
  assert.match(body, /<script>document\.title='x'<\/script>/);
  assert.match(body, /^<!doctype html>/);
});

test("tile protocol rejects unknown ids, other hosts, schemes and path tricks", () => {
  const t = docs();
  const id = t.put("<p>hi</p>");
  assert.equal(t.respond("notchai-tile://tile/nope").status, 404);
  assert.equal(t.respond(`notchai-tile://evil/${id}`).status, 404);
  assert.equal(t.respond(`https://tile/${id}`).status, 404);
  assert.equal(t.respond(`notchai-tile://tile/${id}/../${id}x`).status, 404);
  assert.equal(t.respond("garbage").status, 404);
  t.drop(id);
  assert.equal(t.respond(t.url(id)).status, 404);
});

test("tile size is capped", () => {
  assert.throws(() => docs().put("x".repeat(MAX_TILE_CODE + 1)));
  assert.throws(() => docs().put(5 as unknown as string));
});

test("file names are made safe", () => {
  assert.equal(safeFileName("qr-code", "png"), "qr-code.png");
  assert.equal(safeFileName("..\..\evil:name?.svg", "svg"), "evilname.svg");
  assert.equal(safeFileName("../../x.png", "png"), "x.png");
  assert.equal(safeFileName("CON", "png"), "qr-code.png");
  assert.equal(safeFileName(42, "svg"), "qr-code.svg");
  assert.equal(safeFileName("a.PNG", "png"), "a.png");
});

test("coordinates and data URLs are validated", () => {
  assert.ok(validCoords(28.6, 77.2));
  assert.ok(!validCoords(91, 0) && !validCoords(0, 181) && !validCoords(NaN, 0) && !validCoords("1", 2));
  assert.ok(PNG_DATA_URL.test("data:image/png;base64,iVBORw0KGgo="));
  assert.ok(!PNG_DATA_URL.test("data:image/svg+xml;base64,AAAA") && !PNG_DATA_URL.test("data:image/png;base64,AA AA"));
});

test("registry wallpaper output is parsed", () => {
  const out = "\r\nHKEY_CURRENT_USER\Control Panel\Desktop\r\n    WallPaper    REG_SZ    C:\Users\Me\Pictures\my wall.jpg\r\n\r\n";
  assert.equal(parseRegWallpaper(out), "C:\Users\Me\Pictures\my wall.jpg");
  assert.equal(parseRegWallpaper("    WallPaper    REG_EXPAND_SZ    %APPDATA%\w.png\r\n", { APPDATA: "C:\A" }), "C:\A\w.png");
  assert.equal(parseRegWallpaper("    WallPaper    REG_SZ    \r\n"), null);
  assert.equal(parseRegWallpaper("ERROR: nope"), null);
});

test("QR svg: styles, corners, colour safety", () => {
  const o = { style: "rounded", corner: "rounded", bg: "white", fg: "#14a3a8" } as const;
  const a = makeQR("https://notchai.app", o);
  assert.match(a, /^<svg [^>]*viewBox="0 0 \d+ \d+"/);
  assert.ok(a.includes('rx=".3"') && a.includes('fill="#14a3a8"') && a.includes('fill="#ffffff"'));
  assert.ok(makeQR("x", { ...o, style: "dots" }).includes("<circle"));
  assert.ok(makeQR("x", { ...o, corner: "circle" }).includes('r="3"'));
  assert.ok(!makeQR("x", { ...o, bg: "clear" }).includes("<rect width"));
  assert.ok(makeQR("x", { ...o, bg: "night", fg: "#111111" }).includes('fill="#ffffff"'), "dark code on a night background is flipped");
  assert.ok(makeQR("x", { ...o, fg: "#ffffff" }).includes('fill="#111214"'), "white code on white is fixed");
  assert.ok(!makeQR("x", { ...o, fg: "red;\"><script>" }).includes("script"), "fg is sanitised");
  assert.ok(makeQR("", o).length > 100);
});

test("colour maths round-trips", () => {
  assert.deepEqual(hex2rgb("#abc"), [170, 187, 204]);
  assert.equal(rgb2hex(255, 0, 128), "#ff0080");
  assert.equal(normColor("rgb(10, 20, 30)"), "#0a141e");
  assert.equal(normColor("#ABC"), "#aabbcc");
  const [h, s, l] = rgb2hsl(...hex2rgb("#3d6ff2"));
  assert.equal(hsl2hex(h, s, l), "#3d6ff2");
});

test("accent extraction prefers vivid colours and falls back for grey", () => {
  const px = (r: number, g: number, b: number, count = 100) => Array.from({ length: count }).flatMap(() => [r, g, b, 255]);
  const grey = accentFromPixels(px(120, 120, 120));
  assert.equal(grey, "#e8e8ea");
  const blue = accentFromPixels([...px(20, 60, 220, 200), ...px(40, 40, 40, 100)]);
  const [r, , b] = hex2rgb(blue);
  assert.ok(b > r, blue);
});
