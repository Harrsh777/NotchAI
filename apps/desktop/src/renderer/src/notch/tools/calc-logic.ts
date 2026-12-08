// A small safe expression evaluator for the calculator tile: + - × ÷ %, parentheses, decimals, unary minus.
// No eval / Function: a recursive-descent parser over a tokenised string.

type Tok = { k: "n"; v: number } | { k: "op"; v: string };

function tokenize(src: string): Tok[] | null {
  const toks: Tok[] = [];
  const s = src.replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-");
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === " ") {
      i++;
    } else if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i));
      if (!m) return null;
      toks.push({ k: "n", v: Number(m[0]) });
      i += m[0].length;
    } else if ("+-*/%()".includes(c)) {
      toks.push({ k: "op", v: c });
      i++;
    } else return null;
  }
  return toks;
}

/** Evaluates an expression; returns null when it is empty, incomplete, invalid or not finite (e.g. divide by zero). */
export function evaluate(src: string): number | null {
  const toks = tokenize(src);
  if (!toks || !toks.length) return null;
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek()?.k === "op" && (peek() as { v: string }).v === v;
  let bad = false;

  // expr := term (('+'|'-') term)*
  const expr = (): number => {
    let v = term();
    while (isOp("+") || isOp("-")) {
      const op = (toks[p++] as { v: string }).v;
      const r = term();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  };
  // term := unary (('*'|'/') unary)*
  const term = (): number => {
    let v = unary();
    while (isOp("*") || isOp("/")) {
      const op = (toks[p++] as { v: string }).v;
      const r = unary();
      v = op === "*" ? v * r : v / r;
    }
    return v;
  };
  // unary := ('-'|'+') unary | postfix
  const unary = (): number => {
    if (isOp("-")) {
      p++;
      return -unary();
    }
    if (isOp("+")) {
      p++;
      return unary();
    }
    return postfix();
  };
  // postfix := primary '%'*
  const postfix = (): number => {
    let v = primary();
    while (isOp("%")) {
      p++;
      v /= 100;
    }
    return v;
  };
  // primary := number | '(' expr ')'   (a missing final ')' is forgiven)
  const primary = (): number => {
    const t = peek();
    if (!t) {
      bad = true;
      return 0;
    }
    if (t.k === "n") {
      p++;
      return t.v;
    }
    if (t.v === "(") {
      p++;
      const v = expr();
      if (isOp(")")) p++;
      else if (p < toks.length) bad = true;
      return v;
    }
    bad = true;
    return 0;
  };

  const v = expr();
  if (bad || p !== toks.length || !Number.isFinite(v)) return null;
  return +v.toPrecision(12);
}

/** "±": flips the sign of the number at the end of the expression. */
export const negateLast = (ex: string) => ex.replace(/(-?)(\d*\.?\d+)$/, (_m, s: string, n: string) => (s ? n : "-" + n));
