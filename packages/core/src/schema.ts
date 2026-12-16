import { z } from "zod";
import { LIMITS } from "./limits.js";
import { rubricUnit, scoreFromParts } from "./score.js";

const idSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const isoSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/);

export const agentIdSchema = z.enum(["mock", "openai", "anthropic", "cli"]);

export const taskSchema = z
  .strictObject({
    id: idSchema.max(64),
    title: z.string().min(1).max(120),
    instruction: z.string().min(1).max(8_000),
    language: z.literal("javascript"),
    timeoutMs: z.number().int().min(1_000).max(600_000),
    scoreTimeoutMs: z.number().int().min(1_000).max(120_000),
    weights: z.strictObject({
      tests: z.number().min(0).max(1),
      rubric: z.number().min(0).max(1),
    }),
    rubric: z
      .array(
        z.strictObject({
          id: idSchema.max(40),
          weight: z.number().positive().max(1),
          prompt: z.string().min(1).max(2_000),
        }),
      )
      .min(1)
      .max(8),
  })
  .superRefine((task, ctx) => {
    const weightSum = task.weights.tests + task.weights.rubric;
    if (Math.abs(weightSum - 1) > 1e-9) {
      ctx.addIssue({ code: "custom", message: "weights must sum to 1", path: ["weights"] });
    }
    const rubricSum = task.rubric.reduce((sum, criterion) => sum + criterion.weight, 0);
    if (Math.abs(rubricSum - 1) > 1e-9) {
      ctx.addIssue({ code: "custom", message: "rubric weights must sum to 1", path: ["rubric"] });
    }
    const ids = new Set(task.rubric.map((criterion) => criterion.id));
    if (ids.size !== task.rubric.length) {
      ctx.addIssue({ code: "custom", message: "rubric ids must be unique", path: ["rubric"] });
    }
  });

export type Task = z.infer<typeof taskSchema>;

const testCaseSchema = z.strictObject({
  name: z.string().min(1).max(300),
  passed: z.boolean(),
  error: z.string().max(2_000).optional(),
});

const rubricCriterionResultSchema = z.strictObject({
  id: idSchema.max(40),
  score: z.number().int().min(0).max(4),
  weight: z.number().positive().max(1),
  rationale: z.string().max(LIMITS.maxRationale),
  samples: z.array(z.number().int().min(0).max(4)).min(1).max(LIMITS.maxCriterionSamples),
});

export const agreementSchema = z.strictObject({
  samples: z.number().int().min(1).max(LIMITS.maxCriterionSamples),
  unanimousRate: z.number().min(0).max(1),
  withinOneRate: z.number().min(0).max(1),
  method: z.literal("repeated-samples"),
  note: z.string().min(1).max(500),
});

export const rubricResultSchema = z.strictObject({
  judge: z.enum(["mock", "openai", "anthropic"]),
  isMock: z.boolean(),
  weighted: z.number().min(0).max(1),
  criteria: z.array(rubricCriterionResultSchema).min(1).max(8),
  agreement: agreementSchema,
});

export const taskResultSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    taskId: idSchema.max(64),
    taskTitle: z.string().min(1).max(120),
    passed: z.boolean(),
    passRate: z.number().min(0).max(1),
    testsPassed: z.number().int().nonnegative(),
    testsFailed: z.number().int().nonnegative(),
    testsTotal: z.number().int().nonnegative(),
    cases: z.array(testCaseSchema).max(LIMITS.maxCases),
    composite: z.number().min(0).max(1),
    compositeBasis: z.enum(["tests-and-rubric", "tests-only"]),
    weights: z.strictObject({
      tests: z.number().min(0).max(1),
      rubric: z.number().min(0).max(1),
    }),
    latencyMs: z.number().int().nonnegative(),
    scoringLatencyMs: z.number().int().nonnegative(),
    usage: z.strictObject({
      inputTokens: z.number().int().nonnegative(),
      outputTokens: z.number().int().nonnegative(),
      costUsd: z.number().nonnegative().nullable(),
      pricingKnown: z.boolean(),
      incomplete: z.boolean(),
    }),
    diff: z.strictObject({
      filesChanged: z.number().int().nonnegative(),
      linesAdded: z.number().int().nonnegative(),
      linesRemoved: z.number().int().nonnegative(),
      binaryFiles: z.number().int().nonnegative(),
      patch: z.string().max(LIMITS.maxPatchChars),
      patchTruncated: z.boolean(),
    }),
    rubric: rubricResultSchema.nullable(),
    instructionSha256: z.string().regex(/^[a-f0-9]{64}$/),
    error: z.string().max(2_000).nullable(),
  })
  .superRefine((result, ctx) => {
    if (result.testsPassed + result.testsFailed !== result.testsTotal) {
      ctx.addIssue({ code: "custom", message: "test counts do not add up", path: ["testsTotal"] });
    }
    if (result.cases.length !== result.testsTotal) {
      ctx.addIssue({
        code: "custom",
        message: "case list length must match testsTotal",
        path: ["cases"],
      });
    }
    const passedCases = result.cases.filter((testCase) => testCase.passed).length;
    if (passedCases !== result.testsPassed) {
      ctx.addIssue({
        code: "custom",
        message: "testsPassed does not match cases",
        path: ["testsPassed"],
      });
    }
    const rubricWeighted = result.rubric
      ? rubricUnit(
          result.rubric.criteria.map((criterion) => ({
            score: criterion.score,
            weight: criterion.weight,
          })),
        )
      : null;
    if (result.rubric && Math.abs(result.rubric.weighted - (rubricWeighted ?? 0)) > 1e-6) {
      ctx.addIssue({
        code: "custom",
        message: "rubric weighted score does not match criteria",
        path: ["rubric"],
      });
    }
    if (result.rubric && result.rubric.isMock !== (result.rubric.judge === "mock")) {
      ctx.addIssue({
        code: "custom",
        message: "rubric mock flag does not match the judge",
        path: ["rubric"],
      });
    }
    const expected = scoreFromParts({
      testsPassed: result.testsPassed,
      testsTotal: result.testsTotal,
      rubricWeighted: result.rubric ? result.rubric.weighted : null,
      weights: result.weights,
    });
    if (Math.abs(result.passRate - expected.passRate) > 1e-6) {
      ctx.addIssue({
        code: "custom",
        message: "passRate does not match test counts",
        path: ["passRate"],
      });
    }
    if (result.passed !== expected.passed) {
      ctx.addIssue({
        code: "custom",
        message: "passed does not match test counts",
        path: ["passed"],
      });
    }
    if (result.compositeBasis !== expected.compositeBasis) {
      ctx.addIssue({
        code: "custom",
        message: "compositeBasis does not match the recorded rubric",
        path: ["compositeBasis"],
      });
    }
    if (Math.abs(result.composite - expected.composite) > 1e-6) {
      ctx.addIssue({
        code: "custom",
        message: "composite does not match the published formula",
        path: ["composite"],
      });
    }
    if (
      result.weights.tests !== expected.appliedWeights.tests ||
      result.weights.rubric !== expected.appliedWeights.rubric
    ) {
      ctx.addIssue({
        code: "custom",
        message: "weights do not match the composite basis",
        path: ["weights"],
      });
    }
    if (result.usage.pricingKnown !== (result.usage.costUsd !== null)) {
      ctx.addIssue({ code: "custom", message: "pricingKnown must match costUsd", path: ["usage"] });
    }
    if (result.usage.incomplete && (result.usage.costUsd !== null || result.usage.pricingKnown)) {
      ctx.addIssue({
        code: "custom",
        message: "incomplete token counts cannot carry a cost",
        path: ["usage"],
      });
    }
    if (result.compositeBasis === "tests-and-rubric") {
      const weightSum = result.weights.tests + result.weights.rubric;
      if (Math.abs(weightSum - 1) > 1e-9) {
        ctx.addIssue({
          code: "custom",
          message: "applied weights must sum to 1",
          path: ["weights"],
        });
      }
    }
    if (
      (result.diff.patchTruncated && result.diff.patch.length !== LIMITS.maxPatchChars) ||
      (!result.diff.patchTruncated && result.diff.patch.length > LIMITS.maxPatchChars)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "patch truncation flag is inconsistent",
        path: ["diff"],
      });
    }
  });

export type TaskResult = z.infer<typeof taskResultSchema>;

export const runMetaSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    id: z.uuid(),
    createdAt: isoSchema,
    agent: agentIdSchema,
    model: z.string().min(1).max(120).nullable(),
    variant: z
      .string()
      .regex(/^[a-z0-9-]+$/)
      .max(40)
      .nullable(),
    isMock: z.boolean(),
    suite: idSchema.max(40),
    label: z.string().min(1).max(80).nullable(),
    uploaderNote: z.string().max(LIMITS.maxNote).nullable(),
    harnessVersion: z.string().min(1).max(40),
  })
  .superRefine((run, ctx) => {
    if (run.agent === "mock" && !run.isMock) {
      ctx.addIssue({
        code: "custom",
        message: "a mock agent run must set isMock true",
        path: ["isMock"],
      });
    }
  });

export type RunMeta = z.infer<typeof runMetaSchema>;

export const uploadSchema = z
  .strictObject({
    run: runMetaSchema,
    results: z.array(taskResultSchema).min(1).max(LIMITS.maxResults),
  })
  .superRefine((upload, ctx) => {
    const ids = new Set(upload.results.map((result) => result.taskId));
    if (ids.size !== upload.results.length) {
      ctx.addIssue({
        code: "custom",
        message: "task ids must be unique in a run",
        path: ["results"],
      });
    }
  });

export type UploadPayload = z.infer<typeof uploadSchema>;

export const jsonlLineSchema = z.strictObject({
  run: runMetaSchema,
  result: taskResultSchema,
});

export type JsonlLine = z.infer<typeof jsonlLineSchema>;

export function parseJsonl(text: string): UploadPayload {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) {
    throw new Error("jsonl file is empty");
  }
  if (lines.length > LIMITS.maxResults) {
    throw new Error(`jsonl file has more than ${LIMITS.maxResults} results`);
  }
  const parsed = lines.map((line, index) => {
    let value: unknown;
    try {
      value = JSON.parse(line) as unknown;
    } catch {
      throw new Error(`jsonl line ${index + 1} is not json`);
    }
    const result = jsonlLineSchema.safeParse(value);
    if (!result.success) {
      throw new Error(`jsonl line ${index + 1} failed validation`);
    }
    return result.data;
  });
  const first = parsed[0];
  if (!first) throw new Error("jsonl file is empty");
  for (const line of parsed) {
    if (JSON.stringify(line.run) !== JSON.stringify(first.run)) {
      throw new Error("jsonl lines must share one run header");
    }
  }
  return uploadSchema.parse({
    run: first.run,
    results: parsed.map((line) => line.result),
  });
}

export function formatIssues(error: z.ZodError): { path: string; message: string }[] {
  return error.issues.slice(0, 20).map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));
}
