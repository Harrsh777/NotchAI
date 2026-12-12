import test from "node:test";
import assert from "node:assert/strict";
import { notchLook } from "../src/shared/types";

test("look settings fall back safely", () => {
  assert.deepEqual(notchLook(undefined), { shape: "notch", scale: 1, edge: "off" });
  assert.deepEqual(notchLook({ shape: "island", scale: 5, edge: "comet" }), { shape: "island", scale: 1.25, edge: "comet" });
  assert.deepEqual(notchLook({ shape: "bogus" as never, scale: NaN, edge: "x" as never }), { shape: "notch", scale: 1, edge: "off" });
  assert.equal(notchLook({ scale: 0.1 }).scale, 0.8);
});
