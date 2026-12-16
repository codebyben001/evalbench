import assert from "node:assert/strict";
import test from "node:test";
import { createBucket } from "../../src/bucket.js";

test("fractional refill", () => {
  let clock = 0;
  const bucket = createBucket({ capacity: 1, refillPerSecond: 2, now: () => clock });
  assert.equal(bucket.tryTake(), true);
  assert.equal(bucket.tryTake(), false);
  clock += 500;
  assert.equal(bucket.tryTake(), true);
});

test("refill does not exceed capacity", () => {
  let clock = 0;
  const bucket = createBucket({ capacity: 2, refillPerSecond: 5, now: () => clock });
  assert.equal(bucket.tryTake(2), true);
  clock += 10_000;
  assert.equal(bucket.tryTake(2), true);
  assert.equal(bucket.tryTake(), false);
});

test("clock moving backwards adds nothing", () => {
  let clock = 1_000;
  const bucket = createBucket({ capacity: 1, refillPerSecond: 10, now: () => clock });
  assert.equal(bucket.tryTake(), true);
  clock = 0;
  assert.equal(bucket.tryTake(), false);
});

test("cost above capacity fails", () => {
  const bucket = createBucket({ capacity: 2, refillPerSecond: 1, now: () => 0 });
  assert.equal(bucket.tryTake(3), false);
});

test("invalid arguments throw", () => {
  assert.throws(() => createBucket({ capacity: 0, refillPerSecond: 1, now: () => 0 }), RangeError);
  const bucket = createBucket({ capacity: 1, refillPerSecond: 1, now: () => 0 });
  assert.throws(() => bucket.tryTake(0), RangeError);
});
