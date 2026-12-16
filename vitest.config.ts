import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/**/*.test.ts"],
    environment: "node",
    testTimeout: 60_000,
    hookTimeout: 60_000,
    coverage: {
      provider: "v8",
      include: [
        "packages/core/src/**/*.ts",
        "packages/runner/src/**/*.ts",
        "packages/cli/src/**/*.ts",
      ],
      thresholds: {
        lines: 75,
        functions: 70,
        statements: 75,
        branches: 65,
      },
    },
  },
});
