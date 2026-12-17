import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  EXPECTED_FIXTURE_REPORT,
  SAMPLE_BASELINE_ID,
  SAMPLE_CANDIDATE_ID,
  SCRIPTED_LABEL,
  fixtureReport,
  parseJsonl,
  scriptedNote,
} from "@evalbench/core";
import { createMockAgent, createMockJudge, runSuite } from "@evalbench/runner";

import { checkOutcomes } from "./fixture-outcomes.js";

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== "--evidence")) {
  throw new Error("usage: pnpm fixture [--evidence]");
}

const tasksRoot = path.join(path.resolve(import.meta.dirname, ".."), "tasks");

async function capture(id: string, createdAt: string, variant: "reference" | "incomplete") {
  const payload = await runSuite({
    tasksRoot,
    sandbox: "local",
    agent: createMockAgent(variant),
    judge: createMockJudge(),
    pricing: null,
    runId: id,
    createdAt,
    label: SCRIPTED_LABEL[variant],
    uploaderNote: scriptedNote(variant),
  });
  if (!payload.run.isMock || payload.run.agent !== "mock") {
    throw new Error("fixture refused a non-mock run");
  }
  const sample = parseJsonl(
    await readFile(new URL(`../samples/mock-${variant}.jsonl`, import.meta.url), "utf8"),
  );
  return {
    id: payload.run.id,
    results: payload.results,
    checks: checkOutcomes(sample.results, payload.results),
  };
}

const baseline = await capture(SAMPLE_BASELINE_ID, "2026-12-16T00:00:00.000Z", "reference");
const candidate = await capture(SAMPLE_CANDIDATE_ID, "2026-12-16T01:00:00.000Z", "incomplete");
const report = fixtureReport({ baseline, candidate });
const reportMatches = report === EXPECTED_FIXTURE_REPORT;
const runs = { baseline: baseline.checks, candidate: candidate.checks };
const matches =
  reportMatches && Object.values(runs).every((rows) => rows.every((row) => row.matches));

if (args[0] === "--evidence") {
  const evidence = {
    fixture: "scripted-mock",
    liveModelScored: false,
    status: matches ? "match" : "drift",
    reportMatches,
    runs,
  };
  process.stdout.write(JSON.stringify(evidence, null, 2) + "\n");
} else {
  process.stdout.write(report);
}
if (!matches) {
  if (!reportMatches) process.stderr.write("fixture report did not match the expected output\n");
  for (const [run, rows] of Object.entries(runs)) {
    for (const row of rows) {
      if (!row.matches) {
        process.stderr.write(
          `${run} ${row.taskId}: expected ${row.expected}, observed ${row.observed}\n`,
        );
      }
    }
  }
  process.exitCode = 1;
}
