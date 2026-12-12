export interface Sample {
  pid: number;
  proc: string;
  desc: string;
  title: string;
  /** Full path of the program's file (used to read its icon). */
  path: string;
}

const dec = (s: string) => Buffer.from(s, "base64").toString("utf8");

/** One line from the screen-time helper: `pid|base64(process)|base64(description)|base64(title)|base64(path)`. Base64 keeps any language's titles intact through the console. */
export function parseSample(line: string): Sample | null {
  const p = line.split("|");
  if ((p.length !== 4 && p.length !== 5) || !/^\d+$/.test(p[0])) return null;
  const proc = dec(p[1]).slice(0, 120);
  if (!proc) return null;
  return { pid: Number(p[0]), proc, desc: dec(p[2]).slice(0, 200), title: dec(p[3]).slice(0, 500), path: p[4] ? dec(p[4]).slice(0, 520) : "" };
}
