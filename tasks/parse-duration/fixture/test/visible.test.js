import assert from "node:assert/strict";
import test from "node:test";
import { parseDuration } from "../src/duration.js";

test("one hour", () => {
  assert.equal(parseDuration("1h"), 3_600_000);
});
