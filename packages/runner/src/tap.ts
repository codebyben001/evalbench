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

export function parseTap(output: string): TapReport {
  const lines = output.split(/\r?\n/);
  const cases: TapCase[] = [];
  let pass: number | null = null;
  let fail: number | null = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const matched = /^(ok|not ok) (\d+) - (.*)$/.exec(line);
    if (matched?.[1] && matched[3] !== undefined) {
      const passed = matched[1] === "ok";
      const error = passed ? undefined : extractError(lines, index + 1);
      cases.push(error ? { name: matched[3], passed, error } : { name: matched[3], passed });
      continue;
    }
    const passLine = /^# pass (\d+)$/.exec(line);
    if (passLine?.[1]) pass = Number(passLine[1]);
    const failLine = /^# fail (\d+)$/.exec(line);
    if (failLine?.[1]) fail = Number(failLine[1]);
  }
  return {
    cases,
    summary: pass === null || fail === null ? null : { pass, fail },
  };
}
