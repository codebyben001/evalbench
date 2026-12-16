import type { Sandbox } from "../sandbox/types.js";

const PATH_MAX = 240;

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("tool arguments must be an object");
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > PATH_MAX) {
    throw new Error(`${field} must be a short string`);
  }
  return value;
}

export async function executeTool(
  sandbox: Sandbox,
  name: string,
  raw: unknown,
): Promise<{ output: string; finish?: string }> {
  const args = name === "finish" || name === "list_files" ? asRecord(raw ?? {}) : asRecord(raw);
  if (name === "list_files") {
    const files = await sandbox.listFiles();
    const dir = args.dir;
    const filtered =
      typeof dir === "string" && dir.length > 0
        ? files.filter(
            (file) => file === dir || file.startsWith(dir.endsWith("/") ? dir : `${dir}/`),
          )
        : files;
    return { output: filtered.join("\n").slice(0, 16_000) };
  }
  if (name === "read_file") {
    const content = await sandbox.readFile(asString(args.path, "path"));
    return { output: content.slice(0, 16_000) };
  }
  if (name === "write_file") {
    const filePath = asString(args.path, "path");
    if (typeof args.content !== "string") throw new Error("content must be a string");
    await sandbox.writeFile(filePath, args.content);
    return { output: `wrote ${filePath}` };
  }
  if (name === "finish") {
    const summary = typeof args.summary === "string" ? args.summary.slice(0, 2_000) : "";
    return { output: "finished", finish: summary };
  }
  throw new Error(`unknown tool ${name}`);
}

export const TOOL_NAMES = ["list_files", "read_file", "write_file", "finish"] as const;

export const AGENT_SYSTEM = [
  "You are a coding agent working in a workspace.",
  "Use the tools to read and write files. Paths are workspace-relative.",
  "Hidden tests are not in the workspace. Do not try to leave the workspace.",
  "When the solution is in place, call finish.",
].join(" ");
