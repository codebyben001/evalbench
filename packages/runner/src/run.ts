import {
  costForUsage,
  parseNumstat,
  scoreFromParts,
  sha256Hex,
  taskResultSchema,
  truncatePatch,
  type PricingTable,
  type RunMeta,
  type TaskResult,
  type UploadPayload,
} from "@evalbench/core";
import type { AgentAdapter } from "./adapters/types.js";
import { copyFixture, installHiddenTests } from "./files.js";
import { snapshotWorkspace, workspaceDiff } from "./git.js";
import { rubricFromJudge, type Judge } from "./judge.js";
import { loadSuite, type LoadedTask } from "./load.js";
import { parseTap } from "./tap.js";
import { createDockerSandbox } from "./sandbox/docker.js";
import { createLocalSandbox } from "./sandbox/local.js";
import type { Sandbox } from "./sandbox/types.js";

export const HARNESS_VERSION = "0.1.0";

export type SandboxKind = "local" | "docker";

async function openSandbox(kind: SandboxKind, image?: string): Promise<Sandbox> {
  if (kind === "local") return createLocalSandbox();
  return createDockerSandbox(image);
}

function joinError(parts: (string | null)[]): string | null {
  const text = parts.filter((part): part is string => part !== null && part.length > 0).join(" | ");
  if (text.length === 0) return null;
  return text.slice(0, 2_000);
}

export async function runLoadedTask(options: {
  loaded: LoadedTask;
  sandboxKind: SandboxKind;
  dockerImage?: string;
  agent: AgentAdapter;
  judge: Judge | null;
  pricing: PricingTable | null;
}): Promise<TaskResult> {
  const sandbox = await openSandbox(options.sandboxKind, options.dockerImage);
  const errors: (string | null)[] = [];
  try {
    await copyFixture(options.loaded.fixtureDir, sandbox.workdir);
    await snapshotWorkspace(sandbox.workdir);
    const before = await sandbox.listFiles();
    if (before.some((file) => file === "test/hidden" || file.startsWith("test/hidden/"))) {
      throw new Error("fixture contains hidden tests");
    }
    const agentStarted = Date.now();
    const signal = AbortSignal.timeout(options.loaded.task.timeoutMs);
    let agent;
    try {
      agent = await options.agent.run({
        task: options.loaded.task,
        sandbox,
        referenceDir: options.loaded.referenceDir,
        incompleteDir: options.loaded.incompleteDir,
        signal,
      });
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "agent failed");
      agent = {
        summary: "",
        model: options.agent.model,
        inputTokens: 0,
        outputTokens: 0,
        incompleteUsage: true,
      };
    }
    const latencyMs = Date.now() - agentStarted;
    const diffStarted = Date.now();
    const diffRaw = await workspaceDiff(sandbox.workdir);
    const stat = parseNumstat(diffRaw.numstat);
    const patch = truncatePatch(diffRaw.patch);
    const hidden = await installHiddenTests(sandbox, options.loaded.hiddenDir);
    const tested = await sandbox.exec(
      ["node", "--test", "--test-reporter=tap", ...hidden],
      options.loaded.task.scoreTimeoutMs,
    );
    let report = parseTap(tested.stdout);
    if (tested.timedOut) errors.push("hidden tests timed out");
    // A best-effort recorded-case score is still useful, but a truncated
    // process report must not imply that all hidden tests were observed.
    if (tested.truncated) errors.push("hidden test output truncated; score uses recorded cases");
    if (report.cases.length === 0) {
      report = {
        cases: [
          {
            name: "harness",
            passed: false,
            error: (tested.stderr || tested.stdout || "no tests reported").slice(0, 500),
          },
        ],
        summary: { pass: 0, fail: 1 },
      };
    } else if (tested.exitCode !== 0 && report.cases.every((testCase) => testCase.passed)) {
      report.cases.push({
        name: "process",
        passed: false,
        error: `test process exited ${tested.exitCode}`,
      });
    }
    const testsPassed = report.cases.filter((testCase) => testCase.passed).length;
    const testsFailed = report.cases.length - testsPassed;
    const testsPassedAll = testsFailed === 0 && testsPassed > 0 && !tested.timedOut;
    let rubric: TaskResult["rubric"] = null;
    if (options.judge) {
      try {
        const samples = await options.judge.score({
          task: options.loaded.task,
          patch: patch.patch,
          testsPassed: testsPassedAll,
          signal: AbortSignal.timeout(options.loaded.task.scoreTimeoutMs),
        });
        rubric = rubricFromJudge(options.loaded.task, options.judge, samples);
      } catch (error) {
        errors.push(error instanceof Error ? `judge failed: ${error.message}` : "judge failed");
      }
    }
    const score = scoreFromParts({
      testsPassed,
      testsTotal: report.cases.length,
      rubricWeighted: rubric ? rubric.weighted : null,
      weights: options.loaded.task.weights,
    });
    const usage = costForUsage(
      agent.model,
      agent.inputTokens,
      agent.outputTokens,
      agent.incompleteUsage ? null : options.pricing,
    );
    const scoringLatencyMs = Date.now() - diffStarted;
    const result = {
      schemaVersion: 1 as const,
      taskId: options.loaded.task.id,
      taskTitle: options.loaded.task.title,
      passed: score.passed,
      passRate: score.passRate,
      testsPassed,
      testsFailed,
      testsTotal: report.cases.length,
      cases: report.cases,
      composite: score.composite,
      compositeBasis: score.compositeBasis,
      weights: score.appliedWeights,
      latencyMs,
      scoringLatencyMs,
      usage: {
        inputTokens: agent.inputTokens,
        outputTokens: agent.outputTokens,
        costUsd: agent.incompleteUsage ? null : usage.costUsd,
        pricingKnown: agent.incompleteUsage ? false : usage.pricingKnown,
        incomplete: agent.incompleteUsage,
      },
      diff: {
        filesChanged: stat.filesChanged,
        linesAdded: stat.linesAdded,
        linesRemoved: stat.linesRemoved,
        binaryFiles: stat.binaryFiles,
        patch: patch.patch,
        patchTruncated: patch.patchTruncated,
      },
      rubric,
      instructionSha256: await sha256Hex(options.loaded.task.instruction),
      error: joinError(errors),
    };
    return taskResultSchema.parse(result);
  } finally {
    await sandbox.dispose();
  }
}

export async function runSuite(options: {
  tasksRoot: string;
  only?: readonly string[];
  sandbox: SandboxKind;
  dockerImage?: string;
  agent: AgentAdapter;
  judge: Judge | null;
  pricing: PricingTable | null;
  runId: string;
  createdAt: string;
  label?: string | null;
  uploaderNote?: string | null;
}): Promise<UploadPayload> {
  const suite = await loadSuite(options.tasksRoot, options.only);
  const results: TaskResult[] = [];
  for (const loaded of suite.tasks) {
    results.push(
      await runLoadedTask({
        loaded,
        sandboxKind: options.sandbox,
        dockerImage: options.dockerImage,
        agent: options.agent,
        judge: options.judge,
        pricing: options.pricing,
      }),
    );
  }
  const run: RunMeta = {
    schemaVersion: 1,
    id: options.runId,
    createdAt: options.createdAt,
    agent: options.agent.id,
    model: options.agent.model,
    variant: options.agent.variant,
    isMock: options.agent.isMock,
    suite: suite.id,
    label: options.label ?? null,
    uploaderNote: options.uploaderNote ?? null,
    harnessVersion: HARNESS_VERSION,
  };
  return { run, results };
}
