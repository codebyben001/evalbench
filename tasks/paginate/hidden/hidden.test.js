import assert from "node:assert/strict";
import test from "node:test";
import { paginate } from "../../src/paginate.js";

const items = ["a", "b", "c", "d", "e"];

test("page 1", () => {
  assert.deepEqual(paginate(items, 1, 2).items, ["a", "b"]);
});

test("last partial page", () => {
  assert.deepEqual(paginate(items, 3, 2), {
    items: ["e"],
    page: 3,
    pageSize: 2,
    total: 5,
    totalPages: 3,
  });
});

test("page past the end is empty", () => {
  const result = paginate(items, 4, 2);
  assert.deepEqual(result.items, []);
  assert.equal(result.totalPages, 3);
});

test("empty list", () => {
  assert.deepEqual(paginate([], 1, 10), {
    items: [],
    page: 1,
    pageSize: 10,
    total: 0,
    totalPages: 0,
  });
});

test("page 0 throws", () => {
  assert.throws(() => paginate(items, 0, 2), RangeError);
});

test("pageSize 0 throws", () => {
  assert.throws(() => paginate(items, 1, 0), RangeError);
});
