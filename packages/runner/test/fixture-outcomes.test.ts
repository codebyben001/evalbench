import { describe, expect, it } from "vitest";
import { checkOutcomes } from "../../../scripts/fixture-outcomes.js";

const pass = { taskId: "csv-format", passed: true, error: null };
const fail = { taskId: "json-pointer", passed: false, error: null };

describe("scripted fixture outcomes", () => {
  it("accepts a planned failure and ignores ordering", () => {
    expect(checkOutcomes([pass, fail], [fail, pass]).map((row) => row.matches)).toEqual([
      true,
      true,
    ]);
  });

  it("identifies missing and extra IDs even when the total stays constant", () => {
    expect(checkOutcomes([pass], [{ ...pass, taskId: "other" }])).toEqual([
      { taskId: "csv-format", expected: "pass", observed: "missing", matches: false },
      { taskId: "other", expected: "missing", observed: "pass", matches: false },
    ]);
  });

  it("distinguishes a new failure, an unexpected fix and a runner error", () => {
    expect(checkOutcomes([pass], [{ ...pass, passed: false }])[0]).toMatchObject({
      matches: false,
      observed: "fail",
    });
    expect(checkOutcomes([fail], [{ ...fail, passed: true }])[0]).toMatchObject({
      matches: false,
      observed: "pass",
    });
    expect(checkOutcomes([fail], [{ ...fail, error: "timeout" }])[0]).toMatchObject({
      matches: false,
      observed: "error",
    });
  });

  it("rejects duplicated results on either side", () => {
    expect(checkOutcomes([pass], [pass, pass])[0]).toMatchObject({
      matches: false,
      observed: "duplicate",
    });
    expect(checkOutcomes([pass, pass], [pass, pass])[0]?.matches).toBe(false);
  });
});
