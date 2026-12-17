import { describe, expect, it } from "vitest";
import { EXPECTED_FIXTURE_REPORT, fixtureReport } from "../src/fixture-report.js";
import { SAMPLE_BASELINE_ID, SAMPLE_CANDIDATE_ID } from "../src/honesty.js";

const tasks = [
  "csv-format",
  "html-escape",
  "interval-overlap",
  "json-pointer",
  "paginate",
  "parse-duration",
  "retry-backoff",
  "semver-compare",
  "stable-dedupe",
  "token-bucket",
];

describe("fixtureReport", () => {
  it("prints the scripted baseline against the scripted candidate", () => {
    const report = fixtureReport({
      baseline: {
        id: SAMPLE_BASELINE_ID,
        results: tasks.map((taskId) => ({ taskId, passed: true })),
      },
      candidate: {
        id: SAMPLE_CANDIDATE_ID,
        results: tasks.map((taskId) => ({
          taskId,
          passed: taskId !== "json-pointer" && taskId !== "semver-compare",
        })),
      },
    });
    expect(report).toBe(EXPECTED_FIXTURE_REPORT);
    expect(report).toBe(`No live model was scored.
baseline 11111111-1111-4111-8111-111111111111 mock scripted reference
candidate 22222222-2222-4222-8222-222222222222 mock scripted incomplete
Passed -> Failed json-pointer
Passed -> Failed semver-compare
regressions 2
`);
  });
});
