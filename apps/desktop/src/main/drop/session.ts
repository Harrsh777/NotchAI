import { randomUUID } from "node:crypto";
import type { AskEvent, DocSessionInfo } from "../../shared/drop";
import { buildIndex, retrieve, tagPages, totalChars, WHOLE_DOC_CHARS, type Index } from "./ai-ops";
import { DropError, type AiClient, type DocSession } from "./job-types";

/**
 * Document chat ("Ask AI about this PDF"). The extracted text stays in memory in the main process only;
 * each question sends either the whole document (when small) or the most relevant excerpts (BM25 retrieval),
 * always with page markers so answers can cite pages.
 */

interface Live {
  info: DocSessionInfo;
  session: DocSession;
  index: Index | null;
  touched: number;
}

const sessions = new Map<string, Live>();
const asks = new Map<string, AbortController>();
const MAX_SESSIONS = 8;
const IDLE_MS = 2 * 3600_000;

function prune() {
  const now = Date.now();
  for (const [id, s] of sessions) if (now - s.touched > IDLE_MS) sessions.delete(id);
  while (sessions.size > MAX_SESSIONS) {
    const oldest = [...sessions.entries()].sort((a, b) => a[1].touched - b[1].touched)[0];
    sessions.delete(oldest[0]);
  }
}

export function openSession(s: DocSession): DocSessionInfo {
  prune();
  const chars = totalChars(s.pages);
  if (!chars) throw new DropError("There's no readable text in this file to chat about.");
  const retrieval = chars > WHOLE_DOC_CHARS;
  const info: DocSessionInfo = { id: randomUUID(), title: s.title, files: s.files, pages: s.pages.length, chars, retrieval };
  sessions.set(info.id, { info, session: s, index: retrieval ? buildIndex(s.pages) : null, touched: Date.now() });
  return info;
}

export function closeSession(id: string) {
  sessions.delete(id);
}

export function clearSessions() {
  sessions.clear();
  for (const a of asks.values()) a.abort();
  asks.clear();
}

export interface AskTurn {
  role: "user" | "assistant";
  text: string;
}

export async function ask(id: string, askId: string, question: string, history: AskTurn[], ai: AiClient, emit: (e: AskEvent) => void) {
  const live = sessions.get(id);
  if (!live) return emit({ askId, type: "error", message: "This document chat expired. Drop the file again to continue." });
  live.touched = Date.now();
  const abort = new AbortController();
  asks.set(askId, abort);
  try {
    const recent = history.slice(-6).map((t) => `${t.role === "user" ? "User" : "Assistant"}: ${t.text.slice(0, 1500)}`).join("\n");
    // Follow-ups like "and on page 7?" need the previous question's context for retrieval.
    const lastUser = [...history].reverse().find((t) => t.role === "user")?.text ?? "";
    let material: string;
    let pages: number[];
    if (live.index) {
      const chunks = retrieve(live.index, `${question}\n${lastUser}`);
      pages = [...new Set(chunks.flatMap((c) => c.pages))].sort((a, b) => a - b);
      material = `Excerpts from "${live.info.title}" (${live.info.pages} pages; only the most relevant parts are included):\n\n${chunks.map((c) => c.text).join("\n\n---\n\n")}`;
    } else {
      pages = live.session.pages.map((p) => p.n);
      material = `Full text of "${live.info.title}":\n\n${tagPages(live.session.pages)}`;
    }
    if (live.index) emit({ askId, type: "sources", pages });
    const instruction = `${recent ? `Conversation so far:\n${recent}\n\n` : ""}Question: ${question.slice(0, 2000)}`;
    const r = await ai.complete({ task: "qa", text: material, instruction }, { signal: abort.signal, onDelta: (text) => emit({ askId, type: "delta", text }) });
    emit({ askId, type: "done", usage: r.usage });
  } catch (err) {
    if (abort.signal.aborted) emit({ askId, type: "done" });
    else emit({ askId, type: "error", message: (err as Error).message });
  } finally {
    asks.delete(askId);
  }
}

export function cancelAsk(askId: string) {
  asks.get(askId)?.abort();
}
