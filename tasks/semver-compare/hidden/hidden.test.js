import assert from "node:assert/strict";
import test from "node:test";
import { compareSemver } from "../../src/semver.js";

test("pre-release is lower than the release", () => {
  assert.equal(compareSemver("1.0.0-alpha", "1.0.0"), -1);
  assert.equal(compareSemver("1.0.0", "1.0.0-alpha"), 1);
});

test("identifier precedence", () => {
  assert.equal(compareSemver("1.0.0-1", "1.0.0-alpha"), -1);
  assert.equal(compareSemver("1.0.0-alpha", "1.0.0-alpha.1"), -1);
  assert.equal(compareSemver("1.0.0-alpha.1", "1.0.0-alpha.beta"), -1);
  assert.equal(compareSemver("1.0.0-alpha.beta", "1.0.0-beta"), -1);
});

test("major beats a high minor", () => {
  assert.equal(compareSemver("2.0.0", "1.9.9"), 1);
});

test("rejects invalid versions", () => {
  assert.throws(() => compareSemver("01.0.0", "1.0.0"), TypeError);
  assert.throws(() => compareSemver("1.0", "1.0.0"), TypeError);
  assert.throws(() => compareSemver("1.0.0-", "1.0.0"), TypeError);
  assert.throws(() => compareSemver("1.0.0-alpha.", "1.0.0"), TypeError);
});
