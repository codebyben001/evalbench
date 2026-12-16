import type { Task } from "@evalbench/core";
import type { Sandbox } from "../sandbox/types.js";

export type AgentKind = "mock" | "openai" | "anthropic" | "cli";

export type AgentContext = {
  task: Task;
  sandbox: Sandbox;
  referenceDir: string;
  incompleteDir: string | null;
  signal: AbortSignal;
};

export type AgentRunResult = {
  summary: string;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  incompleteUsage: boolean;
};

export interface AgentAdapter {
  readonly id: AgentKind;
  readonly isMock: boolean;
  readonly model: string | null;
  readonly variant: string | null;
  run(context: AgentContext): Promise<AgentRunResult>;
}
