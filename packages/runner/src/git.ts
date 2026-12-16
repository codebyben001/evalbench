import { runProcess, sandboxEnv } from "./sandbox/exec.js";
import type { ExecResult } from "./sandbox/types.js";

const GIT_ARGS = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "commit.gpgsign=false",
  "-c",
  "user.email=evalbench@localhost",
  "-c",
  "user.name=evalbench",
];

function gitEnv(): NodeJS.ProcessEnv {
  return sandboxEnv({
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_PAGER: "cat",
    GIT_TERMINAL_PROMPT: "0",
  });
}

export function git(cwd: string, args: readonly string[]): Promise<ExecResult> {
  return runProcess(["git", ...GIT_ARGS, ...args], { cwd, timeoutMs: 30_000, env: gitEnv() });
}

export async function snapshotWorkspace(cwd: string): Promise<void> {
  const init = await git(cwd, ["init", "-b", "main"]);
  if (init.exitCode !== 0) throw new Error(`git init failed: ${init.stderr}`);
  const add = await git(cwd, ["add", "-A"]);
  if (add.exitCode !== 0) throw new Error(`git add failed: ${add.stderr}`);
  const commit = await git(cwd, ["commit", "-m", "fixture", "--quiet"]);
  if (commit.exitCode !== 0)
    throw new Error(`git commit failed: ${commit.stderr || commit.stdout}`);
}

export async function workspaceDiff(cwd: string): Promise<{ numstat: string; patch: string }> {
  const add = await git(cwd, ["add", "-A"]);
  if (add.exitCode !== 0) throw new Error(`git add failed: ${add.stderr}`);
  const numstat = await git(cwd, ["diff", "--cached", "--numstat"]);
  const patch = await git(cwd, ["diff", "--cached", "--no-color", "--no-ext-diff"]);
  if (numstat.exitCode !== 0 || patch.exitCode !== 0) {
    throw new Error(`git diff failed: ${numstat.stderr || patch.stderr}`);
  }
  return { numstat: numstat.stdout, patch: patch.stdout };
}
