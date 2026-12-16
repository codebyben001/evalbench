import { COMPOSITE_REGRESSION_DROP } from "./limits.js";

export type CompareTask = {
  taskId: string;
  taskTitle: string;
  passed: boolean;
  passRate: number;
  composite: number;
  latencyMs: number;
  linesAdded: number;
  linesRemoved: number;
};

export type TaskDelta = {
  taskId: string;
  base: CompareTask;
  candidate: CompareTask;
  passRegressed: boolean;
  passFixed: boolean;
  compositeDelta: number;
  latencyDeltaMs: number;
  reasons: ("pass-to-fail" | "composite-drop")[];
  regressed: boolean;
};

export type RunComparison = {
  shared: TaskDelta[];
  onlyBase: string[];
  onlyCandidate: string[];
  regressionCount: number;
  fixCount: number;
  rule: { compositeDrop: number; latencyIsRegression: false };
};

export function compareRuns(base: CompareTask[], candidate: CompareTask[]): RunComparison {
  const baseById = new Map(base.map((task) => [task.taskId, task]));
  const candidateById = new Map(candidate.map((task) => [task.taskId, task]));
  const shared: TaskDelta[] = [];
  for (const [taskId, baseTask] of baseById) {
    const candidateTask = candidateById.get(taskId);
    if (!candidateTask) continue;
    const passRegressed = baseTask.passed && !candidateTask.passed;
    const passFixed = !baseTask.passed && candidateTask.passed;
    const compositeDelta = candidateTask.composite - baseTask.composite;
    const reasons: TaskDelta["reasons"] = [];
    if (passRegressed) reasons.push("pass-to-fail");
    if (compositeDelta <= -COMPOSITE_REGRESSION_DROP) reasons.push("composite-drop");
    shared.push({
      taskId,
      base: baseTask,
      candidate: candidateTask,
      passRegressed,
      passFixed,
      compositeDelta,
      latencyDeltaMs: candidateTask.latencyMs - baseTask.latencyMs,
      reasons,
      regressed: reasons.length > 0,
    });
  }
  shared.sort((left, right) => left.taskId.localeCompare(right.taskId));
  const onlyBase = [...baseById.keys()].filter((taskId) => !candidateById.has(taskId)).sort();
  const onlyCandidate = [...candidateById.keys()].filter((taskId) => !baseById.has(taskId)).sort();
  return {
    shared,
    onlyBase,
    onlyCandidate,
    regressionCount: shared.filter((task) => task.regressed).length,
    fixCount: shared.filter((task) => task.passFixed).length,
    rule: { compositeDrop: COMPOSITE_REGRESSION_DROP, latencyIsRegression: false },
  };
}
