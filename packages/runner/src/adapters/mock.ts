import { overlayDirectory } from "../files.js";
import type { AgentAdapter, AgentContext, AgentRunResult } from "./types.js";

export function createMockAgent(variant: "reference" | "incomplete"): AgentAdapter {
  return {
    id: "mock",
    isMock: true,
    model: null,
    variant,
    async run(context: AgentContext): Promise<AgentRunResult> {
      const source =
        variant === "incomplete" && context.incompleteDir
          ? context.incompleteDir
          : context.referenceDir;
      await overlayDirectory(source, context.sandbox);
      return {
        summary:
          variant === "incomplete"
            ? "Applied the incomplete prepared solution where one exists, otherwise the reference solution."
            : "Applied the reference solution.",
        model: null,
        inputTokens: 0,
        outputTokens: 0,
        incompleteUsage: false,
      };
    },
  };
}
