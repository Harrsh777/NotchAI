import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";

/** Images -> PDF with pdf-lib (worker-safe: no Electron). One page per image, in order. */

const PAGE = { a4: [595.28, 841.89], letter: [612, 792] } as const;
const MARGIN = 36; // 0.5 inch

export async function imagesToPdf(
  p: { images: { path: string; format: "jpg" | "png"; width: number; height: number }[]; out: string; pageSize: "fit" | "a4" | "letter" },
  progress?: (stage: string, percent?: number) => void,
): Promise<{ pages: number; size: number }> {
  if (!p.images.length) throw new Error("No images to put in the PDF.");
  const doc = await PDFDocument.create();
  doc.setCreator("NotchAI");
  doc.setProducer("NotchAI NotchDrop");
  for (let i = 0; i < p.images.length; i++) {
    const im = p.images[i];
    const bytes = await readFile(im.path);
    const embedded = im.format === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    // Pixels are treated as 96 DPI: 1 px = 0.75 pt.
    const w = im.width * 0.75;
    const h = im.height * 0.75;
    if (p.pageSize === "fit") {
      const page = doc.addPage([w, h]);
      page.drawImage(embedded, { x: 0, y: 0, width: w, height: h });
    } else {
      let [pw, ph]: number[] = [...PAGE[p.pageSize]];
      if (w > h) [pw, ph] = [ph, pw]; // landscape for wide images
      const scale = Math.min((pw - MARGIN * 2) / w, (ph - MARGIN * 2) / h, 1);
      const dw = w * scale;
      const dh = h * scale;
      const page = doc.addPage([pw, ph]);
      page.drawImage(embedded, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
    }
    progress?.(`Added page ${i + 1} of ${p.images.length}`, Math.round(((i + 1) / p.images.length) * 100));
  }
  const bytes = await doc.save({ useObjectStreams: true });
  const tmp = `${p.out}.part`;
  await writeFile(tmp, bytes);
  await rename(tmp, p.out);
  return { pages: p.images.length, size: (await stat(p.out)).size };
}
