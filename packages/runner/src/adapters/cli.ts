import type { AgentAdapter, AgentContext, AgentRunResult } from "./types.js";

export function createCliAgent(argv: readonly string[]): AgentAdapter {
  if (argv.length === 0) throw new Error("cli agent needs a command");
  return {
    id: "cli",
    isMock: false,
    model: null,
    variant: null,
    async run(context: AgentContext): Promise<AgentRunResult> {
      const result = await context.sandbox.exec(argv, context.task.timeoutMs);
      if (result.timedOut) throw new Error("cli agent timed out");
      if (result.exitCode !== 0) {
        throw new Error(`cli agent exited ${result.exitCode}: ${result.stderr.slice(0, 500)}`);
      }
      return {
        summary: result.stdout.slice(0, 500),
        model: null,
        inputTokens: 0,
        outputTokens: 0,
        incompleteUsage: true,
      };
    },
  };
}
