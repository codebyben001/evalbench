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
  it("reports truncated and timed-out mixed attempts without changing recorded-case scores or JSONL", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "evalbench-mixed-output-"));
    const suite = path.join(dir, "suite");
    const cases = [
      { id: "pass", body: "test('ok',()=>{});", counts: [1, 1], error: null },
      {
        id: "fail",
        body: "test('bad',()=>assert.fail('synthetic failure'));",
        counts: [0, 1],
        error: null,
      },
      {
        id: "partial-cap",
        body: "test('ok',()=>{});test('bad',()=>assert.fail('synthetic failure'));test('noisy',async()=>{await new Promise(r=>setTimeout(r,100));console.log('x'.repeat(70000));await new Promise(r=>setTimeout(r,12000));});test('later',()=>{});",
        counts: [1, 2],
        error: /hidden test output truncated/,
      },
      {
        id: "partial-timeout",
        body: "test('ok',()=>{});test('bad',()=>assert.fail('synthetic failure'));test('hang',async()=>{await new Promise(r=>setTimeout(r,5000));});test('later',()=>{});",
        counts: [1, 2],
        error: /hidden tests timed out/,
      },
      {
        id: "agent-error",
        body: "test('ok',()=>{});",
        counts: [1, 1],
        error: /cli agent exited 1/,
      },
      {
        id: "multi-error",
        body: "test('ok',()=>{});test('bad',()=>assert.fail('synthetic failure'));test('noisy',async()=>{await new Promise(r=>setTimeout(r,100));console.log('x'.repeat(70000));await new Promise(r=>setTimeout(r,12000));});test('later',()=>{});",
        counts: [1, 2],
        error: /cli agent exited 1.*hidden test output truncated/,
      },
    ] as const;
    try {
      await mkdir(suite);
      await writeFile(
        path.join(suite, "suite.json"),
        JSON.stringify({
          id: "synthetic-mixed",
          title: "Synthetic mixed attempts",
          tasks: cases.map((row) => row.id),
        }),
      );
      for (const row of cases) {
        const task = path.join(suite, row.id);
        for (const part of ["fixture", "reference", "hidden"]) {
          await mkdir(path.join(task, part), { recursive: true });
        }
        await writeFile(
          path.join(task, "task.json"),
          JSON.stringify({
            id: row.id,
            title: row.id,
            instruction: "Synthetic local fixture only.",
            language: "javascript",
            timeoutMs: 1000,
            scoreTimeoutMs: row.id === "partial-timeout" ? 1000 : 8000,
            weights: { tests: 1, rubric: 0 },
            rubric: [{ id: "correctness", weight: 1, prompt: "Synthetic criterion" }],
          }),
        );
        await writeFile(path.join(task, "fixture", "package.json"), '{"type":"module"}');
        await writeFile(
          path.join(task, "fixture", "agent.mjs"),
          row.id.endsWith("error") ? "process.exitCode=1;" : "process.exitCode=0;",
        );
        await writeFile(path.join(task, "reference", "placeholder.txt"), "synthetic");
        await writeFile(
          path.join(task, "hidden", "hidden.test.js"),
          "import {test} from 'node:test';\nimport assert from 'node:assert/strict';\n" +
            row.body +
            "\n",
        );
      }
      let stdout = "",
        stderr = "";
      const out = process.stdout.write.bind(process.stdout),
        err = process.stderr.write.bind(process.stderr);
      process.stdout.write = (chunk: string | Uint8Array) => {
        stdout += String(chunk);
        return true;
      };
      process.stderr.write = (chunk: string | Uint8Array) => {
        stderr += String(chunk);
        return true;
      };
      try {
        await main([
          "run",
          "--tasks",
          suite,
          "--sandbox",
          "local",
          "--agent",
          "cli",
          "--cmd-string",
          "node agent.mjs",
          "--judge",
          "none",
        ]);
      } finally {
        process.stdout.write = out;
        process.stderr.write = err;
      }
      const payload = parseJsonl(stdout);
      expect(payload.results).toHaveLength(cases.length);
      expect(process.exitCode).toBeUndefined();
      for (const [index, row] of cases.entries()) {
        const result = payload.results[index];
        const [passed, total] = row.counts;
        expect(result).toMatchObject({
          taskId: row.id,
          testsPassed: passed,
          testsTotal: total,
          passRate: passed / total,
          composite: passed / total,
          passed: passed === total,
          compositeBasis: "tests-only",
        });
        if (row.error === null) expect(result?.error).toBeNull();
        else expect(result?.error ?? "").toMatch(row.error);
      }
      expect(stderr).toMatch(
        /4 of 6 task attempts reported errors; scores use recorded test cases/,
      );
      expect(stderr.match(/task attempts reported errors/g)).toHaveLength(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
