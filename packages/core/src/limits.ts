export const LIMITS = {
  maxResults: 30,
  maxPatchChars: 80_000,
  maxCases: 200,
  maxRationale: 1_000,
  maxNote: 500,
  maxBodyBytes: 1_000_000,
  maxCriterionSamples: 7,
} as const;

export const COMPOSITE_REGRESSION_DROP = 0.05;
