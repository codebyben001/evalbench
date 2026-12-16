import assert from "node:assert/strict";
import test from "node:test";
import { overlaps } from "../../src/interval.js";

test("touching endpoints do not overlap", () => {
  assert.equal(overlaps({ start: 0, end: 1 }, { start: 1, end: 2 }), false);
  assert.equal(overlaps({ start: 1, end: 2 }, { start: 0, end: 1 }), false);
});

test("containment", () => {
  assert.equal(overlaps({ start: 0, end: 5 }, { start: 1, end: 2 }), true);
});

test("disjoint", () => {
  assert.equal(overlaps({ start: 0, end: 1 }, { start: 2, end: 3 }), false);
});

test("invalid intervals throw", () => {
  assert.throws(() => overlaps({ start: 1, end: 1 }, { start: 0, end: 2 }), RangeError);
  assert.throws(() => overlaps({ start: 0, end: Number.NaN }, { start: 0, end: 1 }), RangeError);
});
