import assert from "node:assert/strict";
import test from "node:test";
import { paginate } from "../src/paginate.js";

test("page 1 returns the first slice", () => {
  assert.deepEqual(paginate(["a", "b", "c", "d"], 1, 2), {
    items: ["a", "b"],
    page: 1,
    pageSize: 2,
    total: 4,
    totalPages: 2,
  });
});
