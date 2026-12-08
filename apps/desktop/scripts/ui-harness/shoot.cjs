const { app, BrowserWindow } = require("electron");
const fs = require("fs"), path = require("path");
const dist = path.join(__dirname, "dist"), out = path.join(__dirname, "shots");
fs.mkdirSync(out, { recursive: true });
const http=require("http");const mime={".html":"text/html",".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml"};
const srv=http.createServer((q,r)=>{const p=path.join(dist,decodeURIComponent(q.url.split("?")[0]));fs.readFile(p,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{"content-type":mime[path.extname(p)]||"application/octet-stream"});r.end(d)})});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// [name, page, query, width, height, steps(js run in page)]
const only = process.env.ONLY; const S0 = [
  ["01-drop-pdf", "notch", "files=pdf", 680, 520, ""],
  ["02-share-form", "notch", "files=pdf", 680, 640, `document.querySelectorAll('.drop-primary-card')[0].click()`],
  ["03-share-advanced", "notch", "files=pdf", 680, 760, `document.querySelectorAll('.drop-primary-card')[0].click(); await w(300); document.querySelector('.sh-more').click()`],
  ["04-share-uploading", "notch", "files=pdf&hold=1", 680, 560, `document.querySelectorAll('.drop-primary-card')[0].click(); await w(300); [...document.querySelectorAll('button')].find(b=>/generate link/i.test(b.textContent)&&!b.closest('.drop-primary-card')).click(); await w(900)`],
  ["05-share-ready", "notch", "files=pdf", 680, 600, `document.querySelectorAll('.drop-primary-card')[0].click(); await w(300); [...document.querySelectorAll('button')].find(b=>/generate link/i.test(b.textContent)&&!b.closest('.drop-primary-card')).click(); await w(2200)`],
  ["06-mail-composer", "notch", "files=pdf", 680, 760, `document.querySelectorAll('.drop-primary-card')[1].click()`],
  ["07-mail-multi-risky", "notch", "files=risky", 680, 760, `document.querySelectorAll('.drop-primary-card')[1].click()`],
  ["08-mail-oversize", "notch", "files=big", 680, 800, `document.querySelectorAll('.drop-primary-card')[1].click()`],
  ["09-mail-connect", "notch", "files=pdf&accounts=0", 680, 520, `document.querySelectorAll('.drop-primary-card')[1].click()`],
  ["10-studio-share", "studio", "page=share", 1100, 800, ""],
  ["11-studio-share-settings", "studio", "page=share", 1100, 900, `await w(300); document.querySelector('.sl-actions .btn.ghost').click()`],
  ["12-studio-share-empty", "studio", "page=share&empty=1", 1100, 500, ""],
  ["13-studio-mail", "studio", "page=mail", 1100, 800, ""],
  ["14-studio-mail-none", "studio", "page=mail&accounts=0", 1100, 700, ""],
];
const S = only ? S0.filter(x=>x[0].startsWith(only)) : S0;
app.whenReady().then(async () => {
  await new Promise(r=>srv.listen(0,"127.0.0.1",r));const port=srv.address().port;
  const win = new BrowserWindow({ width: 1100, height: 900, show: true, x: 0, y: 0, webPreferences: { contextIsolation: false, backgroundThrottling: false } });
  const errs = [];
  win.webContents.on("console-message", (e) => { const m=e.message??""; if(e.level==="error"||e.level===3) errs.push(m); });
  for (const [name, page, q, width, height, js] of S) {
    errs.length=0; win.setContentSize(width,height);
    await win.loadURL("about:blank"); await win.loadURL(`http://127.0.0.1:${port}/${page}.html?${q}`);
    await wait(1600);
    if (js) { try { await win.webContents.executeJavaScript(`(async()=>{const w=(ms)=>new Promise(r=>setTimeout(r,ms));${js}})()`); } catch (e) { errs.push("step: " + e.message); } await wait(500); }
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(out, name + ".png"), img.toPNG());
    console.log(name, errs.length ? "ERR " + errs.join(" | ") : "ok");
  }
  srv.close();app.quit();
});
