import assert from "node:assert/strict";
import test from "node:test";
import { dedupeBy } from "../../src/dedupe.js";

test("first object wins and order is stable", () => {
  const items = [
    { id: 1, value: "a" },
    { id: 2, value: "b" },
    { id: 1, value: "c" },
  ];
  assert.deepEqual(
    dedupeBy(items, (item) => item.id),
    [
      { id: 1, value: "a" },
      { id: 2, value: "b" },
    ],
  );
});

test("empty", () => {
  assert.deepEqual(
    dedupeBy([], (value) => value),
    [],
  );
});

test("key must be a function", () => {
  assert.throws(() => dedupeBy([1], null), TypeError);
});
