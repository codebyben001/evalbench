import assert from "node:assert/strict";
import test from "node:test";
import { getPointer } from "../src/pointer.js";

test("nested object", () => {
  assert.equal(getPointer({ a: { b: 1 } }, "/a/b"), 1);
});
