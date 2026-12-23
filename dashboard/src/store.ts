import {
  SAMPLE_BASELINE_ID,
  SAMPLE_CANDIDATE_ID,
  buildLeaderboard,
  compareRuns,
  summarizeRun,
  type AttemptRow,
  type CompareTask,
  type Leaderboard,
  type RunComparison,
  type UploadPayload,
} from "@evalbench/core";

export const SAMPLE_UNAVAILABLE = "The scripted sample comparison is unavailable.";

export function isSampleRunId(id: string): boolean {
  return id === SAMPLE_BASELINE_ID || id === SAMPLE_CANDIDATE_ID;
}

function sampleIds(): [string, string] {
  return [SAMPLE_BASELINE_ID, SAMPLE_CANDIDATE_ID];
}

export type RunRecord = {
  id: string;
  created_at: string;
  agent: string;
  model: string | null;
  variant: string | null;
  is_mock: number;
  is_sample: number;
  suite: string;
  label: string | null;
  uploader_note: string | null;
  task_count: number;
  passed_count: number;
  mean_pass_rate: number;
  mean_composite: number;
  total_latency_ms: number;
  total_cost_usd: number | null;
  cost_unknown_count: number;
  harness_version: string;
};

export type ResultRecord = {
  id: string;
  run_id: string;
  task_id: string;
  task_title: string;
  passed: number;
  pass_rate: number;
  tests_passed: number;
  tests_failed: number;
  tests_total: number;
  composite: number;
  composite_basis: string;
  latency_ms: number;
  scoring_latency_ms: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number | null;
  files_changed: number;
  lines_added: number;
  lines_removed: number;
  patch: string;
  patch_truncated: number;
  cases_json: string;
  rubric_json: string | null;
  instruction_sha256: string;
  error: string | null;
};

export class StoreError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function counts(
  db: D1Database,
  sampleOnly = false,
): Promise<{ storedRuns: number; mockRuns: number; sampleRuns: number; attempts: number }> {
  const [baseline, candidate] = sampleIds();
  const statement = sampleOnly
    ? db
        .prepare(
          `SELECT
             (SELECT COUNT(*) FROM runs WHERE id IN (?, ?) AND is_mock = 1) AS stored_runs,
             (SELECT COUNT(*) FROM runs WHERE id IN (?, ?) AND is_mock = 1) AS mock_runs,
             (SELECT COUNT(*) FROM runs WHERE id IN (?, ?) AND is_mock = 1 AND is_sample = 1) AS sample_runs,
             (SELECT COUNT(*) FROM task_results t JOIN runs r ON r.id = t.run_id
               WHERE r.id IN (?, ?) AND r.is_mock = 1) AS attempts`,
        )
        .bind(baseline, candidate, baseline, candidate, baseline, candidate, baseline, candidate)
    : db.prepare(
        `SELECT
         (SELECT COUNT(*) FROM runs) AS stored_runs,
         (SELECT COUNT(*) FROM runs WHERE is_mock = 1) AS mock_runs,
         (SELECT COUNT(*) FROM runs WHERE is_sample = 1) AS sample_runs,
         (SELECT COUNT(*) FROM task_results) AS attempts`,
      );
  const row = await statement.first<{
    stored_runs: number;
    mock_runs: number;
    sample_runs: number;
    attempts: number;
  }>();
  return {
    storedRuns: row?.stored_runs ?? 0,
    mockRuns: row?.mock_runs ?? 0,
    sampleRuns: row?.sample_runs ?? 0,
    attempts: row?.attempts ?? 0,
  };
}

export async function listRuns(db: D1Database, sampleOnly = false): Promise<RunRecord[]> {
  if (sampleOnly) {
    const [baseline, candidate] = sampleIds();
    const rows = await db
      .prepare(
        `SELECT * FROM runs WHERE id IN (?, ?) AND is_mock = 1
         ORDER BY created_at DESC, id ASC LIMIT 200`,
      )
      .bind(baseline, candidate)
      .all<RunRecord>();
    return rows.results;
  }
  const rows = await db
    .prepare("SELECT * FROM runs ORDER BY created_at DESC, id ASC LIMIT 200")
    .all<RunRecord>();
  return rows.results;
}

export async function getRun(
  db: D1Database,
  id: string,
  sampleOnly = false,
): Promise<RunRecord | null> {
  if (sampleOnly && !isSampleRunId(id)) return null;
  const run = await db.prepare("SELECT * FROM runs WHERE id = ?").bind(id).first<RunRecord>();
  if (!run) return null;
  if (sampleOnly && run.is_mock !== 1) return null;
  return run;
}

export async function resultsForRun(
  db: D1Database,
  runId: string,
  sampleOnly = false,
): Promise<ResultRecord[]> {
  if (sampleOnly) {
    const run = await getRun(db, runId, true);
    if (!run) return [];
  }
  const rows = await db
    .prepare("SELECT * FROM task_results WHERE run_id = ? ORDER BY task_id ASC")
    .bind(runId)
    .all<ResultRecord>();
  return rows.results;
}

export async function resultsForTask(
  db: D1Database,
  taskId: string,
  sampleOnly = false,
): Promise<(ResultRecord & RunRecord)[]> {
  const [baseline, candidate] = sampleIds();
  const rows = sampleOnly
    ? await db
        .prepare(
          `SELECT t.*, r.created_at, r.agent, r.model, r.variant, r.is_mock, r.is_sample, r.suite,
              r.label, r.uploader_note, r.task_count, r.passed_count, r.mean_pass_rate,
              r.mean_composite, r.total_latency_ms, r.total_cost_usd, r.cost_unknown_count,
              r.harness_version
       FROM task_results t
       JOIN runs r ON r.id = t.run_id
       WHERE t.task_id = ? AND r.id IN (?, ?) AND r.is_mock = 1
       ORDER BY r.created_at DESC
       LIMIT 200`,
        )
        .bind(taskId, baseline, candidate)
        .all<ResultRecord & RunRecord>()
    : await db
        .prepare(
          `SELECT t.*, r.created_at, r.agent, r.model, r.variant, r.is_mock, r.is_sample, r.suite,
              r.label, r.uploader_note, r.task_count, r.passed_count, r.mean_pass_rate,
              r.mean_composite, r.total_latency_ms, r.total_cost_usd, r.cost_unknown_count,
              r.harness_version
       FROM task_results t
       JOIN runs r ON r.id = t.run_id
       WHERE t.task_id = ?
       ORDER BY r.created_at DESC
       LIMIT 200`,
        )
        .bind(taskId)
        .all<ResultRecord & RunRecord>();
  return rows.results;
}

export async function leaderboard(
  db: D1Database,
  sampleOnly = false,
): Promise<{ board: Leaderboard; truncated: boolean }> {
  const [baseline, candidate] = sampleIds();
  const rows = sampleOnly
    ? await db
        .prepare(
          `SELECT r.agent, r.model, r.is_mock AS is_mock, r.id AS run_id, t.task_id,
              t.pass_rate, t.composite, t.latency_ms, t.cost_usd
       FROM task_results t
       JOIN runs r ON r.id = t.run_id
       WHERE r.id IN (?, ?) AND r.is_mock = 1
       ORDER BY r.created_at DESC
       LIMIT 5001`,
        )
        .bind(baseline, candidate)
        .all<{
          agent: string;
          model: string | null;
          is_mock: number;
          run_id: string;
          task_id: string;
          pass_rate: number;
          composite: number;
          latency_ms: number;
          cost_usd: number | null;
        }>()
    : await db
        .prepare(
          `SELECT r.agent, r.model, r.is_mock AS is_mock, r.id AS run_id, t.task_id,
              t.pass_rate, t.composite, t.latency_ms, t.cost_usd
       FROM task_results t
       JOIN runs r ON r.id = t.run_id
       ORDER BY r.created_at DESC
       LIMIT 5001`,
        )
        .all<{
          agent: string;
          model: string | null;
          is_mock: number;
          run_id: string;
          task_id: string;
          pass_rate: number;
          composite: number;
          latency_ms: number;
          cost_usd: number | null;
        }>();
  const truncated = rows.results.length > 5000;
  const attempts: AttemptRow[] = rows.results.slice(0, 5000).map((row) => ({
    agent: row.agent,
    model: row.model,
    isMock: row.is_mock === 1,
    runId: row.run_id,
    taskId: row.task_id,
    passRate: row.pass_rate,
    composite: row.composite,
    latencyMs: row.latency_ms,
    costUsd: row.cost_usd,
  }));
  return { board: buildLeaderboard(attempts), truncated };
}

function toCompare(row: ResultRecord): CompareTask {
  return {
    taskId: row.task_id,
    taskTitle: row.task_title,
    passed: row.passed === 1,
    passRate: row.pass_rate,
    composite: row.composite,
    latencyMs: row.latency_ms,
    linesAdded: row.lines_added,
    linesRemoved: row.lines_removed,
  };
}

export async function compareStored(
  db: D1Database,
  baseId: string,
  candidateId: string,
  sampleOnly = false,
): Promise<RunComparison> {
  if (sampleOnly && (!isSampleRunId(baseId) || !isSampleRunId(candidateId))) {
    throw new StoreError(404, "run not found");
  }
  const [baseRun, candidateRun] = await Promise.all([
    getRun(db, baseId, sampleOnly),
    getRun(db, candidateId, sampleOnly),
  ]);
  if (sampleOnly && (!baseRun || !candidateRun)) {
    throw new StoreError(503, SAMPLE_UNAVAILABLE);
  }
  const [base, candidate] = await Promise.all([
    resultsForRun(db, baseId, sampleOnly),
    resultsForRun(db, candidateId, sampleOnly),
  ]);
  if (base.length === 0 || candidate.length === 0) {
    throw new StoreError(sampleOnly ? 503 : 404, sampleOnly ? SAMPLE_UNAVAILABLE : "run not found");
  }
  return compareRuns(base.map(toCompare), candidate.map(toCompare));
}

export async function consumeUpload(
  db: D1Database,
  ip: string,
  now: number,
  perIp: number,
  globalLimit: number,
): Promise<boolean> {
  const windowMs = 60 * 60 * 1000;
  const windowStart = Math.floor(now / windowMs) * windowMs;
  await db
    .prepare("DELETE FROM upload_buckets WHERE window_start < ?")
    .bind(windowStart - windowMs)
    .run();
  const ipCount = await bump(db, `ip:${ip}:${windowStart}`, windowStart);
  if (ipCount > perIp) return false;
  const globalCount = await bump(db, `global:${windowStart}`, windowStart);
  if (globalCount > globalLimit) return false;
  return true;
}

async function bump(db: D1Database, bucket: string, windowStart: number): Promise<number> {
  const row = await db
    .prepare(
      `INSERT INTO upload_buckets (bucket, window_start, count)
       VALUES (?, ?, 1)
       ON CONFLICT(bucket) DO UPDATE SET count = count + 1
       RETURNING count`,
    )
    .bind(bucket, windowStart)
    .first<{ count: number }>();
  return row?.count ?? 1;
}

export async function insertUpload(
  db: D1Database,
  payload: UploadPayload,
): Promise<"created" | "duplicate"> {
  const existing = await db
    .prepare("SELECT id FROM runs WHERE id = ?")
    .bind(payload.run.id)
    .first<{ id: string }>();
  if (existing) {
    const rows = await db
      .prepare("SELECT task_id FROM task_results WHERE run_id = ?")
      .bind(payload.run.id)
      .all<{ task_id: string }>();
    const have = rows.results.map((row) => row.task_id).sort();
    const want = payload.results.map((result) => result.taskId).sort();
    if (have.length === want.length && have.every((id, index) => id === want[index]))
      return "duplicate";
    throw new StoreError(409, "run id already exists with different tasks");
  }
  const summary = summarizeRun(
    payload.results.map((result) => ({
      passed: result.passed,
      passRate: result.passRate,
      composite: result.composite,
      latencyMs: result.latencyMs,
      costUsd: result.usage.costUsd,
    })),
  );
  const statements = [
    db
      .prepare(
        `INSERT INTO runs (
           id, created_at, agent, model, variant, is_mock, is_sample, suite, label, uploader_note,
           task_count, passed_count, mean_pass_rate, mean_composite, total_latency_ms, total_cost_usd,
           cost_unknown_count, harness_version
         ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        payload.run.id,
        payload.run.createdAt,
        payload.run.agent,
        payload.run.model,
        payload.run.variant,
        payload.run.isMock ? 1 : 0,
        payload.run.suite,
        payload.run.label,
        payload.run.uploaderNote,
        summary.taskCount,
        summary.passedCount,
        summary.meanPassRate ?? 0,
        summary.meanComposite ?? 0,
        summary.totalLatencyMs,
        summary.totalCostUsd,
        summary.costUnknownCount,
        payload.run.harnessVersion,
      ),
    ...payload.results.map((result) =>
      db
        .prepare(
          `INSERT INTO task_results (
             id, run_id, task_id, task_title, passed, pass_rate, tests_passed, tests_failed, tests_total,
             composite, composite_basis, latency_ms, scoring_latency_ms, input_tokens, output_tokens, cost_usd,
             files_changed, lines_added, lines_removed, patch, patch_truncated, cases_json, rubric_json,
             instruction_sha256, error
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          `${payload.run.id}:${result.taskId}`,
          payload.run.id,
          result.taskId,
          result.taskTitle,
          result.passed ? 1 : 0,
          result.passRate,
          result.testsPassed,
          result.testsFailed,
          result.testsTotal,
          result.composite,
          result.compositeBasis,
          result.latencyMs,
          result.scoringLatencyMs,
          result.usage.inputTokens,
          result.usage.outputTokens,
          result.usage.costUsd,
          result.diff.filesChanged,
          result.diff.linesAdded,
          result.diff.linesRemoved,
          result.diff.patch,
          result.diff.patchTruncated ? 1 : 0,
          JSON.stringify(result.cases),
          result.rubric ? JSON.stringify(result.rubric) : null,
          result.instructionSha256,
          result.error,
        ),
    ),
  ];
  await db.batch(statements);
  return "created";
}
