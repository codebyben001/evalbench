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
