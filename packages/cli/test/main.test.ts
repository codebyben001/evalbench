import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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

  it.each([
    ["skip only", "test('not executed', { skip: true }, () => assert.fail('would fail'));", 0, 1],
    ["todo only", "test('not complete', { todo: true }, () => {});", 0, 1],
    [
      "nested skip",
      "test('parent', async (t) => { await t.test('nested', { skip: true }, () => assert.fail('would fail')); });",
      1,
      1,
    ],
    [
      "nested todo",
      "test('parent', async (t) => { await t.test('nested', { todo: true }, () => {}); });",
      1,
      1,
    ],
    [
      "nested assertion failure",
      "test('parent', async (t) => { await t.test('nested', () => assert.fail('actual failure')); });",
      0,
      1,
    ],
    [
      "nested executed success",
      "test('parent', async (t) => { await t.test('nested', () => assert.equal(1,1)); });",
      1,
      0,
    ],
    [
      "nested describe suites",
      "test('one', () => {}); const { describe, it } = await import('node:test'); describe('suite', () => { it('inner', () => {}); describe('inner suite', () => { it('deeper', () => {}); }); }); test('parent', async (t) => { await t.test('child', () => {}); });",
      3,
      0,
    ],
    [
      "diagnostic counter-like stdout",
      "test('logs', () => { console.log('pass 0'); console.log('fail unknown'); console.log('skipped 9'); });",
      1,
      0,
    ],
    [
      "diagnostic bailout and header-like stdout",
      "test('root diagnostic', () => { console.log('Bail out! harmless diagnostic'); console.log('TAP version 99'); }); test('parent', async (t) => { await t.test('nested diagnostic', () => console.log('Bail out! harmless nested diagnostic')); });",
      2,
      0,
    ],
    [
      "mixed",
      "test('executed', () => {}); test('not executed', { skip: 'later' }, () => assert.fail('would fail'));",
      1,
      1,
    ],
    [
      "escaped literal labels",
      "test('literal # SKIP', () => {}); test('literal # TODO', () => {});",
      2,
      0,
    ],
  ] as const)(
    "grades hidden test completion honestly (%s)",
    async (_label, body, passed, failed) => {
      const dir = await mkdtemp(path.join(tmpdir(), "evalbench-completion-"));
      try {
        const suite = path.join(dir, "suite");
        await mkdir(suite);
        await writeFile(
          path.join(suite, "suite.json"),
          JSON.stringify({
            id: "synthetic",
            title: "Synthetic completion controls",
            tasks: ["paginate"],
          }),
        );
        await cp(path.resolve("tasks/paginate"), path.join(suite, "paginate"), { recursive: true });
        await writeFile(
          path.join(suite, "paginate", "hidden", "hidden.test.js"),
          "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\n" +
            body +
            "\n",
        );
        const out = path.join(dir, "out.jsonl");
        await main([
          "run",
          "--tasks",
          suite,
          "--sandbox",
          "local",
          "--agent",
          "mock",
          "--judge",
          "none",
          "--out",
          out,
        ]);
        const payload = parseJsonl(await readFile(out, "utf8"));
        const result = payload.results[0];
        expect(result).toMatchObject({
          passed: failed === 0,
          testsPassed: passed,
          testsFailed: failed,
          testsTotal: passed + failed,
          composite: passed / (passed + failed),
          passRate: passed / (passed + failed),
          compositeBasis: "tests-only",
        });
        if (failed > 0 && _label !== "nested assertion failure") {
          expect(
            result?.cases.some((item) => !item.passed && /skip|todo/i.test(item.error ?? "")),
          ).toBe(true);
        }
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );

  it("does not pass a mock grading run whose actual TAP stdout exceeds the sandbox cap", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "evalbench-truncated-"));
    try {
      const suite = path.join(dir, "suite");
      await mkdir(suite);
      await writeFile(
        path.join(suite, "suite.json"),
        JSON.stringify({
          id: "synthetic",
          title: "Synthetic truncation controls",
          tasks: ["paginate"],
        }),
      );
      await cp(path.resolve("tasks/paginate"), path.join(suite, "paginate"), { recursive: true });
      await writeFile(
        path.join(suite, "paginate", "hidden", "hidden.test.js"),
        "import { test } from 'node:test';\ntest('executed', () => {});\ntest('noisy', async () => { await new Promise(resolve => setTimeout(resolve, 100)); console.log('x'.repeat(70_000)); });\n",
      );
      const out = path.join(dir, "out.jsonl");
      await main([
        "run",
        "--tasks",
        suite,
        "--sandbox",
        "local",
        "--agent",
        "mock",
        "--judge",
        "none",
        "--out",
        out,
      ]);
      const payload = parseJsonl(await readFile(out, "utf8"));
      const result = payload.results[0];
      expect(result).toMatchObject({
        passed: false,
        testsPassed: 1,
        testsFailed: 1,
        composite: 0.5,
      });
      expect(result?.cases).toHaveLength(2);
      expect(result?.cases[0]).toEqual({ name: "executed", passed: true });
      expect(result?.cases[1]).toMatchObject({
        name: "hidden test completion",
        passed: false,
      });
      expect(result?.cases[1]?.error).toMatch(/TAP summary/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
