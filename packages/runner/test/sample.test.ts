import { readFileSync } from "node:fs";
import path from "node:path";
import { EXPECTED_FIXTURE_REPORT, fixtureReport, parseJsonl } from "@evalbench/core";
import { describe, expect, it } from "vitest";

const root = path.resolve(".");

function load(name: string) {
  return parseJsonl(readFileSync(path.join(root, "samples", name), "utf8"));
}

describe("committed mock sample", () => {
  it("records a real reference run of the mock agent", () => {
    const payload = load("mock-reference.jsonl");
    expect(payload.run).toMatchObject({
      id: "11111111-1111-4111-8111-111111111111",
      agent: "mock",
      isMock: true,
      variant: "reference",
    });
    expect(payload.run.label).toBe("mock scripted reference");
    expect(payload.run.uploaderNote).toContain("No live model was scored.");
    expect(payload.run.uploaderNote).toContain("mock / scripted");
    expect(payload.results).toHaveLength(10);
    expect(payload.results.every((result) => result.passed)).toBe(true);
    expect(payload.results.every((result) => result.rubric?.isMock === true)).toBe(true);
    expect(payload.results.every((result) => result.usage.costUsd === null)).toBe(true);
  });

  it("records the incomplete mock run failing the two prepared tasks", () => {
    const payload = load("mock-incomplete.jsonl");
    expect(payload.run.id).toBe("22222222-2222-4222-8222-222222222222");
    expect(payload.run.isMock).toBe(true);
    const failed = payload.results
      .filter((result) => !result.passed)
      .map((result) => result.taskId);
    expect(failed.sort()).toEqual(["json-pointer", "semver-compare"]);
    expect(payload.run.label).toBe("mock scripted incomplete");
    const reference = load("mock-reference.jsonl");
    expect(
      fixtureReport({
        baseline: { id: reference.run.id, results: reference.results },
        candidate: { id: payload.run.id, results: payload.results },
      }),
    ).toBe(EXPECTED_FIXTURE_REPORT);
  });

  it("seeds those runs as sample rows", () => {
    const sql = readFileSync(path.join(root, "dashboard/migrations/0002_sample.sql"), "utf8");
    expect(sql).toContain("No live model was scored.");
    expect(sql).toContain("mock scripted reference");
    expect(sql).toContain("mock scripted incomplete");
    expect(sql).toContain(
      "'11111111-1111-4111-8111-111111111111', '2026-12-16T00:00:00.000Z', 'mock', NULL, 'reference', 1, 1",
    );
    expect(sql).toContain(
      "'22222222-2222-4222-8222-222222222222', '2026-12-16T01:00:00.000Z', 'mock', NULL, 'incomplete', 1, 1",
    );
  });
});
