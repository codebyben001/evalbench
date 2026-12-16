export type AttemptRow = {
  agent: string;
  model: string | null;
  isMock: boolean;
  runId: string;
  taskId: string;
  passRate: number;
  composite: number;
  latencyMs: number;
  costUsd: number | null;
};

export type LeaderboardGroup = {
  agent: string;
  model: string | null;
  isMock: boolean;
  runs: number;
  attempts: number;
  tasks: number;
  meanPassRate: number;
  meanComposite: number;
  meanLatencyMs: number;
  totalCostUsd: number | null;
  costUnknownAttempts: number;
};

export type Leaderboard = {
  uploaded: LeaderboardGroup[];
  mock: LeaderboardGroup[];
  allMock: boolean;
  empty: boolean;
  weighting: "each stored task attempt counts once";
};

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function groupKey(row: AttemptRow): string {
  return JSON.stringify([row.agent, row.model, row.isMock]);
}

function toGroup(rows: AttemptRow[]): LeaderboardGroup {
  const first = rows[0];
  if (!first) throw new Error("empty leaderboard group");
  const knownCosts = rows.map((row) => row.costUsd).filter((cost): cost is number => cost !== null);
  return {
    agent: first.agent,
    model: first.model,
    isMock: first.isMock,
    runs: new Set(rows.map((row) => row.runId)).size,
    attempts: rows.length,
    tasks: new Set(rows.map((row) => row.taskId)).size,
    meanPassRate: mean(rows.map((row) => row.passRate)),
    meanComposite: mean(rows.map((row) => row.composite)),
    meanLatencyMs: mean(rows.map((row) => row.latencyMs)),
    totalCostUsd:
      knownCosts.length === rows.length ? knownCosts.reduce((sum, cost) => sum + cost, 0) : null,
    costUnknownAttempts: rows.length - knownCosts.length,
  };
}

function sortGroups(groups: LeaderboardGroup[]): LeaderboardGroup[] {
  return [...groups].sort((left, right) => {
    if (right.meanPassRate !== left.meanPassRate) return right.meanPassRate - left.meanPassRate;
    if (right.attempts !== left.attempts) return right.attempts - left.attempts;
    return left.agent.localeCompare(right.agent);
  });
}

export function buildLeaderboard(attempts: AttemptRow[]): Leaderboard {
  const buckets = new Map<string, AttemptRow[]>();
  for (const attempt of attempts) {
    const key = groupKey(attempt);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(attempt);
    else buckets.set(key, [attempt]);
  }
  const groups = [...buckets.values()].map((rows) => toGroup(rows));
  return {
    uploaded: sortGroups(groups.filter((group) => !group.isMock)),
    mock: sortGroups(groups.filter((group) => group.isMock)),
    allMock: attempts.length > 0 && attempts.every((attempt) => attempt.isMock),
    empty: attempts.length === 0,
    weighting: "each stored task attempt counts once",
  };
}
