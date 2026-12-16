import { tmpdir } from "node:os";
import { runProcess, sandboxEnv } from "./exec.js";
import { createLocalSandbox } from "./local.js";
import type { ExecResult, Sandbox } from "./types.js";

const DEFAULT_IMAGE = "node:22-bookworm-slim";

export function assertDockerImage(image: string): string {
  if (!/^[a-z0-9][a-z0-9._:/-]{0,127}$/i.test(image) || image.includes("..")) {
    throw new Error("docker image name is not allowed");
  }
  return image;
}

export function dockerRunArgs(options: {
  name: string;
  image: string;
  hostWorkdir: string;
  uid: number;
  gid: number;
}): string[] {
  assertDockerImage(options.image);
  if (!/^evalbench-[a-z0-9-]{8,40}$/.test(options.name))
    throw new Error("container name is not allowed");
  if (options.hostWorkdir.includes(":")) throw new Error("workspace path cannot contain ':'");
  return [
    "run",
    "--rm",
    "-d",
    "--name",
    options.name,
    "--network",
    "none",
    "--memory",
    "512m",
    "--memory-swap",
    "512m",
    "--cpus",
    "1",
    "--pids-limit",
    "128",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges:true",
    "--read-only",
    "--tmpfs",
    "/tmp:rw,nosuid,size=67108864",
    "-v",
    `${options.hostWorkdir}:/workspace:rw`,
    "-w",
    "/workspace",
    "-u",
    `${options.uid}:${options.gid}`,
    options.image,
    "sleep",
    "600",
  ];
}

export async function dockerAvailable(): Promise<boolean> {
  const result = await runProcess(["docker", "version", "--format", "{{.Server.Version}}"], {
    cwd: tmpdir(),
    timeoutMs: 8_000,
    env: sandboxEnv(),
  });
  return result.exitCode === 0 && result.stdout.trim().length > 0;
}

export async function createDockerSandbox(image = DEFAULT_IMAGE): Promise<Sandbox> {
  const host = await createLocalSandbox();
  const name = `evalbench-${crypto.randomUUID().slice(0, 12)}`;
  const uid = process.getuid?.() ?? 1000;
  const gid = process.getgid?.() ?? 1000;
  const args = dockerRunArgs({
    name,
    image: assertDockerImage(image),
    hostWorkdir: host.workdir,
    uid,
    gid,
  });
  const started = await runProcess(["docker", ...args], {
    cwd: tmpdir(),
    timeoutMs: 120_000,
    env: sandboxEnv(),
  });
  if (started.exitCode !== 0) {
    await host.dispose();
    throw new Error(
      `docker run failed: ${started.stderr.slice(0, 500) || started.stdout.slice(0, 500)}`,
    );
  }
  let alive = true;
  return {
    kind: "docker",
    workdir: host.workdir,
    writeFile: (relativePath, content) => host.writeFile(relativePath, content),
    readFile: (relativePath, maxBytes) => host.readFile(relativePath, maxBytes),
    listFiles: () => host.listFiles(),
    async exec(argv: readonly string[], timeoutMs: number): Promise<ExecResult> {
      if (!alive) throw new Error("sandbox is stopped");
      const result = await runProcess(["docker", "exec", "-u", `${uid}:${gid}`, name, ...argv], {
        cwd: tmpdir(),
        timeoutMs,
        env: sandboxEnv(),
      });
      if (result.timedOut) {
        alive = false;
        await runProcess(["docker", "kill", name], {
          cwd: tmpdir(),
          timeoutMs: 10_000,
          env: sandboxEnv(),
        });
      }
      return result;
    },
    async dispose() {
      alive = false;
      await runProcess(["docker", "rm", "-f", name], {
        cwd: tmpdir(),
        timeoutMs: 20_000,
        env: sandboxEnv(),
      });
      await host.dispose();
    },
  };
}
