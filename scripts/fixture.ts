import path from "node:path";
import {
  EXPECTED_FIXTURE_REPORT,
  SAMPLE_BASELINE_ID,
  SAMPLE_CANDIDATE_ID,
  SCRIPTED_LABEL,
  fixtureReport,
  scriptedNote,
} from "@evalbench/core";
import { createMockAgent, createMockJudge, runSuite } from "@evalbench/runner";

const tasksRoot = path.join(path.resolve(import.meta.dirname, ".."), "tasks");

async function capture(
  id: string,
  createdAt: string,
  variant: "reference" | "incomplete",
): Promise<{ id: string; results: { taskId: string; passed: boolean }[] }> {
  const payload = await runSuite({
    tasksRoot,
    sandbox: "local",
    agent: createMockAgent(variant),
    judge: createMockJudge(),
    pricing: null,
    runId: id,
    createdAt,
    label: SCRIPTED_LABEL[variant],
    uploaderNote: scriptedNote(variant),
  });
  if (!payload.run.isMock || payload.run.agent !== "mock") {
    throw new Error("fixture refused a non-mock run");
  }
  return {
    id: payload.run.id,
    results: payload.results.map((result) => ({ taskId: result.taskId, passed: result.passed })),
  };
}

const baseline = await capture(SAMPLE_BASELINE_ID, "2026-12-16T00:00:00.000Z", "reference");
const candidate = await capture(SAMPLE_CANDIDATE_ID, "2026-12-16T01:00:00.000Z", "incomplete");
const report = fixtureReport({ baseline, candidate });
process.stdout.write(report);
if (report !== EXPECTED_FIXTURE_REPORT) {
  process.stderr.write("fixture report did not match the expected output\n");
  process.exitCode = 1;
}
