import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const dashboardRoot = path.resolve(import.meta.dirname, "dashboard");

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(dashboardRoot, "migrations"));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: path.join(dashboardRoot, "wrangler.jsonc") },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            UPLOAD_TOKEN: "test-upload-token",
            UPLOAD_LIMIT_PER_HOUR: "3",
            UPLOAD_GLOBAL_PER_HOUR: "120",
          },
        },
      }),
    ],
    test: {
      include: ["dashboard/test/**/*.test.ts"],
      testTimeout: 30_000,
    },
  };
});
