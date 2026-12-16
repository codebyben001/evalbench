import { describe, expect, it } from "vitest";
import { parseJsonl, taskResultSchema, taskSchema, uploadSchema } from "../src/schema.js";
import { scoreFromParts } from "../src/score.js";

const instruction = "do the thing";

function result(overrides: Record<string, unknown> = {}) {
  const score = scoreFromParts({
    testsPassed: 1,
    testsTotal: 1,
    rubricWeighted: null,
    weights: { tests: 1, rubric: 0 },
  });
  return {
    schemaVersion: 1,
    taskId: "paginate",
    taskTitle: "Fix pagination",
    passed: score.passed,
    passRate: score.passRate,
    testsPassed: 1,
    testsFailed: 0,
    testsTotal: 1,
    cases: [{ name: "page 1", passed: true }],
    composite: score.composite,
    compositeBasis: score.compositeBasis,
    weights: score.appliedWeights,
    latencyMs: 12,
    scoringLatencyMs: 8,
    usage: {
      inputTokens: 0,
      outputTokens: 0,
      costUsd: null,
      pricingKnown: false,
      incomplete: false,
    },
    diff: {
      filesChanged: 1,
      linesAdded: 2,
      linesRemoved: 1,
      binaryFiles: 0,
      patch: "diff",
      patchTruncated: false,
    },
    rubric: null,
    instructionSha256: "a".repeat(64),
    error: null,
    ...overrides,
  };
}

const run = {
  schemaVersion: 1,
  id: "11111111-1111-4111-8111-111111111111",
  createdAt: "2026-12-16T00:00:00.000Z",
  agent: "mock",
  model: null,
  variant: "reference",
  isMock: true,
  suite: "builtin",
  label: null,
  uploaderNote: null,
  harnessVersion: "0.1.0",
};

describe("schemas", () => {
  it("rejects a task whose weights do not sum to 1", () => {
    const parsed = taskSchema.safeParse({
      id: "paginate",
      title: "t",
      instruction,
      language: "javascript",
      timeoutMs: 1000,
      scoreTimeoutMs: 1000,
      weights: { tests: 0.2, rubric: 0.2 },
      rubric: [{ id: "correctness", weight: 1, prompt: "yes" }],
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects a composite that does not match the test counts", () => {
    const parsed = taskResultSchema.safeParse(result({ composite: 0.2 }));
    expect(parsed.success).toBe(false);
  });

  it("rejects a mock agent that claims it is not mock", () => {
    const parsed = uploadSchema.safeParse({
      run: { ...run, isMock: false },
      results: [result()],
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects unknown upload fields so a client cannot mark a run as the sample", () => {
    const parsed = uploadSchema.safeParse({
      run,
      results: [result()],
      isSample: true,
    });
    expect(parsed.success).toBe(false);
  });

  it("reads jsonl only when every line shares one run", () => {
    const line = JSON.stringify({ run, result: result() });
    const second = JSON.stringify({
      run,
      result: result({ taskId: "csv-format", taskTitle: "csv" }),
    });
    expect(parseJsonl(`${line}\n${second}\n`).results).toHaveLength(2);
    const other = JSON.stringify({
      run: { ...run, id: "22222222-2222-4222-8222-222222222222" },
      result: result(),
    });
    expect(() => parseJsonl(`${line}\n${other}\n`)).toThrow(/one run/);
  });
});
