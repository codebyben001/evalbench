import { describe, expect, it } from "vitest";
import { passRateOf, rubricUnit, scoreFromParts, summarizeRun } from "../src/score.js";

describe("scoreFromParts", () => {
  it("uses the test pass rate when no rubric ran", () => {
    const score = scoreFromParts({
      testsPassed: 1,
      testsTotal: 2,
      rubricWeighted: null,
      weights: { tests: 0.75, rubric: 0.25 },
    });
    expect(score.passRate).toBe(0.5);
    expect(score.passed).toBe(false);
    expect(score.composite).toBe(0.5);
    expect(score.compositeBasis).toBe("tests-only");
    expect(score.appliedWeights).toEqual({ tests: 1, rubric: 0 });
  });

  it("mixes tests and rubric with the published weights", () => {
    const score = scoreFromParts({
      testsPassed: 4,
      testsTotal: 4,
      rubricWeighted: 0.5,
      weights: { tests: 0.75, rubric: 0.25 },
    });
    expect(score.passed).toBe(true);
    expect(score.composite).toBe(0.875);
    expect(score.compositeBasis).toBe("tests-and-rubric");
  });

  it("does not treat a run with zero tests as a pass", () => {
    expect(passRateOf(0, 0)).toBe(0);
    expect(
      scoreFromParts({
        testsPassed: 0,
        testsTotal: 0,
        rubricWeighted: null,
        weights: { tests: 1, rubric: 0 },
      }).passed,
    ).toBe(false);
  });
});

describe("rubricUnit", () => {
  it("normalizes a 0-4 score by weight", () => {
    expect(
      rubricUnit([
        { score: 4, weight: 0.5 },
        { score: 0, weight: 0.5 },
      ]),
    ).toBe(0.5);
  });
});

describe("summarizeRun", () => {
  it("omits a total cost when any attempt has an unknown price", () => {
    const summary = summarizeRun([
      { passed: true, passRate: 1, composite: 1, latencyMs: 10, costUsd: 0.1 },
      { passed: false, passRate: 0, composite: 0, latencyMs: 30, costUsd: null },
    ]);
    expect(summary.passedCount).toBe(1);
    expect(summary.meanPassRate).toBe(0.5);
    expect(summary.totalLatencyMs).toBe(40);
    expect(summary.totalCostUsd).toBeNull();
    expect(summary.costUnknownCount).toBe(1);
  });
});
