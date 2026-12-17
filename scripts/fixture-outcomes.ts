type Result = { taskId: string; passed: boolean; error: unknown };

function outcomes(results: readonly Result[]) {
  const values = new Map<string, string>();
  for (const { taskId, passed, error } of results) {
    const outcome = error != null ? "error" : passed ? "pass" : "fail";
    values.set(taskId, values.has(taskId) ? "duplicate" : outcome);
  }
  return values;
}

// A flip-only comparison cannot see a task missing or failing in both runs.
export function checkOutcomes(expected: readonly Result[], observed: readonly Result[]) {
  const sample = outcomes(expected);
  const actual = outcomes(observed);
  const ids = new Set([...sample.keys(), ...actual.keys()]);
  return [...ids].sort().map((taskId) => {
    const want = sample.get(taskId) ?? "missing";
    const got = actual.get(taskId) ?? "missing";
    return {
      taskId,
      expected: want,
      observed: got,
      matches: (want === "pass" || want === "fail") && want === got,
    };
  });
}
