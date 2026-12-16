import { describe, expect, it } from "vitest";
import { createAnthropicAgent } from "../src/adapters/anthropic.js";
import { createCliAgent } from "../src/adapters/cli.js";
import { createOpenAiAgent } from "../src/adapters/openai.js";
import { createAnthropicJudge, createMockJudge, createOpenAiJudge } from "../src/judge.js";
import { executeTool } from "../src/adapters/tools.js";
import { createLocalSandbox } from "../src/sandbox/local.js";
import { taskSchema } from "@evalbench/core";

const task = taskSchema.parse({
  id: "paginate",
  title: "Fix pagination",
  instruction: "Write src/note.txt with the word fixed.",
  language: "javascript",
  timeoutMs: 5_000,
  scoreTimeoutMs: 5_000,
  weights: { tests: 0.75, rubric: 0.25 },
  rubric: [
    { id: "correctness", weight: 0.5, prompt: "The file exists." },
    { id: "edges", weight: 0.3, prompt: "The file says fixed." },
    { id: "contract", weight: 0.2, prompt: "Nothing else changed." },
  ],
});

function scriptedFetch(responses: unknown[]): typeof fetch {
  const queue = [...responses];
  return (_url, init) => {
    const next = queue.shift();
    if (!next) return Promise.reject(new Error("no scripted response"));
    const headers = new Headers(init?.headers);
    if (
      headers.get("authorization")?.includes("super-secret-key") === false &&
      headers.get("x-api-key") == null
    ) {
      return Promise.reject(new Error("missing credential header"));
    }
    return Promise.resolve(
      new Response(JSON.stringify(next), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  };
}

describe("api agents", () => {
  it("runs an openai tool loop and stops at finish", async () => {
    const sandbox = await createLocalSandbox();
    try {
      const agent = createOpenAiAgent({
        apiKey: "super-secret-key",
        baseUrl: "https://example.test/v1",
        model: "example-model",
        maxTurns: 4,
        fetchImpl: scriptedFetch([
          {
            usage: { prompt_tokens: 10, completion_tokens: 4 },
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: "call-1",
                      type: "function",
                      function: {
                        name: "write_file",
                        arguments: JSON.stringify({ path: "src/note.txt", content: "fixed\n" }),
                      },
                    },
                  ],
                },
              },
            ],
          },
          {
            usage: { prompt_tokens: 8, completion_tokens: 2 },
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: "call-2",
                      type: "function",
                      function: { name: "finish", arguments: JSON.stringify({ summary: "done" }) },
                    },
                  ],
                },
              },
            ],
          },
        ]),
      });
      const result = await agent.run({
        task,
        sandbox,
        referenceDir: sandbox.workdir,
        incompleteDir: null,
        signal: AbortSignal.timeout(5_000),
      });
      expect(await sandbox.readFile("src/note.txt")).toBe("fixed\n");
      expect(result.summary).toBe("done");
      expect(result.inputTokens).toBe(18);
      expect(result.outputTokens).toBe(6);
      expect(result.incompleteUsage).toBe(false);
    } finally {
      await sandbox.dispose();
    }
  });

  it("runs an anthropic tool loop", async () => {
    const sandbox = await createLocalSandbox();
    try {
      const agent = createAnthropicAgent({
        apiKey: "super-secret-key",
        baseUrl: "https://example.test",
        model: "example-model",
        maxTurns: 3,
        fetchImpl: scriptedFetch([
          {
            usage: { input_tokens: 5, output_tokens: 3 },
            content: [
              {
                type: "tool_use",
                id: "toolu_1",
                name: "write_file",
                input: { path: "src/note.txt", content: "fixed\n" },
              },
              { type: "tool_use", id: "toolu_2", name: "finish", input: { summary: "done" } },
            ],
          },
        ]),
      });
      const result = await agent.run({
        task,
        sandbox,
        referenceDir: sandbox.workdir,
        incompleteDir: null,
        signal: AbortSignal.timeout(5_000),
      });
      expect(await sandbox.readFile("src/note.txt")).toBe("fixed\n");
      expect(result.model).toBe("example-model");
    } finally {
      await sandbox.dispose();
    }
  });

  it("redacts the api key from a failed response", async () => {
    const sandbox = await createLocalSandbox();
    const agent = createOpenAiAgent({
      apiKey: "super-secret-key",
      baseUrl: "https://example.test/v1",
      model: "example-model",
      maxTurns: 1,
      fetchImpl: () =>
        Promise.resolve(new Response("super-secret-key was rejected", { status: 401 })),
    });
    await expect(
      agent.run({
        task,
        sandbox,
        referenceDir: sandbox.workdir,
        incompleteDir: null,
        signal: AbortSignal.timeout(5_000),
      }),
    ).rejects.toThrow(/\[redacted\]/);
    await sandbox.dispose();
  });
});

function judgeBody(scores: number[]): string {
  return JSON.stringify({
    criteria: task.rubric.map((criterion, index) => ({
      id: criterion.id,
      score: scores[index] ?? 0,
      rationale: `because ${criterion.id}`,
    })),
  });
}

describe("llm judges", () => {
  it("scores repeated openai samples, including fenced json", async () => {
    const judge = createOpenAiJudge({
      apiKey: "super-secret-key",
      baseUrl: "https://example.test/v1",
      model: "example-model",
      samples: 2,
      fetchImpl: scriptedFetch([
        { choices: [{ message: { content: judgeBody([4, 3, 2]) } }] },
        { choices: [{ message: { content: "```json\n" + judgeBody([4, 4, 4]) + "\n```" } }] },
      ]),
    });
    const samples = await judge.score({
      task,
      patch: "diff --git a/src/note.txt b/src/note.txt\n",
      testsPassed: true,
      signal: AbortSignal.timeout(1_000),
    });
    expect(judge.isMock).toBe(false);
    expect(samples).toHaveLength(2);
    expect(samples[1]?.every((criterion) => criterion.score === 4)).toBe(true);
  });

  it("scores an anthropic message and rejects a missing criterion", async () => {
    const judge = createAnthropicJudge({
      apiKey: "super-secret-key",
      baseUrl: "https://example.test",
      model: "example-model",
      samples: 1,
      fetchImpl: scriptedFetch([{ content: [{ type: "text", text: judgeBody([1, 1, 1]) }] }]),
    });
    const samples = await judge.score({
      task,
      patch: "",
      testsPassed: false,
      signal: AbortSignal.timeout(1_000),
    });
    expect(samples[0]?.[0]?.score).toBe(1);
    const broken = createOpenAiJudge({
      apiKey: "super-secret-key",
      baseUrl: "https://example.test/v1",
      model: "example-model",
      samples: 1,
      fetchImpl: scriptedFetch([{ choices: [{ message: { content: '{"criteria":[]}' } }] }]),
    });
    await expect(
      broken.score({ task, patch: "x", testsPassed: false, signal: AbortSignal.timeout(1_000) }),
    ).rejects.toThrow(/omitted criterion/);
  });

  it("rejects malformed judge payloads", async () => {
    const score = (content: string) =>
      createOpenAiJudge({
        apiKey: "super-secret-key",
        baseUrl: "https://example.test/v1",
        model: "example-model",
        samples: 1,
        fetchImpl: scriptedFetch([{ choices: [{ message: { content } }] }]),
      }).score({ task, patch: "x", testsPassed: false, signal: AbortSignal.timeout(1_000) });
    await expect(score("[]")).rejects.toThrow(/missing criteria/);
    await expect(score('{"criteria":"no"}')).rejects.toThrow(/not an array/);
    await expect(score('{"criteria":[1]}')).rejects.toThrow(/not an object/);
    await expect(
      score('{"criteria":[{"id":"correctness","score":9,"rationale":"x"}]}'),
    ).rejects.toThrow(/out of range/);
  });
});

describe("cli agent", () => {
  it("runs argv in the sandbox without treating usage as complete", async () => {
    expect(() => createCliAgent([])).toThrow(/command/);
    const sandbox = await createLocalSandbox();
    try {
      const agent = createCliAgent(["node", "-e", "process.stdout.write('wrote')"]);
      const result = await agent.run({
        task,
        sandbox,
        referenceDir: sandbox.workdir,
        incompleteDir: null,
        signal: AbortSignal.timeout(5_000),
      });
      expect(result.summary).toBe("wrote");
      expect(result.incompleteUsage).toBe(true);
      const failing = createCliAgent(["node", "-e", "process.exit(2)"]);
      await expect(
        failing.run({
          task,
          sandbox,
          referenceDir: sandbox.workdir,
          incompleteDir: null,
          signal: AbortSignal.timeout(5_000),
        }),
      ).rejects.toThrow(/exited 2/);
      await expect(
        createCliAgent(["node", "-e", "setTimeout(() => {}, 30000)"]).run({
          task: { ...task, timeoutMs: 1_000 },
          sandbox,
          referenceDir: sandbox.workdir,
          incompleteDir: null,
          signal: AbortSignal.timeout(5_000),
        }),
      ).rejects.toThrow(/timed out/);
      await sandbox.writeFile("src/note.txt", "fixed");
      const listed = await executeTool(sandbox, "list_files", { dir: "src" });
      expect(listed.output).toContain("src/note.txt");
      const read = await executeTool(sandbox, "read_file", { path: "src/note.txt" });
      expect(read.output).toBe("fixed");
      await expect(executeTool(sandbox, "missing", {})).rejects.toThrow(/unknown tool/);
    } finally {
      await sandbox.dispose();
    }
  });
});

describe("mock judge", () => {
  it("is a labeled stand-in derived from the test result", async () => {
    const judge = createMockJudge();
    const samples = await judge.score({
      task,
      patch: "diff",
      testsPassed: true,
      signal: AbortSignal.timeout(1_000),
    });
    expect(judge.isMock).toBe(true);
    expect(samples).toHaveLength(2);
    expect(samples[0]?.every((criterion) => criterion.score === 4)).toBe(true);
    expect(samples[0]?.[0]?.rationale).toMatch(/not an LLM judgment/);
    expect(judge.note).toMatch(/not an LLM/);
  });
});
