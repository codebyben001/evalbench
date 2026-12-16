import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { summarizeRun, type UploadPayload } from "@evalbench/core";
import { createMockAgent, createMockJudge, runSuite } from "@evalbench/runner";

const root = path.resolve(import.meta.dirname, "..");
const tasksRoot = path.join(root, "tasks");

const REFERENCE_ID = "11111111-1111-4111-8111-111111111111";
const INCOMPLETE_ID = "22222222-2222-4222-8222-222222222222";

function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function sqlText(value: string | null): string {
  return value === null ? "NULL" : sqlString(value);
}

function sqlNumber(value: number | null): string {
  if (value === null) return "NULL";
  if (!Number.isFinite(value)) throw new Error("refusing a non-finite SQL number");
  return String(value);
}

function insertRun(payload: UploadPayload): string {
  const summary = summarizeRun(
    payload.results.map((result) => ({
      passed: result.passed,
      passRate: result.passRate,
      composite: result.composite,
      latencyMs: result.latencyMs,
      costUsd: result.usage.costUsd,
    })),
  );
  const values = [
    sqlString(payload.run.id),
    sqlString(payload.run.createdAt),
    sqlString(payload.run.agent),
    sqlText(payload.run.model),
    sqlText(payload.run.variant),
    payload.run.isMock ? "1" : "0",
    "1",
    sqlString(payload.run.suite),
    sqlText(payload.run.label),
    sqlText(payload.run.uploaderNote),
    String(summary.taskCount),
    String(summary.passedCount),
    sqlNumber(summary.meanPassRate ?? 0),
    sqlNumber(summary.meanComposite ?? 0),
    String(summary.totalLatencyMs),
    sqlNumber(summary.totalCostUsd),
    String(summary.costUnknownCount),
    sqlString(payload.run.harnessVersion),
  ];
  return `INSERT OR IGNORE INTO runs (
  id, created_at, agent, model, variant, is_mock, is_sample, suite, label, uploader_note,
  task_count, passed_count, mean_pass_rate, mean_composite, total_latency_ms, total_cost_usd,
  cost_unknown_count, harness_version
) VALUES (${values.join(", ")});`;
}

function insertResult(payload: UploadPayload, result: UploadPayload["results"][number]): string {
  const values = [
    sqlString(`${payload.run.id}:${result.taskId}`),
    sqlString(payload.run.id),
    sqlString(result.taskId),
    sqlString(result.taskTitle),
    result.passed ? "1" : "0",
    sqlNumber(result.passRate),
    String(result.testsPassed),
    String(result.testsFailed),
    String(result.testsTotal),
    sqlNumber(result.composite),
    sqlString(result.compositeBasis),
    String(result.latencyMs),
    String(result.scoringLatencyMs),
    String(result.usage.inputTokens),
    String(result.usage.outputTokens),
    sqlNumber(result.usage.costUsd),
    String(result.diff.filesChanged),
    String(result.diff.linesAdded),
    String(result.diff.linesRemoved),
    sqlString(result.diff.patch),
    result.diff.patchTruncated ? "1" : "0",
    sqlString(JSON.stringify(result.cases)),
    result.rubric ? sqlString(JSON.stringify(result.rubric)) : "NULL",
    sqlString(result.instructionSha256),
    sqlText(result.error),
  ];
  return `INSERT OR IGNORE INTO task_results (
  id, run_id, task_id, task_title, passed, pass_rate, tests_passed, tests_failed, tests_total,
  composite, composite_basis, latency_ms, scoring_latency_ms, input_tokens, output_tokens, cost_usd,
  files_changed, lines_added, lines_removed, patch, patch_truncated, cases_json, rubric_json,
  instruction_sha256, error
) VALUES (${values.join(", ")});`;
}

function toJsonl(payload: UploadPayload): string {
  return `${payload.results.map((result) => JSON.stringify({ run: payload.run, result })).join("\n")}\n`;
}

async function capture(options: {
  id: string;
  createdAt: string;
  variant: "reference" | "incomplete";
  label: string;
  note: string;
}): Promise<UploadPayload> {
  const payload = await runSuite({
    tasksRoot,
    sandbox: "local",
    agent: createMockAgent(options.variant),
    judge: createMockJudge(),
    pricing: null,
    runId: options.id,
    createdAt: options.createdAt,
    label: options.label,
    uploaderNote: options.note,
  });
  if (!payload.run.isMock || payload.run.agent !== "mock") {
    throw new Error("sample generator refused a non-mock run");
  }
  return payload;
}

const reference = await capture({
  id: REFERENCE_ID,
  createdAt: "2026-12-16T00:00:00.000Z",
  variant: "reference",
  label: "mock reference sample",
  note: "Seeded from a local run of the deterministic mock agent, which wrote the reference solution. This is a harness fixture, not a model benchmark.",
});
const incomplete = await capture({
  id: INCOMPLETE_ID,
  createdAt: "2026-12-16T01:00:00.000Z",
  variant: "incomplete",
  label: "mock incomplete sample",
  note: "Seeded from a local run of the deterministic mock agent, which wrote an incomplete prepared solution. This is a harness fixture, not a model benchmark.",
});

const referenceFailed = reference.results
  .filter((result) => !result.passed)
  .map((result) => result.taskId);
const incompleteFailed = incomplete.results
  .filter((result) => !result.passed)
  .map((result) => result.taskId);
if (referenceFailed.length !== 0) {
  throw new Error(`reference sample failed tasks: ${referenceFailed.join(", ")}`);
}
const expectedIncomplete = ["json-pointer", "semver-compare"];
if (incompleteFailed.slice().sort().join() !== expectedIncomplete.join()) {
  throw new Error(`incomplete sample failed ${incompleteFailed.join(", ") || "nothing"}`);
}

const statements = [reference, incomplete].flatMap((payload) => [
  insertRun(payload),
  ...payload.results.map((result) => insertResult(payload, result)),
]);
for (const statement of statements) {
  if (Buffer.byteLength(statement) > 90_000) {
    throw new Error("a sample SQL statement exceeds 90KB");
  }
}

const sql = `-- Generated by scripts/generate-sample.ts from local mock-agent runs.
-- is_mock = 1 and is_sample = 1. These rows are harness fixtures, not model benchmarks.
-- Latency is whatever this machine measured. It is not a model comparison.
${statements.join("\n")}
`;

await mkdir(path.join(root, "samples"), { recursive: true });
await writeFile(path.join(root, "samples", "mock-reference.jsonl"), toJsonl(reference));
await writeFile(path.join(root, "samples", "mock-incomplete.jsonl"), toJsonl(incomplete));
await writeFile(path.join(root, "dashboard", "migrations", "0002_sample.sql"), sql);
process.stderr.write(
  `wrote mock sample: reference ${reference.results.length}/10 passed, incomplete failed ${incompleteFailed.sort().join(", ")}\n`,
);
