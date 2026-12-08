/** Filename matching shared by the notch search (main-process file index and renderer-side tool/space results). */

export interface Match {
  score: number;
  pos: number[];
}

/**
 * Match a lowercase query against a lowercase name. A contiguous substring wins (earlier and tighter is better,
 * +300 when it starts the name); otherwise every query character must appear in order (fuzzy), with a bonus for
 * characters that sit next to each other.
 */
export function matchPos(q: string, s: string): Match | null {
  if (!q) return { score: 0, pos: [] };
  const i = s.indexOf(q);
  if (i >= 0) {
    const pos = new Array<number>(q.length);
    for (let k = 0; k < q.length; k++) pos[k] = i + k;
    return { score: 1000 - i * 3 - (s.length - q.length) * 0.4 + (i === 0 ? 300 : 0), pos };
  }
  let j = 0;
  let last = -2;
  let sc = 0;
  const pos: number[] = [];
  for (let c = 0; c < q.length; c++) {
    const k = s.indexOf(q[c], j);
    if (k < 0) return null;
    sc += k === last + 1 ? 10 : 1;
    pos.push(k);
    last = k;
    j = k + 1;
  }
  return { score: sc - s.length * 0.3, pos };
}

export const TOOL_BOOST = 120;
export const SPACE_BOOST = 60;
