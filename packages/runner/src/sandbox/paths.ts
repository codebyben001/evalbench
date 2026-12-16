import { lstat, realpath } from "node:fs/promises";
import path from "node:path";

export class SandboxPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SandboxPathError";
  }
}

function isMissing(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "ENOENT"
  );
}

export async function resolveInside(root: string, relativePath: string): Promise<string> {
  if (relativePath.includes("\0")) throw new SandboxPathError("path contains a null byte");
  if (relativePath.length === 0) throw new SandboxPathError("path is empty");
  if (relativePath.length > 240) throw new SandboxPathError("path is too long");
  if (path.isAbsolute(relativePath) || path.win32.isAbsolute(relativePath)) {
    throw new SandboxPathError("absolute paths are refused");
  }
  const posix = path.posix.normalize(relativePath.replaceAll("\\", "/"));
  if (
    posix === ".." ||
    posix.startsWith("../") ||
    posix.includes("/../") ||
    path.posix.isAbsolute(posix)
  ) {
    throw new SandboxPathError("path escapes the workspace");
  }
  const rootReal = await realpath(root);
  const parts = posix.split("/").filter((part) => part !== "" && part !== ".");
  if (parts.some((part) => part === "..")) throw new SandboxPathError("path escapes the workspace");
  let current = rootReal;
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (part === undefined) throw new SandboxPathError("path is empty");
    const next = path.join(current, part);
    try {
      const stat = await lstat(next);
      if (stat.isSymbolicLink()) throw new SandboxPathError("symlinks are refused");
      current = next;
    } catch (error) {
      if (error instanceof SandboxPathError) throw error;
      if (isMissing(error)) return path.join(next, ...parts.slice(index + 1));
      throw error;
    }
  }
  const resolved = await realpath(current);
  const relative = path.relative(rootReal, resolved);
  if (relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative)))
    return resolved;
  throw new SandboxPathError("path escapes the workspace");
}
