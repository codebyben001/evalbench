import assert from "node:assert/strict";
import test from "node:test";
import { retry } from "../src/retry.js";

test("returns the first success", async () => {
  const value = await retry(async () => "ok", { sleep: async () => {} });
  assert.equal(value, "ok");
});
