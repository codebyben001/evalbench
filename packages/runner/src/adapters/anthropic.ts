import { joinUrl, readJsonResponse } from "../http.js";
import { redact } from "../redact.js";
import { AGENT_SYSTEM, executeTool } from "./tools.js";
import type { AgentAdapter, AgentContext, AgentRunResult } from "./types.js";

type ContentBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: "tool_result"; tool_use_id: string; content: string };

type Message = { role: "user" | "assistant"; content: string | ContentBlock[] };

const TOOLS = [
  {
    name: "list_files",
    description: "List workspace files. Optional dir prefix.",
    input_schema: {
      type: "object",
      properties: { dir: { type: "string" } },
      additionalProperties: false,
    },
  },
  {
    name: "read_file",
    description: "Read a workspace-relative text file.",
    input_schema: {
      type: "object",
      properties: { path: { type: "string" } },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "write_file",
    description: "Write a workspace-relative text file.",
    input_schema: {
      type: "object",
      properties: { path: { type: "string" }, content: { type: "string" } },
      required: ["path", "content"],
      additionalProperties: false,
    },
  },
  {
    name: "finish",
    description: "Stop after the solution is written.",
    input_schema: {
      type: "object",
      properties: { summary: { type: "string" } },
      additionalProperties: false,
    },
  },
];

export function createAnthropicAgent(options: {
  apiKey: string;
  baseUrl: string;
  model: string;
  maxTurns: number;
  fetchImpl?: typeof fetch;
}): AgentAdapter {
  const endpoint = joinUrl(options.baseUrl, "v1/messages");
  const fetchImpl = options.fetchImpl ?? fetch;
  return {
    id: "anthropic",
    isMock: false,
    model: options.model,
    variant: null,
    async run(context: AgentContext): Promise<AgentRunResult> {
      const messages: Message[] = [{ role: "user", content: context.task.instruction }];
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
            "x-api-key": options.apiKey,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: options.model,
            max_tokens: 4_096,
            system: AGENT_SYSTEM,
            tools: TOOLS,
            messages,
          }),
        });
        const payload = (await readJsonResponse(response, [options.apiKey], redact)) as {
          content?: { type?: string; text?: string; id?: string; name?: string; input?: unknown }[];
          usage?: { input_tokens?: number; output_tokens?: number };
        };
        if (typeof payload.usage?.input_tokens === "number")
          inputTokens += payload.usage.input_tokens;
        else incompleteUsage = true;
        if (typeof payload.usage?.output_tokens === "number")
          outputTokens += payload.usage.output_tokens;
        else incompleteUsage = true;
        const blocks = payload.content ?? [];
        const assistant: ContentBlock[] = [];
        const toolUses: { id: string; name: string; input: unknown }[] = [];
        for (const block of blocks) {
          if (block.type === "text" && typeof block.text === "string") {
            assistant.push({ type: "text", text: block.text });
          } else if (
            block.type === "tool_use" &&
            typeof block.name === "string" &&
            typeof block.id === "string"
          ) {
            assistant.push({
              type: "tool_use",
              id: block.id,
              name: block.name,
              input: block.input ?? {},
            });
            toolUses.push({ id: block.id, name: block.name, input: block.input ?? {} });
          }
        }
        if (assistant.length === 0) throw new Error("anthropic response had no content");
        messages.push({ role: "assistant", content: assistant });
        if (toolUses.length === 0) {
          if (!nudged) {
            nudged = true;
            messages.push({
              role: "user",
              content: "Use the tools to edit the workspace, then call finish.",
            });
            continue;
          }
          summary = assistant
            .filter((block): block is { type: "text"; text: string } => block.type === "text")
            .map((block) => block.text)
            .join("\n");
          break;
        }
        const results: ContentBlock[] = [];
        let finished = false;
        for (const call of toolUses) {
          try {
            const result = await executeTool(context.sandbox, call.name, call.input);
            if (result.finish !== undefined) {
              summary = result.finish;
              finished = true;
            }
            results.push({ type: "tool_result", tool_use_id: call.id, content: result.output });
          } catch (error) {
            const text = error instanceof Error ? error.message : "tool failed";
            results.push({ type: "tool_result", tool_use_id: call.id, content: `error: ${text}` });
          }
        }
        messages.push({ role: "user", content: results });
        if (finished) {
          return { summary, model: options.model, inputTokens, outputTokens, incompleteUsage };
        }
      }
      return { summary, model: options.model, inputTokens, outputTokens, incompleteUsage };
    },
  };
}
