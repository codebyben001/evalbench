import assert from "node:assert/strict";
import test from "node:test";
import { compareSemver } from "../src/semver.js";

test("patch order", () => {
  assert.equal(compareSemver("1.2.3", "1.2.4"), -1);
  assert.equal(compareSemver("1.2.3", "1.2.3"), 0);
});
