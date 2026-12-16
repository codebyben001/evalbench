import assert from "node:assert/strict";
import test from "node:test";
import { dedupeBy } from "../src/dedupe.js";

test("numbers", () => {
  assert.deepEqual(
    dedupeBy([1, 1, 2, 1], (value) => value),
    [1, 2],
  );
});
