import type { AiUsage } from "../../shared/drop";
import { addUsage, throwIfAborted, type AiClient, type AiTask, type DocPage } from "./job-types";

/**
 * Token-aware document AI on top of an AiClient: page-tagged chunking, map-reduce summaries for long documents,
 * chunked translation, and BM25 retrieval for document Q&A. Nothing here sends a whole large document in one go.
 */

/** ~4 characters per token for Latin text; conservative enough for budgeting. */
export const estimateTokens = (s: string) => Math.ceil(s.length / 4);

/** Documents up to this size are sent whole (one request). Larger ones are chunked / retrieved. */
export const WHOLE_DOC_CHARS = 60_000;
const MAP_CHUNK_CHARS = 24_000;
const QA_CHUNK_CHARS = 1_400;

export interface Chunk {
  pages: number[];
  text: string;
}

/** Normalises whitespace without destroying paragraph breaks. */
export function cleanText(s: string) {
  return s
    .replace(/\r\n?/g, "\n")
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function pageLabel(p: DocPage) {
  return p.label ?? `Page ${p.n}`;
}

/** The document as one string with page markers the model can cite: "[Page 3]". */
export function tagPages(pages: DocPage[]) {
  return pages
    .filter((p) => p.text.trim())
    .map((p) => `[${pageLabel(p)}]\n${cleanText(p.text)}`)
    .join("\n\n");
}

export const totalChars = (pages: DocPage[]) => pages.reduce((n, p) => n + p.text.length, 0);

/** Splits text at paragraph, then sentence, boundaries into pieces of at most `max` characters. */
export function splitText(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const out: string[] = [];
  let buf = "";
  const push = () => {
    if (buf.trim()) out.push(buf.trim());
    buf = "";
  };
  for (const para of text.split(/\n{2,}/)) {
    if (para.length > max) {
      push();
      const sentences = para.match(/[^.!?。！？]+[.!?。！？]+[\s"')\]]*|[^.!?。！？]+$/g) ?? [para];
      for (const s of sentences) {
        if (s.length > max) {
          for (let i = 0; i < s.length; i += max) out.push(s.slice(i, i + max));
        } else if (buf.length + s.length > max) {
          push();
          buf = s;
        } else buf += s;
      }
      push();
    } else if (buf.length + para.length + 2 > max) {
      push();
      buf = para;
    } else buf += (buf ? "\n\n" : "") + para;
  }
  push();
  return out;
}

/** Groups pages into chunks of ~`max` characters, splitting very long pages, keeping page numbers. */
export function chunkPages(pages: DocPage[], max: number): Chunk[] {
  const chunks: Chunk[] = [];
  let cur: Chunk = { pages: [], text: "" };
  const flush = () => {
    if (cur.text.trim()) chunks.push(cur);
    cur = { pages: [], text: "" };
  };
  for (const p of pages) {
    const text = cleanText(p.text);
    if (!text) continue;
    const tagged = `[${pageLabel(p)}]\n${text}`;
    if (tagged.length > max) {
      flush();
      for (const piece of splitText(text, max - 40)) chunks.push({ pages: [p.n], text: `[${pageLabel(p)}]\n${piece}` });
      continue;
    }
    if (cur.text.length + tagged.length + 2 > max) flush();
    cur.pages.push(p.n);
    cur.text += (cur.text ? "\n\n" : "") + tagged;
  }
  flush();
  return chunks;
}

/** Runs `fn` over items with bounded concurrency, preserving order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>, signal?: AbortSignal): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      if (signal) throwIfAborted(signal);
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

export interface LongTaskOptions {
  signal: AbortSignal;
  progress?(stage: string, percent?: number): void;
  onDelta?(text: string): void;
  instruction?: string;
}

/**
 * Summary-style tasks over a document of any length: whole-document when it fits, otherwise map (notes per chunk,
 * page references kept) then reduce (final answer from the notes).
 */
export async function runLongTask(ai: AiClient, task: AiTask, pages: DocPage[], o: LongTaskOptions): Promise<{ text: string; usage?: AiUsage; chunks: number }> {
  const all = tagPages(pages);
  if (!all.trim()) throw new Error("There's no readable text in this file.");
  if (all.length <= WHOLE_DOC_CHARS) {
    o.progress?.("Asking AI…");
    const r = await ai.complete({ task, text: all, instruction: o.instruction }, { signal: o.signal, onDelta: o.onDelta });
    return { text: r.text, usage: r.usage, chunks: 1 };
  }
  const chunks = chunkPages(pages, MAP_CHUNK_CHARS);
  let usage: AiUsage | undefined;
  let done = 0;
  o.progress?.(`Reading part 1 of ${chunks.length}…`, 0);
  const notes = await mapLimit(
    chunks,
    3,
    async (c) => {
      const r = await ai.complete({ task: "summarize-notes", text: c.text, instruction: o.instruction }, { signal: o.signal });
      usage = addUsage(usage, r.usage);
      done++;
      o.progress?.(`Read part ${done} of ${chunks.length}…`, Math.round((done / (chunks.length + 1)) * 100));
      return `## Notes for ${c.pages.length > 1 ? `pages ${c.pages[0]}–${c.pages[c.pages.length - 1]}` : `page ${c.pages[0]}`}\n${r.text}`;
    },
    o.signal,
  );
  o.progress?.("Writing the final result…", Math.round((chunks.length / (chunks.length + 1)) * 100));
  // The notes themselves could be long for huge documents: reduce in stages if needed.
  let merged = notes.join("\n\n");
  while (merged.length > WHOLE_DOC_CHARS) {
    const parts = splitText(merged, MAP_CHUNK_CHARS);
    const reduced = await mapLimit(parts, 3, async (p) => {
      const r = await ai.complete({ task: "summarize-notes", text: p, instruction: "These are notes from parts of a long document. Condense them, keeping page references." }, { signal: o.signal });
      usage = addUsage(usage, r.usage);
      return r.text;
    }, o.signal);
    merged = reduced.join("\n\n");
  }
  const final = await ai.complete(
    { task, text: `The document was too long to read at once, so here are detailed notes from each part, with page references:\n\n${merged}`, instruction: o.instruction },
    { signal: o.signal, onDelta: o.onDelta },
  );
  return { text: final.text, usage: addUsage(usage, final.usage), chunks: chunks.length };
}

/**
 * Translates text piece by piece (keeping order and paragraph breaks). `pieces` are typically pages or
 * structural blocks joined into ~6k-character requests.
 */
export async function translatePieces(ai: AiClient, pieces: string[], language: string, o: LongTaskOptions): Promise<{ out: string[]; usage?: AiUsage }> {
  const SEP = "\n\n⟦¶⟧\n\n";
  // Batch small pieces into requests of up to ~6k characters; the separator lets us split the answer back.
  const batches: { idx: number[]; text: string }[] = [];
  let cur: { idx: number[]; text: string } = { idx: [], text: "" };
  pieces.forEach((p, i) => {
    if (cur.idx.length && cur.text.length + p.length > 6000) {
      batches.push(cur);
      cur = { idx: [], text: "" };
    }
    cur.idx.push(i);
    cur.text += (cur.text ? SEP : "") + p;
  });
  if (cur.idx.length) batches.push(cur);
  const out: string[] = new Array(pieces.length).fill("");
  let usage: AiUsage | undefined;
  let done = 0;
  await mapLimit(
    batches,
    3,
    async (b) => {
      if (!b.text.trim()) return;
      const instruction = `Target language: ${language}. The text has ${b.idx.length} segment(s) separated by the line ⟦¶⟧. Keep every ⟦¶⟧ separator exactly, in the same order, and translate each segment.`;
      const translateOnce = async () => {
        const r = await ai.complete({ task: "translate", text: b.text, instruction }, { signal: o.signal });
        usage = addUsage(usage, r.usage);
        return r.text.split(/\s*⟦¶⟧\s*/);
      };
      let parts = await translateOnce();
      if (parts.length !== b.idx.length && b.idx.length > 1) {
        // The model merged or split segments: fall back to one request per segment so structure is preserved.
        parts = [];
        for (const i of b.idx) {
          const r = await ai.complete({ task: "translate", text: pieces[i], instruction: `Target language: ${language}.` }, { signal: o.signal });
          usage = addUsage(usage, r.usage);
          parts.push(r.text);
        }
      }
      b.idx.forEach((i, k) => (out[i] = (parts[k] ?? "").trim()));
      done++;
      o.progress?.(`Translated ${done} of ${batches.length} part${batches.length > 1 ? "s" : ""}…`, Math.round((done / batches.length) * 100));
    },
    o.signal,
  );
  return { out, usage };
}

// ---------- retrieval (BM25) for document Q&A ----------

const STOP = new Set(
  "a an and are as at be but by for from has have he her his i if in into is it its me my not of on or our she so that the their them then there these they this to was we were what when where which who why will with you your about can do does did how all any page pages document".split(" "),
);

export function tokenize(s: string) {
  return (s.toLowerCase().normalize("NFKD").match(/[\p{L}\p{N}]+/gu) ?? []).filter((t) => t.length > 1 && !STOP.has(t)).map((t) => (t.length > 4 ? t.replace(/(ing|ed|es|s)$/, "") : t));
}

export interface Index {
  chunks: Chunk[];
  tf: Map<string, number>[];
  df: Map<string, number>;
  len: number[];
  avg: number;
}

export function buildIndex(pages: DocPage[]): Index {
  const chunks: Chunk[] = [];
  for (const p of pages) {
    const text = cleanText(p.text);
    if (!text) continue;
    for (const piece of splitText(text, QA_CHUNK_CHARS)) chunks.push({ pages: [p.n], text: `[${pageLabel(p)}]\n${piece}` });
  }
  const df = new Map<string, number>();
  const tf = chunks.map((c) => {
    const m = new Map<string, number>();
    for (const t of tokenize(c.text)) m.set(t, (m.get(t) ?? 0) + 1);
    for (const t of m.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    return m;
  });
  const len = tf.map((m) => [...m.values()].reduce((a, b) => a + b, 0));
  return { chunks, tf, df, len, avg: len.reduce((a, b) => a + b, 0) / Math.max(1, len.length) };
}

/** Top chunks for a question, plus explicit page requests ("explain page 5"). */
export function retrieve(index: Index, question: string, budgetChars = 16_000): Chunk[] {
  const N = index.chunks.length;
  const q = [...new Set(tokenize(question))];
  const k1 = 1.4;
  const b = 0.75;
  const scores = index.tf.map((tf, i) => {
    let s = 0;
    for (const t of q) {
      const f = tf.get(t) ?? 0;
      if (!f) continue;
      const idf = Math.log(1 + (N - (index.df.get(t) ?? 0) + 0.5) / ((index.df.get(t) ?? 0) + 0.5));
      s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * index.len[i]) / index.avg)));
    }
    return s;
  });
  const wanted = new Set<number>();
  for (const m of question.matchAll(/\b(?:page|p\.|slide|sheet)\s*(\d{1,4})(?:\s*(?:-|to|–)\s*(\d{1,4}))?/gi)) {
    const a = Number(m[1]);
    const z = Math.min(a + 10, Number(m[2] ?? a));
    for (let n = a; n <= z; n++) wanted.add(n);
  }
  const picked: number[] = [];
  index.chunks.forEach((c, i) => c.pages.some((p) => wanted.has(p)) && picked.push(i));
  const ranked = scores
    .map((s, i) => [s, i] as const)
    .filter(([s]) => s > 0)
    .sort((x, y) => y[0] - x[0])
    .map(([, i]) => i);
  // Nothing matched (e.g. "what is this about?"): start of the document gives the best overview.
  const order = [...picked, ...ranked, ...(ranked.length ? [] : index.chunks.map((_, i) => i))];
  const out: number[] = [];
  let used = 0;
  for (const i of order) {
    if (out.includes(i)) continue;
    const len = index.chunks[i].text.length;
    if (used + len > budgetChars && out.length) break;
    out.push(i);
    used += len;
  }
  return out.sort((a, b) => a - b).map((i) => index.chunks[i]);
}
