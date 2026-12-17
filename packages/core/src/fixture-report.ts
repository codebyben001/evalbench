import { NO_LIVE_MODEL, SAMPLE_BASELINE_ID, SAMPLE_CANDIDATE_ID } from "./honesty.js";
import { compareRuns, type CompareTask } from "./regression.js";

export const PASSED_TO_FAILED = "Passed -> Failed";

export const EXPECTED_FIXTURE_REPORT = `${NO_LIVE_MODEL}
baseline ${SAMPLE_BASELINE_ID} mock scripted reference
candidate ${SAMPLE_CANDIDATE_ID} mock scripted incomplete
${PASSED_TO_FAILED} json-pointer
${PASSED_TO_FAILED} semver-compare
regressions 2
`;

type FixtureResult = { taskId: string; passed: boolean };

function toCompare(result: FixtureResult): CompareTask {
  return {
    taskId: result.taskId,
    taskTitle: result.taskId,
    passed: result.passed,
    passRate: result.passed ? 1 : 0,
    composite: result.passed ? 1 : 0,
    latencyMs: 0,
    linesAdded: 0,
    linesRemoved: 0,
  };
}

export function fixtureReport(input: {
  baseline: { id: string; results: readonly FixtureResult[] };
  candidate: { id: string; results: readonly FixtureResult[] };
}): string {
  const comparison = compareRuns(
    input.baseline.results.map(toCompare),
    input.candidate.results.map(toCompare),
  );
  const flipped = comparison.shared.filter((row) => row.passRegressed);
  const lines = [
    NO_LIVE_MODEL,
    `baseline ${input.baseline.id} mock scripted reference`,
    `candidate ${input.candidate.id} mock scripted incomplete`,
    ...flipped.map((row) => `${PASSED_TO_FAILED} ${row.taskId}`),
    `regressions ${flipped.length}`,
  ];
  return `${lines.join("\n")}\n`;
}
