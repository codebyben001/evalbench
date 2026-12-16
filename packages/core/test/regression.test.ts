import { describe, expect, it } from "vitest";
import { compareRuns, type CompareTask } from "../src/regression.js";

function task(overrides: Partial<CompareTask> & Pick<CompareTask, "taskId">): CompareTask {
  return {
    taskTitle: overrides.taskId,
    passed: true,
    passRate: 1,
    composite: 1,
    latencyMs: 10,
    linesAdded: 3,
    linesRemoved: 1,
    ...overrides,
  };
}

describe("compareRuns", () => {
  it("flags a pass turning into a fail and a composite drop, not a latency change", () => {
    const comparison = compareRuns(
      [task({ taskId: "a" }), task({ taskId: "b", composite: 0.9 }), task({ taskId: "only-base" })],
      [
        task({ taskId: "a", passed: false, passRate: 0.5, composite: 0.4, latencyMs: 400 }),
        task({ taskId: "b", composite: 0.84 }),
        task({ taskId: "only-candidate", passed: false, passRate: 0, composite: 0 }),
      ],
    );
    expect(comparison.regressionCount).toBe(2);
    expect(comparison.shared.find((item) => item.taskId === "a")?.reasons).toEqual([
      "pass-to-fail",
      "composite-drop",
    ]);
    expect(comparison.shared.find((item) => item.taskId === "b")?.reasons).toEqual([
      "composite-drop",
    ]);
    expect(comparison.onlyBase).toEqual(["only-base"]);
    expect(comparison.onlyCandidate).toEqual(["only-candidate"]);
    expect(comparison.rule.latencyIsRegression).toBe(false);
  });

  it("counts a fail turning into a pass as a fix", () => {
    const comparison = compareRuns(
      [task({ taskId: "a", passed: false, passRate: 0, composite: 0 })],
      [task({ taskId: "a" })],
    );
    expect(comparison.fixCount).toBe(1);
    expect(comparison.regressionCount).toBe(0);
  });
});
