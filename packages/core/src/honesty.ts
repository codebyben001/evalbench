export const MOCK_AGENT_NOTICE =
  "Produced by the deterministic mock agent, which writes a prepared solution into the workspace. This is a harness fixture, not a model benchmark.";

export const SAMPLE_NOTICE =
  "Seeded from a real local run of the mock agent so the dashboard is inspectable with no upload. It is not a model benchmark.";

export const UPLOAD_NOTICE =
  "Uploaded by a holder of the upload token. evalbench does not attest that a model produced this run.";

export function collectionHonesty(input: { storedRuns: number; mockRuns: number }): string | null {
  if (input.storedRuns < 0 || input.mockRuns < 0 || input.mockRuns > input.storedRuns) {
    throw new Error("invalid run counts");
  }
  if (input.storedRuns === 0) return null;
  if (input.mockRuns === input.storedRuns) {
    return "Every stored run was produced by the deterministic mock agent. The numbers on this page are harness fixtures, not model benchmarks.";
  }
  if (input.mockRuns > 0) {
    return "Mock-agent runs are listed apart from uploaded runs. Mock runs are harness fixtures, not model benchmarks. Uploaded runs are not attested by evalbench.";
  }
  return "Uploaded runs are not attested by evalbench. An upload token proves the sender, not that a model produced the result.";
}
