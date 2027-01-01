import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { tokenizeCommand } from "../src/command.js";
import { git, snapshotWorkspace } from "../src/git.js";
import { joinUrl } from "../src/http.js";
import { redact } from "../src/redact.js";
import { assertDockerImage, dockerRunArgs } from "../src/sandbox/docker.js";
import { createLocalSandbox } from "../src/sandbox/local.js";
import { OUTPUT_CAP } from "../src/sandbox/types.js";
import { SandboxPathError, resolveInside } from "../src/sandbox/paths.js";
import { parseTap } from "../src/tap.js";

describe("workspace paths", () => {
  it("rejects traversal, absolute paths, and symlinks", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "evalbench-path-"));
    await mkdir(path.join(root, "src"));
    const outside = await mkdtemp(path.join(tmpdir(), "evalbench-out-"));
    await writeFile(path.join(outside, "secret"), "nope");
    await symlink(outside, path.join(root, "link"));
    await expect(resolveInside(root, "../secret")).rejects.toBeInstanceOf(SandboxPathError);
    await expect(resolveInside(root, "/etc/passwd")).rejects.toBeInstanceOf(SandboxPathError);
    await expect(resolveInside(root, "src/../../secret")).rejects.toBeInstanceOf(SandboxPathError);
    await expect(resolveInside(root, "link/secret")).rejects.toBeInstanceOf(SandboxPathError);
    await expect(resolveInside(root, "a\0b")).rejects.toBeInstanceOf(SandboxPathError);
    const created = await resolveInside(root, "src/new.js");
    expect(created.startsWith(root)).toBe(true);
  });
});

describe("local sandbox", () => {
  const sandboxes: { dispose(): Promise<void> }[] = [];
  afterEach(async () => {
    await Promise.all(sandboxes.splice(0).map((sandbox) => sandbox.dispose()));
  });

  it("does not pass host secrets into commands", async () => {
    process.env.OPENAI_API_KEY = "sk-test-secret-value";
    const sandbox = await createLocalSandbox();
    sandboxes.push(sandbox);
    const result = await sandbox.exec(
      ["node", "-e", "process.stdout.write(process.env.OPENAI_API_KEY ?? 'none')"],
      10_000,
    );
    expect(result.stdout).toBe("none");
    delete process.env.OPENAI_API_KEY;
  });

  it("refuses to write through a symlink", async () => {
    const sandbox = await createLocalSandbox();
    sandboxes.push(sandbox);
    const outside = await mkdtemp(path.join(tmpdir(), "evalbench-out-"));
    await symlink(outside, path.join(sandbox.workdir, "link"));
    await expect(sandbox.writeFile("link/pwn.js", "x")).rejects.toThrow(/symlink/);
    await expect(sandbox.readFile("link/secret")).rejects.toThrow(/symlink/);
  });
});

describe("command tokenizer", () => {
  it("keeps quoted text and rejects shell syntax", () => {
    expect(tokenizeCommand('node -e "console.log(1)"')).toEqual(["node", "-e", "console.log(1)"]);
    expect(() => tokenizeCommand("node; rm -rf /")).toThrow(/shell operator/);
    expect(() => tokenizeCommand("$(whoami)")).toThrow(/shell operator/);
    expect(() => tokenizeCommand("node `uname`")).toThrow(/shell operator/);
  });
});

describe("docker arguments", () => {
  it("drops privileges, the network, and a writable root", () => {
    const args = dockerRunArgs({
      name: "evalbench-abcdef1234",
      image: "node:22-bookworm-slim",
      hostWorkdir: "/tmp/evalbench-work",
      uid: 1000,
      gid: 1000,
    });
    expect(args).toContain("--network");
    expect(args).toContain("none");
    expect(args).toContain("--cap-drop");
    expect(args).toContain("ALL");
    expect(args).toContain("--read-only");
    expect(args).toContain("no-new-privileges:true");
    expect(args.at(-2)).toBe("sleep");
    expect(() => assertDockerImage("node:22;rm")).toThrow(/not allowed/);
    expect(() =>
      dockerRunArgs({
        name: "not-a-sandbox",
        image: "node:22-bookworm-slim",
        hostWorkdir: "/tmp/evalbench-work",
        uid: 1,
        gid: 1,
      }),
    ).toThrow(/container name/);
    expect(() =>
      dockerRunArgs({
        name: "evalbench-abcdef1234",
        image: "node:22-bookworm-slim",
        hostWorkdir: "/tmp/eval:bench",
        uid: 1,
        gid: 1,
      }),
    ).toThrow(/cannot contain/);
  });
});

describe("git hooks", () => {
  it("does not run a hook planted in the workspace", async () => {
    const sandbox = await createLocalSandbox();
    await sandbox.writeFile("src/a.js", "export const a = 1;\n");
    await snapshotWorkspace(sandbox.workdir);
    await sandbox.writeFile(".git/hooks/pre-commit", "#!/bin/sh\ntouch hook-ran\n");
    await sandbox.exec(["chmod", "+x", ".git/hooks/pre-commit"], 5_000);
    await sandbox.writeFile("src/a.js", "export const a = 2;\n");
    const commit = await git(sandbox.workdir, ["add", "-A"]);
    expect(commit.exitCode).toBe(0);
    const committed = await git(sandbox.workdir, ["commit", "-m", "change"]);
    expect(committed.exitCode).toBe(0);
    await expect(sandbox.readFile("hook-ran")).rejects.toThrow();
    await sandbox.dispose();
  });
});

describe("tap and redaction", () => {
  it("parses node:test tap", () => {
    const report = parseTap(`TAP version 13
ok 1 - adds
not ok 2 - fails
  ---
  error: |-
    1 !== 2
  ...
# pass 1
# fail 1
`);
    expect(
      report.cases.map((testCase) => [testCase.name, testCase.passed, testCase.error]),
    ).toEqual([
      ["adds", true, undefined],
      ["fails", false, "1 !== 2"],
    ]);
    expect(report.summary).toEqual({ pass: 1, fail: 1 });
  });

  it.each(["", "not TAP", "ok invalid - no valid test number"])(
    "does not invent a passing case from missing or malformed TAP (%s)",
    (output) => {
      expect(parseTap(output)).toEqual({ cases: [], summary: null });
    },
  );

  it.each([
    "ok 1 - case without summary",
    "ok 1 - case with malformed summary\n# pass 1\n# fail unknown",
    "ok 1 - case with no observed passes\n# pass 0\n# fail 0",
    "ok 1 - case with unreported failure\n# pass 1\n# fail 1",
  ])("holds incomplete TAP even if every parsed case was ok (%s)", (output) => {
    const report = parseTap(output);
    expect(report.cases.some((item) => !item.passed && /TAP summary/.test(item.error ?? ""))).toBe(
      true,
    );
  });

  const validPassingTap = [
    "TAP version 13",
    "# Subtest: one",
    "ok 1 - one",
    "  ---",
    "  duration_ms: 0.1",
    "  type: 'test'",
    "  ...",
    "1..1",
    "# tests 1",
    "# suites 0",
    "# pass 1",
    "# fail 0",
    "# cancelled 0",
    "# skipped 0",
    "# todo 0",
    "# duration_ms 1.2",
    "",
  ].join("\n");

  it("accepts a complete Node TAP footer and matching case/plan", () => {
    expect(parseTap(validPassingTap)).toEqual({
      cases: [{ name: "one", passed: true }],
      summary: { pass: 1, fail: 0 },
    });
  });

  it.each([
    ["missing TAP version", validPassingTap.replace("TAP version 13\n", "")],
    ["wrong TAP version", validPassingTap.replace("TAP version 13", "TAP version 12")],
    [
      "duplicated TAP version",
      validPassingTap.replace("TAP version 13", "TAP version 13\nTAP version 13"),
    ],
    [
      "nested duplicate TAP version",
      validPassingTap.replace("# Subtest: one", "    TAP version 13\n# Subtest: one"),
    ],
    ["root bailout", validPassingTap.replace("1..1", "Bail out! stopped\n1..1")],
    [
      "nested bailout",
      validPassingTap
        .replace(
          "# Subtest: one",
          "# Subtest: one\n    ok 1 - nested\n      ---\n      type: 'test'\n      ...\n    Bail out! stopped\n    1..1",
        )
        .replace("# tests 1", "# tests 2")
        .replace("# pass 1", "# pass 2"),
    ],
    [
      "two root cases but one pass",
      validPassingTap.replace("1..1", "ok 2 - two\n  ---\n  type: 'test'\n  ...\n1..2"),
    ],
    ["duplicate failed count", validPassingTap.replace("# fail 0", "# fail 1\n# fail 0")],
    ["malformed skipped", validPassingTap.replace("# skipped 0", "# skipped ???")],
    ["absent skipped and todo", validPassingTap.replace("# skipped 0\n# todo 0\n", "")],
    ["missing cancelled", validPassingTap.replace("# cancelled 0\n", "")],
    [
      "plan and total exceed root records",
      validPassingTap.replace("1..1", "1..2").replace("# tests 1", "# tests 2"),
    ],
    [
      "valid fail followed by malformed fail",
      validPassingTap.replace("# fail 0", "# fail 0\n# fail unknown"),
    ],
    ["missing duration", validPassingTap.replace("# duration_ms 1.2\n", "")],
    ["non-sequential root id", validPassingTap.replace("ok 1 - one", "ok 2 - one")],
    ["forged suite counter", validPassingTap.replace("# suites 0", "# suites 1")],
    ["truncated final duration line", validPassingTap.trimEnd()],
    [
      "nested row without nested plan",
      validPassingTap
        .replace(
          "# Subtest: one",
          "# Subtest: one\n    ok 1 - nested\n      ---\n      type: 'test'\n      ...",
        )
        .replace("# tests 1", "# tests 2")
        .replace("# pass 1", "# pass 2"),
    ],
  ] as const)("does not pass contradictory Node TAP (%s)", (_label, output) => {
    const report = parseTap(output);
    expect(report.cases.some((item) => !item.passed && /TAP summary/.test(item.error ?? ""))).toBe(
      true,
    );
  });

  it("preserves already-failed case scores when a report contains a bailout", () => {
    const report = parseTap(
      "not ok 1 - failed\n  ---\n  error: assertion failed\n  ...\nBail out! stopped\n# pass 0\n# fail 1\n",
    );
    expect(report.cases).toEqual([{ name: "failed", passed: false, error: "assertion failed" }]);
  });

  it("observes the actual stdout cap and absence of an authoritative footer", async () => {
    const sandbox = await createLocalSandbox();
    try {
      await sandbox.writeFile(
        "noisy.test.mjs",
        "import { test } from 'node:test';\ntest('executed', () => {});\ntest('noisy', async () => { await new Promise(resolve => setTimeout(resolve, 200)); console.log('x'.repeat(70_000)); });\n",
      );
      const result = await sandbox.exec(
        ["node", "--test", "--test-reporter=tap", "noisy.test.mjs"],
        10_000,
      );
      expect(OUTPUT_CAP).toBe(64_000);
      expect(result.stdout.length).toBe(OUTPUT_CAP);
      expect(result.truncated).toBe(true);
      expect(result.exitCode).not.toBe(0);
      expect(result.stdout).not.toContain("# duration_ms ");
      const cases = parseTap(result.stdout).cases;
      expect(cases).toHaveLength(2);
      expect(cases[0]).toEqual({ name: "executed", passed: true });
      expect(cases[1]).toMatchObject({
        name: "hidden test completion",
        passed: false,
      });
      expect(cases[1]?.error).toMatch(/TAP summary/);
    } finally {
      await sandbox.dispose();
    }
  });

  it("strips secrets from adapter errors", () => {
    expect(redact("failed key sk-live-secret-value", ["sk-live-secret-value"])).toBe(
      "failed key [redacted]",
    );
  });

  it("joins a versioned base url without dropping the prefix", () => {
    expect(joinUrl("https://api.openai.com/v1", "chat/completions").href).toBe(
      "https://api.openai.com/v1/chat/completions",
    );
    expect(() => joinUrl("file:///tmp/x", "a")).toThrow(/http/);
    expect(() => joinUrl("https://user:pass@example.com/v1", "a")).toThrow(/credentials/);
  });
});
