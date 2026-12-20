import { describe, expect, it } from "vitest";
import { buildLeaderboard } from "../src/leaderboard.js";
import { collectionHonesty } from "../src/honesty.js";

describe("buildLeaderboard", () => {
  it("keeps mock attempts out of the uploaded table and hides unknown cost", () => {
    const board = buildLeaderboard([
      {
        agent: "mock",
        model: null,
        isMock: true,
        runId: "r1",
        taskId: "a",
        passRate: 1,
        composite: 1,
        latencyMs: 5,
        costUsd: null,
      },
      {
        agent: "openai",
        model: "m",
        isMock: false,
        runId: "r2",
        taskId: "a",
        passRate: 1,
        composite: 0.9,
        latencyMs: 20,
        costUsd: 0.01,
      },
      {
        agent: "openai",
        model: "m",
        isMock: false,
        runId: "r2",
        taskId: "b",
        passRate: 0,
        composite: 0.1,
        latencyMs: 40,
        costUsd: null,
      },
    ]);
    expect(board.mock).toHaveLength(1);
    expect(board.uploaded[0]?.meanPassRate).toBe(0.5);
    expect(board.uploaded[0]?.totalCostUsd).toBeNull();
    expect(board.uploaded[0]?.costUnknownAttempts).toBe(1);
    expect(board.allMock).toBe(false);
    expect(board.weighting).toBe("each stored task attempt counts once");
  });

  it("says the whole collection is a fixture when every run is mock", () => {
    expect(collectionHonesty({ storedRuns: 2, mockRuns: 2, sampleRuns: 2 })).toMatch(
      /not model benchmarks/,
    );
    expect(collectionHonesty({ storedRuns: 2, mockRuns: 2, sampleRuns: 2 })).toMatch(
      /Every stored run is mock \/ scripted/,
    );
    expect(collectionHonesty({ storedRuns: 3, mockRuns: 3, sampleRuns: 2 })).toMatch(
      /Not every stored run is labeled scripted/,
    );
    expect(collectionHonesty({ storedRuns: 3, mockRuns: 3, sampleRuns: 2 })).not.toMatch(
      /Every stored run is mock \/ scripted/,
    );
    expect(collectionHonesty({ storedRuns: 2, mockRuns: 1, sampleRuns: 1 })).toMatch(
      /not attested/,
    );
    expect(collectionHonesty({ storedRuns: 3, mockRuns: 2, sampleRuns: 1 })).toMatch(
      /Not every mock run is labeled scripted/,
    );
    expect(collectionHonesty({ storedRuns: 1, mockRuns: 0, sampleRuns: 0 })).toMatch(
      /proves the sender/,
    );
    expect(collectionHonesty({ storedRuns: 0, mockRuns: 0, sampleRuns: 0 })).toBeNull();
  });
});
