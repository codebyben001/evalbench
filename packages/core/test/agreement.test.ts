import { describe, expect, it } from "vitest";
import { judgeAgreement } from "../src/agreement.js";

describe("judgeAgreement", () => {
  it("reports the lower middle score and the agreement rates", () => {
    const agreement = judgeAgreement([
      [
        { id: "correctness", score: 4 },
        { id: "edges", score: 2 },
      ],
      [
        { id: "correctness", score: 3 },
        { id: "edges", score: 2 },
      ],
      [
        { id: "correctness", score: 4 },
        { id: "edges", score: 0 },
      ],
    ]);
    expect(
      agreement.criteria.map((criterion) => [
        criterion.id,
        criterion.reported,
        criterion.unanimous,
      ]),
    ).toEqual([
      ["correctness", 4, false],
      ["edges", 2, false],
    ]);
    expect(agreement.criteria[0]?.withinOne).toBe(true);
    expect(agreement.criteria[1]?.withinOne).toBe(false);
    expect(agreement.unanimousRate).toBe(0);
    expect(agreement.withinOneRate).toBe(0.5);
  });

  it("rejects samples that name different criteria", () => {
    expect(() => judgeAgreement([[{ id: "a", score: 1 }], [{ id: "b", score: 1 }]])).toThrow(
      /criterion ids/,
    );
  });
});
