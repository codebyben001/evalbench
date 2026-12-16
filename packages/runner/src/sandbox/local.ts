import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { runProcess, sandboxEnv } from "./exec.js";
import { resolveInside } from "./paths.js";
import { FILE_CAP, type ExecResult, type Sandbox } from "./types.js";

const SKIP = new Set([".git", "node_modules"]);

async function walk(dir: string, root: string, out: string[]): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      await walk(full, root, out);
      continue;
    }
    if (!entry.isFile()) continue;
    out.push(path.relative(root, full).split(path.sep).join("/"));
    if (out.length > 500) throw new Error("workspace has more than 500 files");
  }
}

export async function createLocalSandbox(): Promise<Sandbox> {
  const workdir = await mkdtemp(path.join(tmpdir(), "evalbench-"));
  return {
    kind: "local",
    workdir,
    async writeFile(relativePath: string, content: string) {
      if (Buffer.byteLength(content) > FILE_CAP) throw new Error("file exceeds the 200kb cap");
      const target = await resolveInside(workdir, relativePath);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, content, { encoding: "utf8", flag: "w" });
    },
    async readFile(relativePath: string, maxBytes = FILE_CAP) {
      const target = await resolveInside(workdir, relativePath);
      const buffer = await readFile(target);
      if (buffer.byteLength > maxBytes) throw new Error("file exceeds the read cap");
      if (buffer.includes(0)) throw new Error("refusing to read a binary file");
      return buffer.toString("utf8");
    },
    async listFiles() {
      const files: string[] = [];
      await walk(workdir, workdir, files);
      files.sort();
      return files;
    },
    exec(argv: readonly string[], timeoutMs: number): Promise<ExecResult> {
      return runProcess(argv, { cwd: workdir, timeoutMs, env: sandboxEnv() });
    },
    async dispose() {
      await rm(workdir, { recursive: true, force: true });
    },
  };
}
