export type CriterionSample = { id: string; score: number };

export type AgreementCriterion = {
  id: string;
  scores: number[];
  reported: number;
  unanimous: boolean;
  withinOne: boolean;
};

export type Agreement = {
  samples: number;
  criteria: AgreementCriterion[];
  unanimousRate: number;
  withinOneRate: number;
  method: "repeated-samples";
};

function lowerMedian(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.floor((sorted.length - 1) / 2);
  const value = sorted[index];
  if (value === undefined) throw new Error("empty score sample");
  return value;
}

export function judgeAgreement(samples: CriterionSample[][]): Agreement {
  if (samples.length === 0) throw new Error("judge produced no samples");
  const first = samples[0];
  if (!first || first.length === 0) throw new Error("judge sample has no criteria");
  const ids = first.map((criterion) => criterion.id);
  const criteria: AgreementCriterion[] = ids.map((id) => {
    const scores = samples.map((sample) => {
      const found = sample.find((criterion) => criterion.id === id);
      if (!found || sample.length !== ids.length) {
        throw new Error(`judge samples disagree on criterion ids`);
      }
      if (!Number.isInteger(found.score) || found.score < 0 || found.score > 4) {
        throw new Error(`judge score out of range for ${id}`);
      }
      return found.score;
    });
    const unique = new Set(scores);
    const span = Math.max(...scores) - Math.min(...scores);
    return {
      id,
      scores,
      reported: lowerMedian(scores),
      unanimous: unique.size === 1,
      withinOne: span <= 1,
    };
  });
  const extra = samples.some((sample) => sample.some((criterion) => !ids.includes(criterion.id)));
  if (extra) throw new Error("judge samples disagree on criterion ids");
  return {
    samples: samples.length,
    criteria,
    unanimousRate: criteria.filter((criterion) => criterion.unanimous).length / criteria.length,
    withinOneRate: criteria.filter((criterion) => criterion.withinOne).length / criteria.length,
    method: "repeated-samples",
  };
}
