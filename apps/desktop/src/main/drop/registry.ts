import { randomUUID } from "node:crypto";
import { lstat, mkdir, realpath, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { DROP_LIMITS, type DropFile } from "../../shared/drop";
import { detectFile, toDropFile } from "./detect";
import { dropTempRoot } from "./paths";
import type { RegFile } from "./job-types";
import { runTask } from "./worker-client";
import { imageMeta } from "./processors/image";
import { mediaMeta } from "./processors/media";

/**
 * Files the user dropped. The renderer gets opaque ids; paths stay here. Each file is identified from its
 * contents and then validated by actually opening it (image decoder, PDF parser, media demuxer, ZIP directory),
 * so corrupt, encrypted or oversized files are flagged before any action is offered.
 */

const files = new Map<string, RegFile>();
const MAX_REGISTERED = 300;

function remember(f: RegFile) {
  files.set(f.info.id, f);
  while (files.size > MAX_REGISTERED) files.delete(files.keys().next().value!);
}

export function getFile(id: string) {
  return files.get(id);
}

async function enrich(path: string, info: DropFile): Promise<DropFile> {
  if (info.issue) return info;
  const signal = AbortSignal.timeout(30_000);
  try {
    if (info.kind === "image") {
      const m = await imageMeta(path, info.format);
      return { ...info, thumb: m.thumb, meta: { width: m.width, height: m.height, hasAlpha: m.hasAlpha } };
    }
    if (info.kind === "pdf") {
      const m = await runTask("pdf.info", { path }, { signal, timeoutMs: 30_000 });
      if (m.encrypted) return { ...info, issue: "encrypted", issueText: "This PDF is password-protected. Open it, save a copy without a password, and drop that." };
      if (m.pages > DROP_LIMITS.maxPdfPages) return { ...info, issue: "too-large", issueText: `This PDF has ${m.pages} pages. NotchDrop handles up to ${DROP_LIMITS.maxPdfPages}.`, meta: { pages: m.pages } };
      return { ...info, thumb: m.thumb, meta: { pages: m.pages } };
    }
    if (info.kind === "audio" || info.kind === "video") {
      const m = await mediaMeta(path, signal);
      if (info.kind === "video" && !m.hasVideo && m.hasAudio) info = { ...info, kind: "audio", format: info.format === "MP4" ? "M4A" : info.format };
      if (!m.hasAudio && !m.hasVideo) return { ...info, issue: "corrupt", issueText: "This file has no playable audio or video." };
      return { ...info, thumb: m.thumb, meta: { duration: m.duration, width: m.width, height: m.height } };
    }
    if (info.kind === "archive") {
      const m = await runTask("zip.inspect", { path }, { signal, timeoutMs: 30_000 });
      if (m.files > 0 && m.encrypted === m.files) return { ...info, issue: "encrypted", issueText: "Every file in this ZIP is password-protected. NotchDrop can't open encrypted archives.", meta: { entries: m.files } };
      return { ...info, meta: { entries: m.files } };
    }
  } catch (err) {
    const e = err as Error & { code?: string };
    if (e.code === "limit") return { ...info, issue: "too-large", issueText: e.message };
    return { ...info, issue: "corrupt", issueText: e.message && e.message.length < 200 ? e.message : `This ${info.format} file looks damaged and couldn't be opened.` };
  }
  return info;
}

export async function registerPaths(paths: string[]): Promise<DropFile[]> {
  const unique = [...new Set(paths.filter((p) => typeof p === "string" && p.length > 0 && p.length < 4000))].slice(0, DROP_LIMITS.maxFiles);
  return Promise.all(
    unique.map(async (raw) => {
      const id = randomUUID();
      const name = basename(raw);
      try {
        const st = await lstat(raw);
        // Folders, devices, pipes and links aren't files we should read.
        if (st.isSymbolicLink()) {
          const real = await realpath(raw);
          const rs = await lstat(real);
          if (!rs.isFile()) throw new Error("not-file");
        } else if (!st.isFile()) throw new Error(st.isDirectory() ? "folder" : "not-file");
        const det = await detectFile(raw, name);
        const info = await enrich(raw, toDropFile(id, name, det));
        remember({ info, path: raw });
        return info;
      } catch (err) {
        const folder = (err as Error).message === "folder";
        const info: DropFile = {
          id,
          name,
          ext: "",
          size: 0,
          kind: "unknown",
          format: folder ? "Folder" : "Unknown",
          mime: "",
          issue: "unsupported",
          issueText: folder ? "Folders can't be dropped yet. Zip the folder, or drop the files inside it." : "NotchDrop couldn't read this file. It may have been moved or you may not have access.",
        };
        return info;
      }
    }),
  );
}

/** Dragged text (from a browser or document) becomes a temporary .txt document. */
export async function registerText(text: string): Promise<DropFile[]> {
  const body = text.slice(0, 2_000_000);
  const dir = join(dropTempRoot(), "dropped-text");
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${randomUUID()}.txt`);
  await writeFile(path, body, "utf8");
  const first = body.trim().split(/\s+/).slice(0, 6).join(" ").replace(/[^\p{L}\p{N} _-]/gu, "").slice(0, 40) || "Dropped text";
  const id = randomUUID();
  const det = await detectFile(path, `${first}.txt`);
  const info = toDropFile(id, `${first}.txt`, det);
  remember({ info, path });
  return [info];
}
