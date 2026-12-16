import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseJsonl } from "@evalbench/core";
import { afterEach, describe, expect, it } from "vitest";
import { main } from "../src/main.js";

afterEach(() => {
  process.exitCode = undefined;
});

describe("cli", () => {
  it("prints help and rejects a token flag", async () => {
    let help = "";
    const write = process.stdout.write.bind(process.stdout);
    process.stdout.write = (chunk: string | Uint8Array) => {
      help += String(chunk);
      return true;
    };
    try {
      await main(["--help"]);
    } finally {
      process.stdout.write = write;
    }
    expect(help).toContain("evalbench");
    expect(help).toContain("not an isolation boundary");
    await expect(main(["upload", "--token", "secret"])).rejects.toThrow("EVALBENCH_UPLOAD_TOKEN");
    await expect(main(["run", "--agent", "openai"])).rejects.toThrow("--model is required");
  });

  it("writes one mock task as jsonl", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "evalbench-cli-"));
    const out = path.join(dir, "out.jsonl");
    try {
      await main([
        "run",
        "--sandbox",
        "local",
        "--agent",
        "mock",
        "--task",
        "paginate",
        "--out",
        out,
        "--run-id",
        "33333333-3333-4333-8333-333333333333",
        "--created-at",
        "2026-12-16T00:00:00.000Z",
      ]);
      const payload = parseJsonl(await readFile(out, "utf8"));
      expect(payload.run.isMock).toBe(true);
      expect(payload.run.agent).toBe("mock");
      expect(payload.results).toHaveLength(1);
      expect(payload.results[0]?.taskId).toBe("paginate");
      expect(payload.results[0]?.passed).toBe(true);
      expect(payload.results[0]?.diff.patch).not.toContain("test/hidden/");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
