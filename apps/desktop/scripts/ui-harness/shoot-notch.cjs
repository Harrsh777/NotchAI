// Screenshot the full notch harness. Usage (from apps/desktop):
//   npx vite build -c scripts/ui-harness/vite.config.mts && npx electron scripts/ui-harness/shoot-notch.cjs [name-prefix]
// Each shot: [name, js-run-in-page]. The js can call hover()/click(sel)/w(ms) helpers. PNGs land in scripts/ui-harness/shots/.
const { app, BrowserWindow } = require("electron");
const fs = require("fs"), path = require("path"), http = require("http");
const dist = path.join(__dirname, process.env.HARNESS_DIST || "dist"), out = path.join(__dirname, process.env.HARNESS_SHOTS || "shots");
fs.mkdirSync(out, { recursive: true });
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
const srv = http.createServer((q, r) => { const p = path.join(dist, decodeURIComponent(q.url.split("?")[0])); fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { "content-type": mime[path.extname(p)] || "application/octet-stream" }); r.end(d); }); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const HELPERS = `const w=(ms)=>new Promise(r=>setTimeout(r,ms));const $=(s)=>document.querySelector(s);
const click=async(s)=>{const e=typeof s==='string'?$(s):s;e.click();await w(450)};
const hoverNotch=async()=>{$('.notch').dispatchEvent(new MouseEvent('mouseover',{bubbles:true,relatedTarget:document.body}));await w(900)};
const openTool=async(name)=>{await hoverNotch();const t=[...document.querySelectorAll('.tile')].find(x=>x.textContent.includes(name)||x.querySelector('svg')&&0);if(t)t.click();await w(900)};`;
const SHOTS = [
  ["00-idle", ``],
  ["01-home", `await hoverNotch()`],
  ["02-home-page2", `await hoverNotch(); document.querySelectorAll('.dots button')[1].click(); await w(700)`],
  ["03-home-page3", `await hoverNotch(); document.querySelectorAll('.dots button')[2].click(); await w(700)`],
  ["04-teleprompter", `await hoverNotch(); document.querySelector('.tile').click(); await w(1000)`],
];
const extra = process.env.SHOTS_FILE ? require(path.resolve(process.env.SHOTS_FILE)) : [];
const only = process.argv[2];
const list = [...SHOTS, ...extra].filter((s) => !only || s[0].startsWith(only));
app.whenReady().then(async () => {
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const port = srv.address().port;
  const win = new BrowserWindow({ width: 900, height: 600, show: true, x: -4000, y: 0, skipTaskbar: true, focusable: false, webPreferences: { contextIsolation: false, backgroundThrottling: false } });
  win.setContentSize(900, 600);
  const errs = [];
  win.webContents.on("console-message", (e) => { const m = e.message ?? ""; if (e.level === "error" || e.level === 3) errs.push(m); });
  for (const [name, js] of list) {
    errs.length = 0;
    await win.loadURL("about:blank"); await win.loadURL(`http://127.0.0.1:${port}/notch-full.html`);
    await wait(1200);
    if (js) { try { await win.webContents.executeJavaScript(`(async()=>{${HELPERS}${js}})()`); } catch (e) { errs.push("step: " + e.message); } await wait(400); }
    fs.writeFileSync(path.join(out, name + ".png"), (await win.webContents.capturePage()).toPNG());
    console.log(name, errs.length ? "ERR " + errs.join(" | ") : "ok");
  }
  srv.close(); app.quit();
});
