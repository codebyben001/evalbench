import { scoreFromParts, summarizeRun } from "@evalbench/core";
import { describe, expect, it } from "vitest";
import { overviewPage, runPage, runsPage } from "../src/pages.js";
import type { RunRecord } from "../src/store.js";

// The scripted incomplete run has eight complete tasks and two partial test passes.
const outcomes = [4, 4, 4, 4, 4, 4, 4, 4, 3, 1].map((testsPassed) => ({
  ...scoreFromParts({
    testsPassed,
    testsTotal: 4,
    rubricWeighted: null,
    weights: { tests: 1, rubric: 0 },
  }),
  latencyMs: 0,
  costUsd: null,
}));
const summary = summarizeRun(outcomes);
const candidate: RunRecord = {
  id: "22222222-2222-4222-8222-222222222222",
  created_at: "2026-12-16T01:00:00.000Z",
  agent: "mock",
  model: null,
  variant: "incomplete",
  is_mock: 1,
  is_sample: 1,
  suite: "builtin",
  label: "mock scripted incomplete",
  uploader_note: null,
  task_count: summary.taskCount,
  passed_count: summary.passedCount,
  mean_pass_rate: summary.meanPassRate ?? 0,
  mean_composite: summary.meanComposite ?? 0,
  total_latency_ms: summary.totalLatencyMs,
  total_cost_usd: summary.totalCostUsd,
  cost_unknown_count: summary.costUnknownCount,
  harness_version: "0.1.0",
};

describe("dashboard run metric labels", () => {
  const expectedHeaders = /<th>Passed tasks<\/th>\s*<th>Mean test pass rate<\/th>/;
  const expectedCells = /<td class="num">8\/10<\/td>\s*<td class="num">90%<\/td>/;

  it("distinguishes fully passed tasks from mean within-task pass rate on Runs", () => {
    expect(summary.passedCount).toBe(8);
    expect(summary.taskCount).toBe(10);
    expect(summary.meanPassRate).toBe(0.9);
    const html = runsPage([candidate], null, true);
    expect(html).toMatch(expectedHeaders);
    expect(html).toMatch(expectedCells);
    expect(html).toContain("No live model was scored.");
    expect(html).toContain(">scripted</span>");
  });

  it("uses the same table labels and values on Overview", () => {
    const html = overviewPage({
      runs: [candidate],
      storedRuns: 1,
      mockRuns: 1,
      sampleRuns: 1,
      attempts: 10,
      comparison: null,
      sampleBoard: true,
    });
    expect(html).toMatch(expectedHeaders);
    expect(html).toMatch(expectedCells);
    expect(html).toContain("No live model was scored.");
  });

  it("preserves numeric meaning and consistent labels in run detail", () => {
    const html = runPage(candidate, []);
    expect(html).toContain("<span>Passed tasks</span><b>8/10</b>");
    expect(html).toContain("<span>Mean test pass rate</span><b>90%</b>");
    expect(html).toContain("Cost is unknown for at least one task, so no total is shown.");
    expect(html).toContain("No live model was scored.");
  });
});
