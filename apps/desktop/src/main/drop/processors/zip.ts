import type { ActionId, ZipEntryInfo } from "../../../shared/drop";
import { runLongTask } from "../ai-ops";
import { DropError, type DocPage, type Handler } from "../job-types";
import { stemOf, uniquePath } from "../paths";
import { runTask } from "../worker-client";

/** ZIP actions. All parsing / inflation happens on the worker thread (zip-core.ts). */

const fmtSize = (n: number) =>
  n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(2)} GB` : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`;

/** An indented tree of the archive's entries (folders implied by paths are shown too). */
export function treeListing(entries: ZipEntryInfo[], max = 1500): string {
  type Node = { children: Map<string, Node>; size?: number; dir: boolean };
  const root: Node = { children: new Map(), dir: true };
  for (const e of entries) {
    const parts = e.path.replace(/\/$/, "").split("/");
    let n = root;
    parts.forEach((part, i) => {
      const last = i === parts.length - 1;
      let c = n.children.get(part);
      if (!c) {
        c = { children: new Map(), dir: !last || e.dir };
        n.children.set(part, c);
      }
      if (last && !e.dir) c.size = e.size;
      n = c;
    });
  }
  const lines: string[] = [];
  const walk = (n: Node, depth: number) => {
    const kids = [...n.children.entries()].sort(([a, x], [b, y]) => (x.dir === y.dir ? a.localeCompare(b) : x.dir ? -1 : 1));
    for (const [name, c] of kids) {
      if (lines.length >= max) return;
      lines.push(`${"  ".repeat(depth)}${c.dir ? "📁 " : ""}${name}${c.dir ? "/" : `  (${fmtSize(c.size ?? 0)})`}`);
      if (c.dir) walk(c, depth + 1);
    }
  };
  walk(root, 0);
  if (lines.length >= max) lines.push(`… and more (${entries.length.toLocaleString()} entries in total)`);
  return lines.join("\n");
}

const extract: Handler = async (ctx) => {
  const f = ctx.files[0];
  const base = String(ctx.options.dest ?? "").trim() || ctx.outDir;
  ctx.progress("Checking the archive…");
  const dest = await uniquePath(base, stemOf(f.info.name));
  const r = await runTask("zip.extract", { path: f.path, dest }, { signal: ctx.signal, onProgress: ctx.progress, timeoutMs: 60 * 60_000 });
  const warnings = r.skipped.slice(0, 30).map((s) => `Skipped "${s.path}": ${s.reason}.`);
  if (r.skipped.length > 30) warnings.push(`…and ${r.skipped.length - 30} more skipped.`);
  if (!r.files && r.skipped.length) throw new DropError("Nothing could be extracted safely from this archive.", "invalid");
  return {
    files: [],
    warnings,
    stats: { folder: r.folder, Files: r.files, Size: fmtSize(r.bytes), Skipped: r.skipped.length },
    text: `Extracted ${r.files.toLocaleString()} file${r.files === 1 ? "" : "s"} (${fmtSize(r.bytes)}) to:\n${r.folder}`,
    textFormat: "plain",
  };
};

const inspect: Handler = async (ctx) => {
  const r = await runTask("zip.inspect", { path: ctx.files[0].path }, { signal: ctx.signal, onProgress: ctx.progress });
  const ratio = r.totalSize ? Math.round((1 - r.compressedSize / r.totalSize) * 100) : 0;
  return {
    entries: r.entries,
    warnings: r.warnings,
    stats: {
      Files: r.files,
      Folders: r.dirs,
      "Total size": fmtSize(r.totalSize),
      "Archive size": fmtSize(ctx.files[0].info.size),
      "Space saved": `${Math.max(0, ratio)}%`,
      ...(r.encrypted ? { "Password-protected": r.encrypted } : {}),
      ...(r.nested ? { "Nested archives": r.nested } : {}),
    },
    text: treeListing(r.entries),
    textFormat: "plain",
    textName: `${stemOf(ctx.files[0].info.name)} (contents)`,
  };
};

const summarize: Handler = async (ctx) => {
  const f = ctx.files[0];
  const listing = await runTask("zip.inspect", { path: f.path }, { signal: ctx.signal });
  ctx.progress("Reading documents inside…");
  const r = await runTask("zip.texts", { path: f.path, maxBytes: 400_000, maxFiles: 200 }, { signal: ctx.signal, onProgress: ctx.progress });
  const fileList = listing.entries
    .filter((e) => !e.dir)
    .slice(0, 400)
    .map((e) => `- ${e.path} (${e.type}, ${fmtSize(e.size)})`)
    .join("\n");
  const pages: DocPage[] = [
    { n: 1, label: "File list", text: `Archive "${f.info.name}": ${listing.files} files, ${fmtSize(listing.totalSize)} uncompressed.\n${fileList}${listing.files > 400 ? "\n- …" : ""}` },
    ...r.docs.map((d, i) => ({ n: i + 2, label: d.path, text: d.text })),
  ];
  const out = await runLongTask(ctx.ai, "zip-summary", pages, { signal: ctx.signal, progress: ctx.progress });
  const warnings = r.docs.length ? [] : ["No readable documents were found inside, so the summary is based on file names only."];
  return {
    text: out.text,
    textFormat: "markdown",
    textName: `${stemOf(f.info.name)} (summary)`,
    usage: out.usage,
    warnings,
    stats: { "Documents read": r.docs.length, "Files skipped": r.skipped.length },
  };
};

const search: Handler = async (ctx) => {
  const query = String(ctx.options.query ?? "").trim();
  if (!query) throw new DropError("Type a file name or some text to search for.", "invalid");
  const f = ctx.files[0];
  const [listing, r] = await Promise.all([
    runTask("zip.inspect", { path: f.path }, { signal: ctx.signal }),
    runTask("zip.search", { path: f.path, query, maxResults: 200 }, { signal: ctx.signal, onProgress: ctx.progress }),
  ]);
  const byPath = new Map(listing.entries.map((e) => [e.path, e]));
  const entries: ZipEntryInfo[] = [];
  const seen = new Set<string>();
  for (const m of r.matches) {
    if (seen.has(m.path)) continue;
    seen.add(m.path);
    const e = byPath.get(m.path);
    if (e) entries.push(e);
  }
  const text = r.matches.length
    ? r.matches.map((m) => (m.type === "name" ? `📄 ${m.path}  (name matches)` : `🔎 ${m.path}\n   ${m.snippet ?? ""}`)).join("\n")
    : `Nothing matching "${query}" was found.`;
  return {
    entries,
    text,
    textFormat: "plain",
    textName: `${stemOf(f.info.name)} (search ${query.slice(0, 30)})`,
    stats: { Matches: r.matches.length, "Files searched": r.searched },
  };
};

export const zipHandlers: Partial<Record<ActionId, Handler>> = {
  "zip.extract": extract,
  "zip.inspect": inspect,
  "zip.summarize": summarize,
  "zip.search": search,
};

