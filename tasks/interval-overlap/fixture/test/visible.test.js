import assert from "node:assert/strict";
import test from "node:test";
import { overlaps } from "../src/interval.js";

test("obvious overlap", () => {
  assert.equal(overlaps({ start: 0, end: 2 }, { start: 1, end: 3 }), true);
});
