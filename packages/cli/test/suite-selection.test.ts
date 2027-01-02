import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseJsonl } from "@evalbench/core";
import { loadSuite } from "@evalbench/runner";
import { main } from "../src/main.js";

const tasksRoot = path.resolve("tasks");
const temporary: string[] = [];
async function scratch(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "evalbench-selection-"));
  temporary.push(dir);
  return dir;
}
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const runArgs = [
  "run",
  "--sandbox",
  "local",
  "--agent",
  "mock",
  "--run-id",
  "11111111-1111-4111-8111-111111111111",
  "--created-at",
  "2026-12-16T00:00:00.000Z",
];

async function duplicateSuite(): Promise<string> {
  const dir = await scratch();
  await cp(path.join(tasksRoot, "paginate"), path.join(dir, "paginate"), { recursive: true });
  await writeFile(
    path.join(dir, "suite.json"),
    JSON.stringify({ id: "duplicate", title: "Duplicate tasks", tasks: ["paginate", "paginate"] }),
  );
  return dir;
}

describe("suite task identity admission", () => {
  it("refuses repeated CLI task flags before replacing existing JSONL evidence", async () => {
    const out = path.join(await scratch(), "existing.jsonl");
    await writeFile(out, "prior evidence\n");
    await expect(
      main([...runArgs, "--task", "paginate", "--task", "paginate", "--out", out]),
    ).rejects.toThrow(/duplicate task id.*paginate.*selection/);
    expect(await readFile(out, "utf8")).toBe("prior evidence\n");
  });

  it("refuses duplicate suite entries before creating JSONL evidence", async () => {
    const dir = await duplicateSuite();
    const out = path.join(dir, "result.jsonl");
    await expect(main([...runArgs, "--tasks", dir, "--out", out])).rejects.toThrow(
      /duplicate task id.*paginate.*suite duplicate/,
    );
    await expect(readFile(out)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("rejects malformed suite identity even when a subset selects one task", async () => {
    const dir = await duplicateSuite();
    await expect(loadSuite(dir, ["paginate"])).rejects.toThrow(
      /duplicate task id.*paginate.*suite duplicate/,
    );
  });

  it("writes valid distinct selections in requested order and accepts them at the JSONL gate", async () => {
    const out = path.join(await scratch(), "result.jsonl");
    await main([...runArgs, "--task", "json-pointer", "--task", "paginate", "--out", out]);
    const result = parseJsonl(await readFile(out, "utf8"));
    expect(result.results.map((entry) => [entry.taskId, entry.passed])).toEqual([
      ["json-pointer", true],
      ["paginate", true],
    ]);
  });
});
