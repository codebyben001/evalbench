import assert from "node:assert/strict";
import test from "node:test";
import { createBucket } from "../src/bucket.js";

test("spends one token", () => {
  let clock = 0;
  const bucket = createBucket({ capacity: 2, refillPerSecond: 1, now: () => clock });
  assert.equal(bucket.tryTake(), true);
});
