import { joinUrl, readJsonResponse } from "../http.js";
import { redact } from "../redact.js";
import { AGENT_SYSTEM, executeTool } from "./tools.js";
import type { AgentAdapter, AgentContext, AgentRunResult } from "./types.js";

type ApiToolCall = {
  id?: string;
  function?: { name?: string; arguments?: string };
};

type ChatMessage = {
  role: string;
  content: string | null;
  tool_calls?: {
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }[];
  tool_call_id?: string;
};

function normalizeCalls(message: { tool_calls?: ApiToolCall[] } | undefined): {
  id: string;
  name: string;
  arguments: string;
}[] {
  return (message?.tool_calls ?? []).map((call, index) => ({
    id: typeof call.id === "string" && call.id.length > 0 ? call.id : `call-${index}`,
    name: call.function?.name ?? "",
    arguments: call.function?.arguments ?? "",
  }));
}

const TOOLS = [
  {
    type: "function",
    function: {
      name: "list_files",
      description: "List workspace files. Optional dir prefix.",
      parameters: {
        type: "object",
        properties: { dir: { type: "string" } },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Read a workspace-relative text file.",
      parameters: {
        type: "object",
        properties: { path: { type: "string" } },
        required: ["path"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description: "Write a workspace-relative text file.",
      parameters: {
        type: "object",
        properties: { path: { type: "string" }, content: { type: "string" } },
        required: ["path", "content"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "finish",
      description: "Stop after the solution is written.",
      parameters: {
        type: "object",
        properties: { summary: { type: "string" } },
        additionalProperties: false,
      },
    },
  },
];

export function createOpenAiAgent(options: {
  apiKey: string;
  baseUrl: string;
  model: string;
  maxTurns: number;
  fetchImpl?: typeof fetch;
}): AgentAdapter {
  const endpoint = joinUrl(options.baseUrl, "chat/completions");
  const fetchImpl = options.fetchImpl ?? fetch;
  return {
    id: "openai",
    isMock: false,
    model: options.model,
    variant: null,
    async run(context: AgentContext): Promise<AgentRunResult> {
      const messages: ChatMessage[] = [
        { role: "system", content: AGENT_SYSTEM },
        { role: "user", content: context.task.instruction },
      ];
      let inputTokens = 0;
      let outputTokens = 0;
      let incompleteUsage = false;
      let summary = "";
      let nudged = false;
      for (let turn = 0; turn < options.maxTurns; turn += 1) {
        if (context.signal.aborted) throw new Error("agent timed out");
        const response = await fetchImpl(endpoint, {
          method: "POST",
          signal: context.signal,
          headers: {
            authorization: `Bearer ${options.apiKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: options.model,
            messages,
            tools: TOOLS,
            temperature: 0,
          }),
        });
        const payload = (await readJsonResponse(response, [options.apiKey], redact)) as {
          choices?: { message?: { content?: string | null; tool_calls?: ApiToolCall[] } }[];
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };
        if (typeof payload.usage?.prompt_tokens === "number")
          inputTokens += payload.usage.prompt_tokens;
        else incompleteUsage = true;
        if (typeof payload.usage?.completion_tokens === "number") {
          outputTokens += payload.usage.completion_tokens;
        } else incompleteUsage = true;
        const message = payload.choices?.[0]?.message;
        if (!message) throw new Error("openai response had no message");
        const calls = normalizeCalls(message);
        messages.push({
          role: "assistant",
          content: message.content ?? null,
          ...(calls.length > 0
            ? {
                tool_calls: calls.map((call) => ({
                  id: call.id,
                  type: "function" as const,
                  function: { name: call.name, arguments: call.arguments },
                })),
              }
            : {}),
        });
        if (calls.length === 0) {
          if (!nudged) {
            nudged = true;
            messages.push({
              role: "user",
              content: "Use the tools to edit the workspace, then call finish.",
            });
            continue;
          }
          summary = message.content ?? "";
          break;
        }
        for (const call of calls) {
          let parsed: unknown;
          try {
            parsed = call.arguments ? (JSON.parse(call.arguments) as unknown) : {};
          } catch {
            messages.push({
              role: "tool",
              tool_call_id: call.id,
              content: "error: arguments were not json",
            });
            continue;
          }
          try {
            const result = await executeTool(context.sandbox, call.name, parsed);
            if (result.finish !== undefined) summary = result.finish;
            messages.push({ role: "tool", tool_call_id: call.id, content: result.output });
            if (result.finish !== undefined) {
              return { summary, model: options.model, inputTokens, outputTokens, incompleteUsage };
            }
          } catch (error) {
            const text = error instanceof Error ? error.message : "tool failed";
            messages.push({ role: "tool", tool_call_id: call.id, content: `error: ${text}` });
          }
        }
      }
      return { summary, model: options.model, inputTokens, outputTokens, incompleteUsage };
    },
  };
}
