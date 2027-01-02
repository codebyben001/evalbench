import { realpath, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { taskSchema, type Task } from "@evalbench/core";
import { z } from "zod";

const suiteSchema = z.strictObject({
  id: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(40),
  title: z.string().min(1).max(120),
  tasks: z
    .array(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/))
    .min(1)
    .max(50),
});

export type LoadedTask = {
  task: Task;
  fixtureDir: string;
  hiddenDir: string;
  referenceDir: string;
  incompleteDir: string | null;
};

export type LoadedSuite = {
  id: string;
  title: string;
  tasks: LoadedTask[];
};

async function inside(root: string, candidate: string): Promise<string> {
  const rootReal = await realpath(root);
  const target = await realpath(candidate);
  const relative = path.relative(rootReal, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`path escapes the suite: ${candidate}`);
  }
  return target;
}

async function isDir(candidate: string): Promise<boolean> {
  try {
    return (await stat(candidate)).isDirectory();
  } catch {
    return false;
  }
}

function assertUniqueTaskIds(ids: readonly string[], source: string): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) throw new Error(`duplicate task id ${id} in ${source}`);
    seen.add(id);
  }
}

export async function loadSuite(tasksRoot: string, only?: readonly string[]): Promise<LoadedSuite> {
  const root = await realpath(tasksRoot);
  const suiteJson = JSON.parse(await readFile(path.join(root, "suite.json"), "utf8")) as unknown;
  const suite = suiteSchema.parse(suiteJson);
  assertUniqueTaskIds(suite.tasks, `suite ${suite.id}`);
  const selected = only && only.length > 0 ? only : suite.tasks;
  assertUniqueTaskIds(selected, "task selection");
  for (const id of selected) {
    if (!suite.tasks.includes(id)) throw new Error(`task ${id} is not in suite ${suite.id}`);
  }
  const tasks: LoadedTask[] = [];
  for (const id of selected) {
    const taskDir = await inside(root, path.join(root, id));
    const raw = JSON.parse(await readFile(path.join(taskDir, "task.json"), "utf8")) as unknown;
    const task = taskSchema.parse(raw);
    if (task.id !== id) throw new Error(`task.json id ${task.id} does not match directory ${id}`);
    const fixtureDir = await inside(taskDir, path.join(taskDir, "fixture"));
    const hiddenDir = await inside(taskDir, path.join(taskDir, "hidden"));
    const referenceDir = await inside(taskDir, path.join(taskDir, "reference"));
    const incompleteCandidate = path.join(taskDir, "reference-incomplete");
    const incompleteDir = (await isDir(incompleteCandidate))
      ? await inside(taskDir, incompleteCandidate)
      : null;
    tasks.push({ task, fixtureDir, hiddenDir, referenceDir, incompleteDir });
  }
  return { id: suite.id, title: suite.title, tasks };
}
