export type CompositeBasis = "tests-and-rubric" | "tests-only";

export type ScoreWeights = { tests: number; rubric: number };

export type ScoreParts = {
  passRate: number;
  passed: boolean;
  composite: number;
  compositeBasis: CompositeBasis;
  appliedWeights: ScoreWeights;
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

export function passRateOf(testsPassed: number, testsTotal: number): number {
  if (testsTotal <= 0) return 0;
  return clamp01(testsPassed / testsTotal);
}

export function rubricUnit(criteria: { score: number; weight: number }[]): number {
  const weightSum = criteria.reduce((sum, criterion) => sum + criterion.weight, 0);
  if (weightSum <= 0) throw new Error("rubric weights must be positive");
  const weighted = criteria.reduce((sum, criterion) => {
    const unit = clamp01(criterion.score / 4);
    return sum + unit * criterion.weight;
  }, 0);
  return clamp01(weighted / weightSum);
}

export function scoreFromParts(input: {
  testsPassed: number;
  testsTotal: number;
  rubricWeighted: number | null;
  weights: ScoreWeights;
}): ScoreParts {
  const passRate = passRateOf(input.testsPassed, input.testsTotal);
  const passed = input.testsTotal > 0 && input.testsPassed === input.testsTotal;
  if (input.rubricWeighted === null) {
    return {
      passRate,
      passed,
      composite: passRate,
      compositeBasis: "tests-only",
      appliedWeights: { tests: 1, rubric: 0 },
    };
  }
  const composite = clamp01(
    input.weights.tests * passRate + input.weights.rubric * clamp01(input.rubricWeighted),
  );
  return {
    passRate,
    passed,
    composite,
    compositeBasis: "tests-and-rubric",
    appliedWeights: input.weights,
  };
}

export type RunSummary = {
  taskCount: number;
  passedCount: number;
  meanPassRate: number | null;
  meanComposite: number | null;
  totalLatencyMs: number;
  totalCostUsd: number | null;
  costUnknownCount: number;
};

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function summarizeRun(
  results: {
    passed: boolean;
    passRate: number;
    composite: number;
    latencyMs: number;
    costUsd: number | null;
  }[],
): RunSummary {
  const knownCosts = results
    .map((result) => result.costUsd)
    .filter((cost): cost is number => cost !== null);
  return {
    taskCount: results.length,
    passedCount: results.filter((result) => result.passed).length,
    meanPassRate: mean(results.map((result) => result.passRate)),
    meanComposite: mean(results.map((result) => result.composite)),
    totalLatencyMs: results.reduce((sum, result) => sum + result.latencyMs, 0),
    totalCostUsd:
      results.length > 0 && knownCosts.length === results.length
        ? knownCosts.reduce((sum, cost) => sum + cost, 0)
        : null,
    costUnknownCount: results.length - knownCosts.length,
  };
}
