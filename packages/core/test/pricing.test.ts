import { describe, expect, it } from "vitest";
import { costForUsage, pricingFileSchema } from "../src/pricing.js";
import { parseNumstat, truncatePatch } from "../src/diffstat.js";
import { tokensMatch } from "../src/crypto.js";
import { LIMITS } from "../src/limits.js";

describe("pricing", () => {
  it("prices only models present in the caller-supplied table", () => {
    const table = pricingFileSchema.parse({
      asOf: "2026-01-01",
      currency: "USD",
      models: { "example-model": { inputPerMillion: 1, outputPerMillion: 2 } },
    });
    expect(costForUsage("example-model", 1_000_000, 1_000_000, table)).toEqual({
      costUsd: 3,
      pricingKnown: true,
    });
    expect(costForUsage("other-model", 10, 10, table).costUsd).toBeNull();
    expect(costForUsage(null, 10, 10, table).pricingKnown).toBe(false);
  });
});

describe("diff stats", () => {
  it("parses numstat and marks binary files", () => {
    expect(parseNumstat("3\t1\tsrc/a.js\n-\t-\tbin.dat\n")).toEqual({
      filesChanged: 2,
      linesAdded: 3,
      linesRemoved: 1,
      binaryFiles: 1,
    });
  });

  it("truncates a patch at the storage cap", () => {
    const patch = truncatePatch("x".repeat(LIMITS.maxPatchChars + 5));
    expect(patch.patchTruncated).toBe(true);
    expect(patch.patch.length).toBe(LIMITS.maxPatchChars);
  });
});

describe("tokensMatch", () => {
  it("compares secrets without returning early on length", async () => {
    await expect(tokensMatch("correct-token", "correct-token")).resolves.toBe(true);
    await expect(tokensMatch("nope", "correct-token")).resolves.toBe(false);
    await expect(tokensMatch("", "correct-token")).resolves.toBe(false);
  });
});
