import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { parseJsonl, pricingFileSchema, type PricingTable } from "@evalbench/core";
import {
  createAnthropicAgent,
  createAnthropicJudge,
  createCliAgent,
  createMockAgent,
  createMockJudge,
  createOpenAiAgent,
  createOpenAiJudge,
  runSuite,
  tokenizeCommand,
  type AgentAdapter,
  type Judge,
} from "@evalbench/runner";

const HELP = `evalbench — run coding-agent tasks and store the scores

Usage:
  evalbench run [options]
  evalbench upload <results.jsonl>

Run options:
  --tasks <dir>           Suite directory (default: tasks)
  --task <id>             Run one task (repeatable)
  --agent <name>          mock | openai | anthropic | cli (default: mock)
  --variant <name>        mock only: reference | incomplete (default: reference)
  --model <name>          Model id for an API agent or judge
  --sandbox <kind>        docker | local (default: docker)
  --docker-image <image>  Default node:22-bookworm-slim
  --out <file>            JSONL destination (default: stdout)
  --judge <name>          mock | openai | anthropic | none
                          Default is mock when --agent is mock, otherwise none
  --judge-samples <n>     Repeated LLM judge samples (default: 3)
  --pricing <file>        Your price table. Unknown models cost null
  --cmd-string <command>  argv for --agent cli, parsed without a shell
  --max-turns <n>         API agent tool turns (default: 8)
  --run-id <uuid>         Pin the run id
  --created-at <iso>      Pin the run timestamp
  --base-url <url>        API base URL for the selected agent
  --label <text>          Short label stored with the run

Upload reads EVALBENCH_UPLOAD_TOKEN and EVALBENCH_UPLOAD_ENDPOINT from the
environment. The token is not accepted as a flag.

Local sandbox warning: --sandbox local executes agent commands and hidden
tests on this machine. It is not an isolation boundary.
`;

function flag(
  values: Record<string, string | boolean | string[] | undefined>,
  name: string,
): string | undefined {
  const value = values[name];
  return typeof value === "string" ? value : undefined;
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

async function loadPricing(file: string | undefined): Promise<PricingTable | null> {
  const path = file ?? process.env.EVALBENCH_PRICING_FILE;
  if (!path) return null;
  return pricingFileSchema.parse(JSON.parse(await readFile(path, "utf8")));
}

function buildAgent(options: {
  agent: string;
  variant: string;
  model: string | null;
  baseUrl: string | undefined;
  command: string[] | null;
  maxTurns: number;
}): AgentAdapter {
  if (options.agent === "mock") {
    if (options.variant !== "reference" && options.variant !== "incomplete") {
      throw new Error("--variant must be reference or incomplete");
    }
    return createMockAgent(options.variant);
  }
  if (options.agent === "cli") {
    if (!options.command) throw new Error("--agent cli requires --cmd-string");
    return createCliAgent(options.command);
  }
  if (!options.model) throw new Error("--model is required for API agents");
  if (options.agent === "openai") {
    return createOpenAiAgent({
      apiKey: requiredEnv("OPENAI_API_KEY"),
      baseUrl: options.baseUrl ?? process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1",
      model: options.model,
      maxTurns: options.maxTurns,
    });
  }
  if (options.agent === "anthropic") {
    return createAnthropicAgent({
      apiKey: requiredEnv("ANTHROPIC_API_KEY"),
      baseUrl: options.baseUrl ?? process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com",
      model: options.model,
      maxTurns: options.maxTurns,
    });
  }
  throw new Error(`unknown agent ${options.agent}`);
}

function buildJudge(options: {
  judge: string;
  model: string | null;
  baseUrl: string | undefined;
  samples: number;
}): Judge | null {
  if (options.judge === "none") return null;
  if (options.judge === "mock") return createMockJudge();
  if (!options.model) throw new Error("--model is required for an API judge");
  if (options.judge === "openai") {
    return createOpenAiJudge({
      apiKey: requiredEnv("OPENAI_API_KEY"),
      baseUrl: options.baseUrl ?? process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1",
      model: options.model,
      samples: options.samples,
    });
  }
  if (options.judge === "anthropic") {
    return createAnthropicJudge({
      apiKey: requiredEnv("ANTHROPIC_API_KEY"),
      baseUrl: options.baseUrl ?? process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com",
      model: options.model,
      samples: options.samples,
    });
  }
  throw new Error(`unknown judge ${options.judge}`);
}

async function runCommand(argv: string[]): Promise<void> {
  if (argv.includes("--token"))
    throw new Error("pass the upload token with EVALBENCH_UPLOAD_TOKEN, not a flag");
  const { values } = parseArgs({
    args: argv,
    options: {
      tasks: { type: "string", default: "tasks" },
      task: { type: "string", multiple: true },
      agent: { type: "string", default: "mock" },
      variant: { type: "string", default: "reference" },
      model: { type: "string" },
      sandbox: { type: "string", default: "docker" },
      "docker-image": { type: "string" },
      out: { type: "string" },
      judge: { type: "string" },
      "judge-samples": { type: "string", default: "3" },
      pricing: { type: "string" },
      "cmd-string": { type: "string" },
      "max-turns": { type: "string", default: "8" },
      "run-id": { type: "string" },
      "created-at": { type: "string" },
      "base-url": { type: "string" },
      label: { type: "string" },
    },
    strict: true,
  });
  const agentName = flag(values, "agent") ?? "mock";
  const sandbox = flag(values, "sandbox") ?? "docker";
  if (sandbox !== "docker" && sandbox !== "local")
    throw new Error("--sandbox must be docker or local");
  if (sandbox === "local") {
    process.stderr.write(
      "warning: local sandbox is a working directory on this machine, not an isolation boundary.\n",
    );
  }
  const judgeName = flag(values, "judge") ?? (agentName === "mock" ? "mock" : "none");
  const samples = Number(flag(values, "judge-samples") ?? "3");
  if (!Number.isInteger(samples) || samples < 1 || samples > 7) {
    throw new Error("--judge-samples must be an integer from 1 to 7");
  }
  const maxTurns = Number(flag(values, "max-turns") ?? "8");
  if (!Number.isInteger(maxTurns) || maxTurns < 1 || maxTurns > 30) {
    throw new Error("--max-turns must be an integer from 1 to 30");
  }
  const command = flag(values, "cmd-string");
  const payload = await runSuite({
    tasksRoot: flag(values, "tasks") ?? "tasks",
    only: values.task,
    sandbox,
    dockerImage: flag(values, "docker-image"),
    agent: buildAgent({
      agent: agentName,
      variant: flag(values, "variant") ?? "reference",
      model: flag(values, "model") ?? null,
      baseUrl: flag(values, "base-url"),
      command: command ? tokenizeCommand(command) : null,
      maxTurns,
    }),
    judge: buildJudge({
      judge: judgeName,
      model: flag(values, "model") ?? null,
      baseUrl: flag(values, "base-url"),
      samples,
    }),
    pricing: await loadPricing(flag(values, "pricing")),
    runId: flag(values, "run-id") ?? crypto.randomUUID(),
    createdAt: flag(values, "created-at") ?? new Date().toISOString(),
    label: flag(values, "label") ?? null,
  });
  const lines = payload.results.map((result) => JSON.stringify({ run: payload.run, result }));
  const text = `${lines.join("\n")}\n`;
  const out = flag(values, "out");
  if (out) {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(out, text);
    process.stderr.write(`wrote ${payload.results.length} results to ${out}\n`);
  } else {
    process.stdout.write(text);
  }
  const errorAttempts = payload.results.filter((result) => result.error !== null).length;
  if (errorAttempts > 0) {
    process.stderr.write(
      `${errorAttempts} of ${payload.results.length} task attempts reported errors; scores use recorded test cases, not proof of full completion. See result.error in JSONL.\n`,
    );
  }
}

async function uploadCommand(argv: string[]): Promise<void> {
  if (argv.includes("--token"))
    throw new Error("pass the upload token with EVALBENCH_UPLOAD_TOKEN, not a flag");
  const { values, positionals } = parseArgs({
    args: argv,
    options: { endpoint: { type: "string" } },
    allowPositionals: true,
    strict: true,
  });
  const file = positionals[0];
  if (!file) throw new Error("usage: evalbench upload <results.jsonl>");
  const payload = parseJsonl(await readFile(file, "utf8"));
  const token = requiredEnv("EVALBENCH_UPLOAD_TOKEN");
  const endpoint = flag(values, "endpoint") ?? requiredEnv("EVALBENCH_UPLOAD_ENDPOINT");
  const url = new URL("/api/runs", endpoint.endsWith("/") ? endpoint : `${endpoint}/`);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`upload failed (${response.status}): ${body.slice(0, 500)}`);
  }
  process.stdout.write(`${body}\n`);
}

export async function main(argv = process.argv.slice(2)): Promise<void> {
  const command = argv[0];
  if (!command || command === "--help" || command === "-h") {
    process.stdout.write(HELP);
    if (!command) process.exitCode = 1;
    return;
  }
  if (command === "run") {
    await runCommand(argv.slice(1));
    return;
  }
  if (command === "upload") {
    await uploadCommand(argv.slice(1));
    return;
  }
  throw new Error(`unknown command ${command}`);
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "evalbench failed";
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}
