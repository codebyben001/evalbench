export type TapCase = { name: string; passed: boolean; error?: string };

export type TapReport = {
  cases: TapCase[];
  summary: { pass: number; fail: number } | null;
};

function extractError(lines: readonly string[], start: number): string | undefined {
  const chunks: string[] = [];
  let collecting = false;
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (/^(ok|not ok) \d+ /.test(line) || /^\d+\.\.\d+$/.test(line)) break;
    if (!collecting) {
      const folded = /^ {2}error: \|-$/.exec(line);
      const inline = /^ {2}error: (.*)$/.exec(line);
      if (folded) {
        collecting = true;
        continue;
      }
      if (inline?.[1] && inline[1] !== "|-") return inline[1].slice(0, 2_000);
      continue;
    }
    if (line.startsWith("    ")) {
      chunks.push(line.slice(4));
      continue;
    }
    break;
  }
  const text = chunks.join("\n").trim();
  return text.length > 0 ? text.slice(0, 2_000) : undefined;
}

const FOOTER_COUNTERS = [
  "tests",
  "suites",
  "pass",
  "fail",
  "cancelled",
  "skipped",
  "todo",
] as const;

function caseKind(
  lines: readonly string[],
  index: number,
  indent: number,
): "test" | "suite" | null {
  const prefix = " ".repeat(indent + 2);
  if (lines[index + 1] !== `${prefix}---`) return null;
  let kind: "test" | "suite" | null = null;
  for (let cursor = index + 2; cursor < lines.length; cursor += 1) {
    const line = lines[cursor] ?? "";
    if (line === `${prefix}...`) return kind;
    if (!line.startsWith(prefix)) return null;
    if (line === `${prefix}type: 'test'` || line === `${prefix}type: 'suite'`) {
      if (kind !== null) return null;
      kind = line.endsWith("'test'") ? "test" : "suite";
    }
  }
  return null;
}

// A Node test process's exit status and "ok" lines are not sufficient
// evidence of complete grading. Validate the final Node TAP footer and
// grouping only when the parsed cases would otherwise all pass. Failed
// cases retain the existing best-effort scoring and error details.
function completePassingTap(lines: readonly string[], rootCases: number): boolean {
  // Node's structural header appears exactly once, at the beginning.
  // A root or nested bailout invalidates the run even if ok rows and a
  // footer follow it. Reporter-prefixed "# Bail out!" diagnostics are
  // ordinary stdout and do not match these structural checks.
  if (lines[0] !== "TAP version 13") return false;
  if (lines.slice(1).some((line) => /^[ \t]*(?:TAP version|Bail out!)/i.test(line))) return false;
  const rootPlans = lines
    .map((line, index) => (/^\d+\.\./.test(line) ? index : -1))
    .filter((index) => index >= 0);
  const planIndex = rootPlans[0];
  if (rootPlans.length !== 1 || planIndex === undefined) return false;
  const rootPlan = /^1\.\.(\d+)$/.exec(lines[planIndex] ?? "");
  if (!rootPlan?.[1] || Number(rootPlan[1]) !== rootCases) return false;

  // Node 22/24 emit these seven integer counters and duration, in order,
  // as the terminal root footer. Reject missing, duplicate or malformed
  // counters (including a valid one followed by a contradictory one).
  // The actual Node reporter terminates its duration line with a newline.
  // A cut-off final number is not a complete footer.
  if (lines.at(-1) !== "") return false;
  const footer = lines.slice(planIndex + 1);
  while (footer.at(-1) === "") footer.pop();
  if (footer.length !== FOOTER_COUNTERS.length + 1) return false;
  const counts: number[] = [];
  for (const [index, name] of FOOTER_COUNTERS.entries()) {
    const match = new RegExp(`^# ${name} (\\d+)$`).exec(footer[index] ?? "");
    if (!match?.[1] || !Number.isSafeInteger(Number(match[1]))) return false;
    counts.push(Number(match[1]));
  }
  const [tests, suites, pass, fail, cancelled, skipped, todo] = counts;
  if (
    tests === undefined ||
    suites === undefined ||
    tests <= 0 ||
    pass !== tests ||
    fail !== 0 ||
    cancelled !== 0 ||
    skipped !== 0 ||
    todo !== 0
  )
    return false;
  const duration = /^# duration_ms (\d+(?:\.\d+)?(?:e[+-]?\d+)?)$/i.exec(footer.at(-1) ?? "");
  if (!duration?.[1] || !Number.isFinite(Number(duration[1]))) return false;

  // Root plans describe top-level cases, while the tests/suites counters
  // include nested rows. Count and validate each group separately.
  const groups = new Map<number, number>();
  let observedTests = 0;
  let observedSuites = 0;
  for (let index = 0; index < planIndex; index += 1) {
    const line = lines[index] ?? "";
    // Before the root plan these # lines can be ordinary test stdout
    // (for example console.log("pass 1")), not authoritative counters.
    const row = /^( *)(ok|not ok) (\d+) - (.*)$/.exec(line);
    if (row?.[1] !== undefined && row[2] && row[3] && row[4] !== undefined) {
      const indent = row[1].length;
      if (
        indent % 4 !== 0 ||
        row[2] !== "ok" ||
        / # (SKIP|TODO)(?:\s|$)/.test(row[4]) ||
        [...groups.keys()].some((depth) => depth > indent) ||
        Number(row[3]) !== (groups.get(indent) ?? 0) + 1
      )
        return false;
      groups.set(indent, Number(row[3]));
      const kind = caseKind(lines, index, indent);
      if (kind === "test") observedTests += 1;
      else if (kind === "suite") observedSuites += 1;
      else return false;
    } else if (/^ *(?:ok|not ok)(?:\s|$)/.test(line)) {
      return false;
    }
    const nestedPlan = /^( +)1\.\.(\d+)$/.exec(line);
    if (nestedPlan?.[1] && nestedPlan[2]) {
      const indent = nestedPlan[1].length;
      if (
        indent % 4 !== 0 ||
        [...groups.keys()].some((depth) => depth > indent) ||
        Number(nestedPlan[2]) !== (groups.get(indent) ?? 0)
      )
        return false;
      groups.delete(indent);
    } else if (/^ +\d+\.\./.test(line)) {
      return false;
    }
  }
  return (
    groups.size === 1 &&
    groups.get(0) === rootCases &&
    observedTests === tests &&
    observedSuites === suites
  );
}

export function parseTap(output: string): TapReport {
  const lines = output.split(/\r?\n/);
  const cases: TapCase[] = [];
  let pass: number | null = null;
  let fail: number | null = null;
  let skipped = 0;
  let todo = 0;
  let reportedSkipped = 0;
  let reportedTodo = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const matched = /^(ok|not ok) (\d+) - (.*)$/.exec(line);
    if (matched?.[1] && matched[3] !== undefined) {
      // Node's TAP reporter marks skipped and todo tests "ok" even when
      // they did not provide a passing test result. Literal # in test names
      // is escaped by the reporter, so only an unescaped directive counts.
      const directive = / # (SKIP|TODO)(?:\s|$)/.exec(matched[3])?.[1];
      if (directive === "SKIP") reportedSkipped += 1;
      if (directive === "TODO") reportedTodo += 1;
      const passed = matched[1] === "ok" && directive === undefined;
      const error =
        directive === "SKIP"
          ? "hidden test was skipped"
          : directive === "TODO"
            ? "hidden test was marked todo"
            : passed
              ? undefined
              : extractError(lines, index + 1);
      cases.push(error ? { name: matched[3], passed, error } : { name: matched[3], passed });
      continue;
    }
    const passLine = /^# pass (\d+)$/.exec(line);
    if (passLine?.[1]) pass = Number(passLine[1]);
    const failLine = /^# fail (\d+)$/.exec(line);
    if (failLine?.[1]) fail = Number(failLine[1]);
    const skippedLine = /^# skipped (\d+)$/.exec(line);
    if (skippedLine?.[1]) skipped = Number(skippedLine[1]);
    const todoLine = /^# todo (\d+)$/.exec(line);
    if (todoLine?.[1]) todo = Number(todoLine[1]);
  }
  // We report top-level TAP cases. A passing parent may hide skipped or
  // todo descendants, which Node includes only in the aggregate counters.
  // Keep the existing top-level grouping but add a failed completion gate
  // for any incomplete tests not already represented by a top-level case.
  const nestedSkipped = Math.max(0, skipped - reportedSkipped);
  const nestedTodo = Math.max(0, todo - reportedTodo);
  if (nestedSkipped > 0 || nestedTodo > 0) {
    cases.push({
      name: "hidden test completion",
      passed: false,
      error: `TAP summary reports ${nestedSkipped} additional skipped and ${nestedTodo} additional todo tests`,
    });
  }
  const summary =
    pass === null || fail === null || !Number.isSafeInteger(pass) || !Number.isSafeInteger(fail)
      ? null
      : { pass, fail };
  // An incomplete or contradictory report cannot turn otherwise parsed
  // "ok" lines into successful verification. Keep the existing empty-case
  // fallback in the runner and do not change already-failed case scores.
  if (
    cases.length > 0 &&
    cases.every((testCase) => testCase.passed) &&
    !completePassingTap(lines, cases.length)
  ) {
    cases.push({
      name: "hidden test completion",
      passed: false,
      error: "TAP summary or case plan is missing, incomplete, or contradictory",
    });
  }
  return {
    cases,
    summary,
  };
}
