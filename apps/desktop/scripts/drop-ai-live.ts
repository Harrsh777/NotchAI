// Live check of NotchDrop AI against a local NotchAI server (NOTCH_DEV_AUTH=1): real Bedrock calls.
//   NOTCH_API_URL=http://127.0.0.1:8790 node --import tsx scripts/drop-ai-live.ts
import { serverAiClient } from "../src/main/drop/ai-client";
import { runLongTask, translatePieces } from "../src/main/drop/ai-ops";
import { openSession, ask } from "../src/main/drop/session";

const API = process.env.NOTCH_API_URL ?? "http://127.0.0.1:8790";
const ai = serverAiClient((path, init) => fetch(`${API}${path}`, { ...init, headers: { "content-type": "application/json", authorization: "Bearer dev" } }));
const signal = new AbortController().signal;
const pages = [
  { n: 1, text: "Project Falcon — Kickoff minutes, 3 March 2026. Attendees: Priya Nair (PM), Tom Becker (Eng lead), Aisha Khan (Finance)." },
  { n: 2, text: "Budget approved: $240,000 for Q2. Launch date set to 15 June 2026. Tom will deliver the API spec by 20 March." },
  { n: 3, text: "Risks: vendor delay on payment gateway. Aisha to review contract terms by 25 March. Next meeting: 1 April 2026." },
];
async function main() {
const t0 = Date.now();
const s = await runLongTask(ai, "summarize", pages, { signal });
console.log("SUMMARY (", Date.now() - t0, "ms, usage", s.usage, ")\n", s.text.slice(0, 1200));
const tr = await translatePieces(ai, ["Budget approved for Q2.", "Launch date: 15 June 2026."], "Hindi", { signal });
console.log("TRANSLATE:", tr.out, tr.usage);
const sess = openSession({ title: "Falcon minutes", files: ["falcon.pdf"], pages });
let answer = "";
await ask(sess.id, "q1", "When is the launch and what is the budget?", [], ai, (e) => {
  if (e.type === "delta") answer += e.text;
  if (e.type === "error") console.log("ASK ERROR", e.message);
});
console.log("QA:", answer);
}
main().catch((e) => { console.error("FAILED", e); process.exit(1); });
