import { cp, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { resolveInside } from "./sandbox/paths.js";
import type { Sandbox } from "./sandbox/types.js";

function skipped(source: string): boolean {
  const normalized = source.split(path.sep).join("/");
  return (
    normalized.includes("/.git/") ||
    normalized.endsWith("/.git") ||
    normalized.includes("/node_modules/") ||
    normalized.endsWith("/node_modules")
  );
}

export async function copyFixture(fixtureDir: string, workdir: string): Promise<void> {
  const entries = await readdir(fixtureDir);
  for (const entry of entries) {
    if (entry === ".git" || entry === "node_modules") continue;
    await cp(path.join(fixtureDir, entry), path.join(workdir, entry), {
      recursive: true,
      filter: (source) => !skipped(source),
    });
  }
}

export async function overlayDirectory(sourceDir: string, sandbox: Sandbox): Promise<void> {
  async function walk(dir: string, prefix: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      if (entry.isSymbolicLink()) throw new Error(`refusing symlink in solution: ${entry.name}`);
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full, relative);
        continue;
      }
      if (!entry.isFile()) continue;
      const content = await readFile(full, "utf8");
      await sandbox.writeFile(relative, content);
    }
  }
  await walk(sourceDir, "");
}

const HIDDEN_NAME = /^[a-z0-9.-]+\.test\.js$/;

export async function installHiddenTests(sandbox: Sandbox, hiddenDir: string): Promise<string[]> {
  const entries = await readdir(hiddenDir, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && HIDDEN_NAME.test(entry.name))
    .map((entry) => entry.name);
  if (files.length === 0) throw new Error("hidden tests directory has no .test.js files");
  const destination = await resolveInside(sandbox.workdir, "test/hidden");
  await rm(destination, { recursive: true, force: true });
  const relativePaths: string[] = [];
  for (const name of files.sort()) {
    const relative = `test/hidden/${name}`;
    const content = await readFile(path.join(hiddenDir, name), "utf8");
    await sandbox.writeFile(relative, content);
    relativePaths.push(relative);
  }
  return relativePaths;
}
