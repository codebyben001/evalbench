import path from "node:path";
import { describe, expect, it } from "vitest";
import { createMockAgent } from "../src/adapters/mock.js";
import { createMockJudge } from "../src/judge.js";
import { runSuite } from "../src/run.js";

const tasksRoot = path.resolve("tasks");

describe("builtin suite", () => {
  it("passes every task when the mock agent writes the reference solution", async () => {
    const payload = await runSuite({
      tasksRoot,
      sandbox: "local",
      agent: createMockAgent("reference"),
      judge: createMockJudge(),
      pricing: null,
      runId: "11111111-1111-4111-8111-111111111111",
      createdAt: "2026-12-16T00:00:00.000Z",
    });
    expect(payload.run.isMock).toBe(true);
    expect(payload.results.map((result) => [result.taskId, result.passed, result.error])).toEqual(
      payload.results.map((result) => [result.taskId, true, null]),
    );
    expect(payload.results).toHaveLength(10);
    for (const result of payload.results) {
      expect(result.rubric?.isMock).toBe(true);
      expect(result.rubric?.agreement.unanimousRate).toBe(1);
      expect(result.diff.filesChanged).toBeGreaterThan(0);
      expect(result.diff.patch).not.toContain("test/hidden/");
    }
  });

  it("fails only the two tasks with an incomplete prepared solution", async () => {
    const payload = await runSuite({
      tasksRoot,
      sandbox: "local",
      agent: createMockAgent("incomplete"),
      judge: createMockJudge(),
      pricing: null,
      runId: "22222222-2222-4222-8222-222222222222",
      createdAt: "2026-12-16T00:00:00.000Z",
    });
    const failed = payload.results
      .filter((result) => !result.passed)
      .map((result) => result.taskId);
    expect(failed.sort()).toEqual(["json-pointer", "semver-compare"]);
    expect(
      payload.results.find((result) => result.taskId === "semver-compare")?.rubric?.criteria[0]
        ?.score,
    ).toBe(1);
  });
});
