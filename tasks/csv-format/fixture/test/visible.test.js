import assert from "node:assert/strict";
import test from "node:test";
import { formatCsv } from "../src/csv.js";

test("plain row", () => {
  assert.equal(formatCsv([["a", "b"]]), "a,b");
});
