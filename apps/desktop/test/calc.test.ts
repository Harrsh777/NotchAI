import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, negateLast } from "../src/renderer/src/notch/tools/calc-logic";

test("basic arithmetic and precedence", () => {
  assert.equal(evaluate("1+2×3"), 7);
  assert.equal(evaluate("10−4÷2"), 8);
  assert.equal(evaluate("2*3*4"), 24);
  assert.equal(evaluate("7-2-1"), 4);
});
test("parentheses, decimals, unary minus, percent", () => {
  assert.equal(evaluate("(1+2)×3"), 9);
  assert.equal(evaluate("0.1+0.2"), 0.3);
  assert.equal(evaluate("-5+2"), -3);
  assert.equal(evaluate("3×-2"), -6);
  assert.equal(evaluate("--4"), 4);
  assert.equal(evaluate("50%"), 0.5);
  assert.equal(evaluate("200×10%"), 20);
  assert.equal(evaluate(".5+.5"), 1);
  assert.equal(evaluate("(2+3"), 5);
});
test("invalid or unfinished input is null, never executed", () => {
  for (const s of ["", "1+", "×3", "1/0", "()", "2 2", "1)", "alert(1)", "1;2", "process.exit()", "1+a", "(1+2))"]) assert.equal(evaluate(s), null, s);
});
test("exponent results round-trip", () => {
  assert.equal(evaluate(String(1e21) + "+1"), 1e21);
});
test("negateLast", () => {
  assert.equal(negateLast("5+3"), "5+-3");
  assert.equal(negateLast("5+-3"), "5+3");
  assert.equal(negateLast("-3"), "3");
});
