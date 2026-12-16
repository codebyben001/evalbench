import { spawn } from "node:child_process";
import { OUTPUT_CAP, type ExecResult } from "./types.js";

export function sandboxEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: process.env.HOME ?? "/tmp",
    TMPDIR: "/tmp",
    LANG: "C.UTF-8",
    NODE_NO_WARNINGS: "1",
  };
  for (const [key, value] of Object.entries(extra)) {
    if (!/^[A-Z_][A-Z0-9_]*$/.test(key)) throw new Error(`refusing environment name ${key}`);
    env[key] = value;
  }
  return env;
}

function cap(text: string): { text: string; truncated: boolean } {
  if (text.length <= OUTPUT_CAP) return { text, truncated: false };
  return { text: `${text.slice(0, OUTPUT_CAP)}\n[truncated]`, truncated: true };
}

export function runProcess(
  argv: readonly string[],
  options: {
    cwd: string;
    timeoutMs: number;
    env?: NodeJS.ProcessEnv;
  },
): Promise<ExecResult> {
  const command = argv[0];
  if (!command) return Promise.reject(new Error("empty command"));
  if (command.includes("\0")) return Promise.reject(new Error("command contains a null byte"));
  return new Promise((resolve) => {
    const child = spawn(command, argv.slice(1), {
      cwd: options.cwd,
      env: options.env ?? sandboxEnv(),
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    let stdout = "";
    let stderr = "";
    let truncated = false;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
      }
    }, options.timeoutMs);
    const stdoutStream = child.stdout;
    const stderrStream = child.stderr;
    stdoutStream.setEncoding("utf8");
    stderrStream.setEncoding("utf8");
    stdoutStream.on("data", (chunk: string) => {
      stdout += chunk;
      if (stdout.length > OUTPUT_CAP) {
        stdout = stdout.slice(0, OUTPUT_CAP);
        truncated = true;
        if (child.pid) {
          try {
            process.kill(-child.pid, "SIGKILL");
          } catch {
            child.kill("SIGKILL");
          }
        }
      }
    });
    stderrStream.on("data", (chunk: string) => {
      stderr += chunk;
      if (stderr.length > OUTPUT_CAP) {
        stderr = stderr.slice(0, OUTPUT_CAP);
        truncated = true;
      }
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({
        exitCode: 127,
        stdout,
        stderr: `${stderr}\n${error.message}`.trim(),
        timedOut,
        truncated,
      });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const out = cap(stdout);
      const err = cap(stderr);
      resolve({
        exitCode: timedOut ? 124 : (code ?? 1),
        stdout: out.text,
        stderr: err.text,
        timedOut,
        truncated: truncated || out.truncated || err.truncated,
      });
    });
  });
}
