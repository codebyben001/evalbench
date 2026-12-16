import assert from "node:assert/strict";
import test from "node:test";
import { retry } from "../../src/retry.js";

test("backs off until success", async () => {
  const delays = [];
  let calls = 0;
  const value = await retry(
    async ({ attempt }) => {
      calls += 1;
      if (attempt < 2) throw new Error("nope");
      return "done";
    },
    { attempts: 3, baseMs: 100, sleep: async (ms) => delays.push(ms) },
  );
  assert.equal(value, "done");
  assert.equal(calls, 3);
  assert.deepEqual(delays, [100, 200]);
});

test("shouldRetry false stops immediately", async () => {
  const delays = [];
  let calls = 0;
  await assert.rejects(
    () =>
      retry(
        async () => {
          calls += 1;
          throw new Error("stop");
        },
        {
          attempts: 4,
          shouldRetry: () => false,
          sleep: async (ms) => delays.push(ms),
        },
      ),
    /stop/,
  );
  assert.equal(calls, 1);
  assert.deepEqual(delays, []);
});

test("one attempt does not sleep", async () => {
  const delays = [];
  await assert.rejects(
    () =>
      retry(
        async () => {
          throw new Error("once");
        },
        { attempts: 1, sleep: async (ms) => delays.push(ms) },
      ),
    /once/,
  );
  assert.deepEqual(delays, []);
});
