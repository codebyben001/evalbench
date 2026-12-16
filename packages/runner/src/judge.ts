import type { Task } from "@evalbench/core";
import { judgeAgreement, rubricUnit } from "@evalbench/core";
import { joinUrl, readJsonResponse } from "./http.js";
import { redact } from "./redact.js";

export const MOCK_AGREEMENT_NOTE =
  "Mock judge samples are identical by construction. Agreement here checks the scorer, not an LLM.";

export const LLM_AGREEMENT_NOTE =
  "Repeated samples of one judge on the patch and rubric. Agreement is not ground truth and is not a second annotator.";

export type JudgeSample = { id: string; score: number; rationale: string };

export type Judge = {
  id: "mock" | "openai" | "anthropic";
  isMock: boolean;
  samples: number;
  note: string;
  score(input: {
    task: Task;
    patch: string;
    testsPassed: boolean;
    signal: AbortSignal;
  }): Promise<JudgeSample[][]>;
};

export function createMockJudge(): Judge {
  return {
    id: "mock",
    isMock: true,
    samples: 2,
    note: MOCK_AGREEMENT_NOTE,
    score({ task, testsPassed }) {
      const score = testsPassed ? 4 : 1;
      const rationale = testsPassed
        ? "Mock judge stand-in: hidden tests passed. This is not an LLM judgment."
        : "Mock judge stand-in: hidden tests did not all pass. This is not an LLM judgment.";
      const sample = task.rubric.map((criterion) => ({ id: criterion.id, score, rationale }));
      return Promise.resolve([sample, sample.map((criterion) => ({ ...criterion }))]);
    },
  };
}

function judgePrompt(task: Task, patch: string): string {
  const excerpt = patch.length > 20_000 ? `${patch.slice(0, 20_000)}\n[patch truncated]` : patch;
  const criteria = task.rubric
    .map((criterion) => `- ${criterion.id} (weight ${criterion.weight}): ${criterion.prompt}`)
    .join("\n");
  return [
    "Score the patch against each rubric criterion.",
    'Return JSON only: {"criteria":[{"id":"...","score":0,"rationale":"..."}]}',
    "score is an integer from 0 to 4. Use only the criterion ids listed here.",
    "You do not have the hidden tests. Do not invent a test pass rate.",
    "",
    criteria,
    "",
    "Patch:",
    excerpt.length > 0 ? excerpt : "[empty patch]",
  ].join("\n");
}

function parseJudgePayload(payload: unknown, task: Task): JudgeSample[] {
  if (typeof payload !== "object" || payload === null || !("criteria" in payload)) {
    throw new Error("judge response missing criteria");
  }
  const criteria = (payload as { criteria?: unknown }).criteria;
  if (!Array.isArray(criteria)) throw new Error("judge criteria is not an array");
  const byId = new Map<string, JudgeSample>();
  for (const item of criteria) {
    if (typeof item !== "object" || item === null)
      throw new Error("judge criterion is not an object");
    const record = item as { id?: unknown; score?: unknown; rationale?: unknown };
    if (typeof record.id !== "string" || typeof record.rationale !== "string") {
      throw new Error("judge criterion is missing fields");
    }
    if (
      typeof record.score !== "number" ||
      !Number.isInteger(record.score) ||
      record.score < 0 ||
      record.score > 4
    ) {
      throw new Error(`judge score out of range for ${record.id}`);
    }
    byId.set(record.id, {
      id: record.id,
      score: record.score,
      rationale: record.rationale.slice(0, 1_000),
    });
  }
  return task.rubric.map((criterion) => {
    const found = byId.get(criterion.id);
    if (!found) throw new Error(`judge omitted criterion ${criterion.id}`);
    return found;
  });
}

function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const source = fenced?.[1] ?? text;
  return JSON.parse(source) as unknown;
}

async function sampleModel(options: {
  endpoint: URL;
  headers: Record<string, string>;
  body: unknown;
  secret: string;
  task: Task;
  signal: AbortSignal;
  fetchImpl: typeof fetch;
  readText: (payload: unknown) => string;
}): Promise<JudgeSample[]> {
  const response = await options.fetchImpl(options.endpoint, {
    method: "POST",
    signal: options.signal,
    headers: options.headers,
    body: JSON.stringify(options.body),
  });
  const payload = await readJsonResponse(response, [options.secret], redact);
  return parseJudgePayload(extractJson(options.readText(payload)), options.task);
}

export function createOpenAiJudge(options: {
  apiKey: string;
  baseUrl: string;
  model: string;
  samples?: number;
  fetchImpl?: typeof fetch;
}): Judge {
  const endpoint = joinUrl(options.baseUrl, "chat/completions");
  const fetchImpl = options.fetchImpl ?? fetch;
  const samples = options.samples ?? 3;
  return {
    id: "openai",
    isMock: false,
    samples,
    note: LLM_AGREEMENT_NOTE,
    async score({ task, patch, signal }) {
      const prompt = judgePrompt(task, patch);
      const collected: JudgeSample[][] = [];
      for (let index = 0; index < samples; index += 1) {
        const sample = await sampleModel({
          endpoint,
          headers: {
            authorization: `Bearer ${options.apiKey}`,
            "content-type": "application/json",
          },
          body: {
            model: options.model,
            temperature: 0.3,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: "You are a careful code-review judge. Return JSON only." },
              { role: "user", content: prompt },
            ],
          },
          secret: options.apiKey,
          task,
          signal,
          fetchImpl,
          readText: (payload) => {
            const record = payload as { choices?: { message?: { content?: string } }[] };
            const content = record.choices?.[0]?.message?.content;
            if (typeof content !== "string") throw new Error("judge response had no content");
            return content;
          },
        });
        collected.push(sample);
      }
      return collected;
    },
  };
}

export function createAnthropicJudge(options: {
  apiKey: string;
  baseUrl: string;
  model: string;
  samples?: number;
  fetchImpl?: typeof fetch;
}): Judge {
  const endpoint = joinUrl(options.baseUrl, "v1/messages");
  const fetchImpl = options.fetchImpl ?? fetch;
  const samples = options.samples ?? 3;
  return {
    id: "anthropic",
    isMock: false,
    samples,
    note: LLM_AGREEMENT_NOTE,
    async score({ task, patch, signal }) {
      const prompt = judgePrompt(task, patch);
      const collected: JudgeSample[][] = [];
      for (let index = 0; index < samples; index += 1) {
        const sample = await sampleModel({
          endpoint,
          headers: {
            "x-api-key": options.apiKey,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
          },
          body: {
            model: options.model,
            max_tokens: 2_048,
            temperature: 0.3,
            system: "You are a careful code-review judge. Return JSON only.",
            messages: [{ role: "user", content: prompt }],
          },
          secret: options.apiKey,
          task,
          signal,
          fetchImpl,
          readText: (payload) => {
            const record = payload as { content?: { type?: string; text?: string }[] };
            const text = record.content?.find((block) => block.type === "text")?.text;
            if (typeof text !== "string") throw new Error("judge response had no content");
            return text;
          },
        });
        collected.push(sample);
      }
      return collected;
    },
  };
}

export function rubricFromJudge(task: Task, judge: Judge, samples: JudgeSample[][]) {
  const agreement = judgeAgreement(
    samples.map((sample) => sample.map(({ id, score }) => ({ id, score }))),
  );
  const criteria = agreement.criteria.map((criterion) => {
    const weight = task.rubric.find((item) => item.id === criterion.id)?.weight;
    if (weight === undefined) throw new Error(`missing rubric weight for ${criterion.id}`);
    const matching = samples
      .flatMap((sample) => sample)
      .find((item) => item.id === criterion.id && item.score === criterion.reported);
    return {
      id: criterion.id,
      score: criterion.reported,
      weight,
      rationale: matching?.rationale ?? "No rationale returned.",
      samples: criterion.scores,
    };
  });
  return {
    judge: judge.id,
    isMock: judge.isMock,
    weighted: rubricUnit(
      criteria.map((criterion) => ({ score: criterion.score, weight: criterion.weight })),
    ),
    criteria,
    agreement: {
      samples: agreement.samples,
      unanimousRate: agreement.unanimousRate,
      withinOneRate: agreement.withinOneRate,
      method: agreement.method,
      note: judge.note,
    },
  };
}
