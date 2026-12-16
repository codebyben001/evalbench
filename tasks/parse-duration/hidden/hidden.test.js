import assert from "node:assert/strict";
import test from "node:test";
import { parseDuration } from "../../src/duration.js";

test("mixed units", () => {
  assert.equal(parseDuration("1h30m15s"), 3_600_000 + 1_800_000 + 15_000);
});

test("milliseconds are not minutes", () => {
  assert.equal(parseDuration("1ms"), 1);
  assert.equal(parseDuration("1m"), 60_000);
});

test("days and repeated hours", () => {
  assert.equal(parseDuration("2d"), 172_800_000);
  assert.equal(parseDuration("1h1h"), 7_200_000);
});

test("rejects garbage", () => {
  for (const value of ["", "h1", "1x", "1", "1h ", " 1h"]) {
    assert.throws(() => parseDuration(value), TypeError);
  }
});

test("rejects a huge component", () => {
  assert.throws(() => parseDuration("10000001ms"), RangeError);
});
