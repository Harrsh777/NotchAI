import test from "node:test";
import assert from "node:assert/strict";
import { CATEGORIES, convertCurrency, convertUnit, fmt, parseAmount } from "../src/shared/units";

const cat = (k: string) => CATEGORIES.find((c) => c.key === k)!;
const close = (a: number | null, b: number) => assert.ok(a != null && Math.abs(a - b) < 1e-6, `${a} ≈ ${b}`);

test("length, mass, volume", () => {
  close(convertUnit(cat("length"), "mi", "km", 1), 1.609344);
  close(convertUnit(cat("length"), "ft", "in", 1), 12);
  close(convertUnit(cat("mass"), "lb", "kg", 1), 0.45359237);
  close(convertUnit(cat("volume"), "gal", "l", 1), 3.785411784);
});
test("temperature", () => {
  close(convertUnit(cat("temp"), "C", "F", 100), 212);
  close(convertUnit(cat("temp"), "F", "C", -40), -40);
  close(convertUnit(cat("temp"), "K", "C", 0), -273.15);
  close(convertUnit(cat("temp"), "C", "K", 0), 273.15);
});
test("speed, time, data", () => {
  close(convertUnit(cat("speed"), "kmh", "mph", 100), 62.1371192);
  close(convertUnit(cat("time"), "h", "min", 2), 120);
  close(convertUnit(cat("data"), "GiB", "MiB", 1), 1024);
});
test("currency via common base", () => {
  const rates = { USD: 1, EUR: 0.5, INR: 80 };
  close(convertCurrency(rates, "EUR", "INR", 1), 160);
  assert.equal(convertCurrency(rates, "XXX", "INR", 1), null);
});
test("parse and format", () => {
  assert.equal(parseAmount("1,234.5"), 1234.5);
  assert.equal(parseAmount("abc"), null);
  assert.equal(parseAmount(""), null);
  assert.equal(fmt(0.1 + 0.2), "0.3");
  assert.equal(fmt(1234.5678), "1,234.57");
});
