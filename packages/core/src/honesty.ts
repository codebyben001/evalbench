export const NO_LIVE_MODEL = "No live model was scored.";

export const GRADING_NOTICE =
  "Hidden tests are withheld from the agent's workspace. Grading runs in the sandbox after the agent finishes. Real scores are not shown until isolated grading exists.";

export const SAMPLE_BASELINE_ID = "11111111-1111-4111-8111-111111111111";
export const SAMPLE_CANDIDATE_ID = "22222222-2222-4222-8222-222222222222";

export const SCRIPTED_LABEL = {
  reference: "mock scripted reference",
  incomplete: "mock scripted incomplete",
} as const;

export const MOCK_AGENT_NOTICE =
  "mock / scripted. The deterministic mock agent wrote a prepared solution into the workspace. This is a harness fixture, not a model benchmark.";

export const MOCK_UPLOAD_NOTICE =
  "mock. The deterministic mock agent wrote a prepared solution into the workspace. This is a harness fixture, not a model benchmark. This run is not labeled scripted.";

export const SAMPLE_NOTICE =
  "Seeded so the dashboard can be read with no upload. The run is mock / scripted.";

export const UPLOAD_NOTICE =
  "Uploaded by a holder of the upload token. evalbench does not attest that a model produced this run. Real scores are not shown until isolated grading exists.";

export function scriptedNote(variant: "reference" | "incomplete"): string {
  const wrote =
    variant === "reference"
      ? "The deterministic mock agent wrote the reference solution."
      : "The deterministic mock agent wrote an incomplete prepared solution.";
  return `mock / scripted. ${NO_LIVE_MODEL} ${wrote} Hidden tests were withheld from the workspace until grading. This is not a real score.`;
}

export function collectionHonesty(input: {
  storedRuns: number;
  mockRuns: number;
  sampleRuns: number;
}): string | null {
  if (
    input.storedRuns < 0 ||
    input.mockRuns < 0 ||
    input.sampleRuns < 0 ||
    input.mockRuns > input.storedRuns ||
    input.sampleRuns > input.storedRuns
  ) {
    throw new Error("invalid run counts");
  }
  if (input.storedRuns === 0) return null;
  if (input.mockRuns === input.storedRuns) {
    if (input.sampleRuns === input.storedRuns) {
      return `Every stored run is mock / scripted. ${NO_LIVE_MODEL} These figures are harness fixtures, not model benchmarks.`;
    }
    return `Every stored run is mock. Not every stored run is labeled scripted. ${NO_LIVE_MODEL} These figures are harness fixtures, not model benchmarks.`;
  }
  if (input.mockRuns > 0) {
    if (input.sampleRuns === input.mockRuns) {
      return `mock / scripted runs are listed apart from uploaded runs. ${NO_LIVE_MODEL} Uploaded runs are not attested by evalbench.`;
    }
    return `Mock runs are listed apart from uploaded runs. Not every mock run is labeled scripted. ${NO_LIVE_MODEL} Uploaded runs are not attested by evalbench.`;
  }
  return "Uploaded runs are not attested by evalbench. An upload token proves the sender, not that a model produced the result. Real scores are not shown until isolated grading exists.";
}
