// Runs inside Electron (main process) against the real bundled drop-worker.js and Electron's printToPDF.
//   node scripts/bundle-drop-check.mjs && npx electron out/main/drop-check.js   (results: out/drop-check.log)
import { app } from "electron";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { writeFile } from "node:fs/promises";
import { appendFileSync } from "node:fs";
const LOG = join(__dirname, "..", "drop-check.log");
const log = (m: string) => appendFileSync(LOG, `${m}\n`);
import { configureRoots } from "../src/main/drop/paths";
import { registerPaths } from "../src/main/drop/registry";
import { runJob } from "../src/main/drop/jobs";
import { runTask } from "../src/main/drop/worker-client";
import { DEFAULT_SETTINGS } from "../src/shared/types";
import type { JobResult } from "../src/shared/drop";

log("module");
app.on("window-all-closed", () => {});
app.whenReady().then(async () => {
  log("ready");
  const root = mkdtempSync(join(tmpdir(), "drop-e2e-"));
  configureRoots(join(root, "temp"), join(root, "cache"));
  const out: Record<string, unknown> = { processType: process.type, electron: process.versions.electron };
  try {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    for (let i = 1; i <= 3; i++) {
      const p = pdf.addPage([595, 842]);
      p.drawText(`Chapter ${i}`, { x: 60, y: 760, size: 22, font });
      p.drawText(`The launch budget for phase ${i} is ${i * 100} thousand dollars.`, { x: 60, y: 720, size: 12, font });
    }
    const file = join(root, "report.pdf");
    await writeFile(file, await pdf.save());
    const signal = new AbortController().signal;
    log("step out.workerInfo");
    out.workerInfo = await runTask("pdf.info", { path: file }, { signal });
    log("step const text");
    const text = await runTask("pdf.text", { path: file }, { signal });
    out.workerText = text.pages.map((p) => p.text.slice(0, 60));
    log("step const [f]");
    const [f] = await registerPaths([file]);
    out.registered = { kind: f.kind, pages: f.meta?.pages, thumb: !!f.thumb, issue: f.issue };
    const results: JobResult[] = [];
    const env = {
      settings: () => DEFAULT_SETTINGS,
      outDir: () => join(root, "out"),
      ai: () => ({ provider: "mock", complete: async (r: { text: string }) => ({ text: r.text.replace(/budget/g, "presupuesto"), usage: { requests: 1, inputTokens: 1, outputTokens: 1 } }) }),
      speech: () => ({ session: async () => { throw new Error("none"); } }),
      progress: () => {},
      done: (r: JobResult) => results.push(r),
    };
    const run = async (action: string, options: Record<string, string | number | boolean>, consent = false) => {
      const n = results.length;
      const r = runJob({ action: action as never, fileIds: [f.id], options, consent }, env);
      if ("error" in r) return { error: r.error };
      while (results.length === n) await new Promise((res) => setTimeout(res, 50));
      const res = results[n];
      return { ok: res.ok, error: res.error, outputs: res.outputs.map((o) => `${o.name} (${o.size} B${o.preview ? ", preview" : ""})`) };
    };
    log("step out.convertDocx");
    out.convertDocx = await run("pdf.convert", { format: "docx" });
    log("step out.convertPng");
    out.convertPng = await run("pdf.convert", { format: "png", dpi: "96", pages: "1-2" });
    log("step out.translatePdf");
    out.translatePdf = await run("pdf.translate", { language: "Spanish" }, true);
    log("step out.compress");
    out.compress = await run("pdf.compress", { mode: "strong", quality: 50 });
  } catch (err) {
    out.error = (err as Error).stack;
  }
  log(JSON.stringify(out, null, 2));
  app.quit();
});
