import {
  MOCK_AGENT_NOTICE,
  SAMPLE_NOTICE,
  UPLOAD_NOTICE,
  collectionHonesty,
  type LeaderboardGroup,
  type RunComparison,
} from "@evalbench/core";
import { diffSize, duration, money, percent, when } from "./format.js";
import { html, page, raw, type Html } from "./html.js";
import type { ResultRecord, RunRecord } from "./store.js";

function badges(run: { is_mock: number; is_sample: number }): Html {
  return html`${run.is_sample ? html`<span class="badge sample">sample</span>` : ""}${
    run.is_mock
      ? html`<span class="badge mock">mock agent</span>`
      : html`<span class="badge">uploaded</span>`
  }`;
}

function notices(run: { is_mock: number; is_sample: number; uploader_note: string | null }): Html {
  return html`<div class="banner">
    ${run.is_mock ? html`<p>${MOCK_AGENT_NOTICE}</p>` : html`<p>${UPLOAD_NOTICE}</p>`}
    ${run.is_sample ? html`<p>${SAMPLE_NOTICE}</p>` : ""}
    ${run.uploader_note ? html`<p class="note">Uploader note: ${run.uploader_note}</p>` : ""}
  </div>`;
}

function runRow(run: RunRecord): Html {
  return html`<tr>
    <td><a href="/runs/${run.id}">${run.id.slice(0, 8)}</a></td>
    <td class="mono">${when(run.created_at)}</td>
    <td>
      ${run.agent}${run.model ? html`<div class="note">${run.model}</div>` : ""}${run.variant ? html`<div class="note">${run.variant}</div>` : ""}
    </td>
    <td>${badges(run)}</td>
    <td class="num">${run.passed_count}/${run.task_count}</td>
    <td class="num">${percent(run.mean_pass_rate)}</td>
    <td class="num">${percent(run.mean_composite)}</td>
    <td class="num">${duration(run.total_latency_ms)}</td>
    <td class="num">${run.cost_unknown_count > 0 ? "—" : money(run.total_cost_usd)}</td>
  </tr>`;
}

const runHead = html`<tr>
  <th>Run</th>
  <th>When</th>
  <th>Agent</th>
  <th>Source</th>
  <th>Passed</th>
  <th>Pass rate</th>
  <th>Composite</th>
  <th>Agent time</th>
  <th>Cost</th>
</tr>`;

export function overviewPage(input: {
  runs: RunRecord[];
  storedRuns: number;
  mockRuns: number;
  attempts: number;
}): string {
  const uploaded = input.storedRuns - input.mockRuns;
  const banner = collectionHonesty({ storedRuns: input.storedRuns, mockRuns: input.mockRuns });
  const body = html`
    <h1>Evaluate coding agents without pretending.</h1>
    <p class="lede">
      Tasks declare a fixture, an instruction, hidden tests, and a rubric. A runner executes an
      agent in a sandbox and stores pass rate, diff size, tokens, cost, latency, and an optional
      judge. This board shows only runs that were stored here.
    </p>
    ${banner ? html`<div class="banner">${banner}</div>` : ""}
    ${
      input.storedRuns === 0
        ? html`<p class="note">
            No runs stored. Apply the D1 migrations, including the sample migration, or upload a
            JSONL result.
          </p>`
        : html`<section class="stats">
              <div class="stat"><span>Stored runs</span><b>${input.storedRuns}</b></div>
              <div class="stat"><span>Task attempts</span><b>${input.attempts}</b></div>
              <div class="stat"><span>Mock runs</span><b>${input.mockRuns}</b></div>
              <div class="stat"><span>Uploaded runs</span><b>${uploaded}</b></div>
            </section>
            <h2>Recent runs</h2>
            <div class="table-wrap">
              <table>
                <thead>
                  ${runHead}
                </thead>
                <tbody>
                  ${input.runs.slice(0, 20).map(runRow)}
                </tbody>
              </table>
            </div>`
    }
    <h2>Score</h2>
    <p class="note">
      A task passes only when every hidden test passes. Composite is
      <span class="mono">testsWeight × passRate + rubricWeight × rubric</span> when a judge ran, and
      the pass rate alone when it did not. Cost is null unless the uploader supplied a price for
      that model. Latency is not part of the score.
    </p>
  `;
  return page({ title: "Overview", active: "/", body });
}

export function runsPage(runs: RunRecord[], banner: string | null): string {
  const body = html`
    <h1>Runs</h1>
    ${banner ? html`<div class="banner">${banner}</div>` : ""}
    ${
      runs.length === 0
        ? html`<p class="note">No runs stored.</p>`
        : html`<div class="table-wrap">
            <table>
              <thead>
                ${runHead}
              </thead>
              <tbody>
                ${runs.map(runRow)}
              </tbody>
            </table>
          </div>`
    }
  `;
  return page({ title: "Runs", active: "/runs", body });
}

type RubricView = {
  judge?: string;
  isMock?: boolean;
  weighted?: number;
  agreement?: { unanimousRate?: number; note?: string };
};

function parseUnknown(value: string): unknown {
  return JSON.parse(value) as unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readRubric(value: string | null): RubricView | null {
  if (!value) return null;
  let parsed: unknown;
  try {
    parsed = parseUnknown(value);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const agreement = isRecord(parsed.agreement)
    ? {
        unanimousRate:
          typeof parsed.agreement.unanimousRate === "number"
            ? parsed.agreement.unanimousRate
            : undefined,
        note: typeof parsed.agreement.note === "string" ? parsed.agreement.note : undefined,
      }
    : undefined;
  return {
    judge: typeof parsed.judge === "string" ? parsed.judge : undefined,
    isMock: typeof parsed.isMock === "boolean" ? parsed.isMock : undefined,
    weighted: typeof parsed.weighted === "number" ? parsed.weighted : undefined,
    agreement,
  };
}

function resultRow(result: ResultRecord): Html {
  const rubric = readRubric(result.rubric_json);
  return html`<tr>
    <td>
      <a href="/tasks/${result.task_id}">${result.task_id}</a>
      <div>${result.task_title}</div>
    </td>
    <td class="${result.passed ? "pass" : "fail"}">${result.passed ? "pass" : "fail"}</td>
    <td class="num">${result.tests_passed}/${result.tests_total}</td>
    <td class="num">
      ${percent(result.composite)}
      <div class="note">${result.composite_basis}</div>
    </td>
    <td class="num">${duration(result.latency_ms)}</td>
    <td class="num">${diffSize(result.lines_added, result.lines_removed)}</td>
    <td>
      ${
        rubric
          ? html`<div class="note">
                ${rubric.isMock ? "mock judge" : rubric.judge} ${percent(rubric.weighted ?? 0)}
              </div>
              <div class="note">
                agreement ${percent(rubric.agreement?.unanimousRate ?? 0)} unanimous
              </div>`
          : html`<span class="note">no judge</span>`
      }
      <details>
        <summary>Cases, rubric, patch</summary>
        <pre>${result.cases_json}</pre>
        ${
          rubric
            ? html`<pre>${JSON.stringify(rubric, null, 2)}</pre>
                <p class="note">${rubric.agreement?.note ?? ""}</p>`
            : ""
        }
        <pre>${result.patch}${result.patch_truncated ? "\n[patch truncated]" : ""}</pre>
        ${result.error ? html`<p class="fail">${result.error}</p>` : ""}
      </details>
    </td>
  </tr>`;
}

export function runPage(run: RunRecord, results: ResultRecord[]): string {
  const body = html`
    <h1>${run.agent}${run.model ? html` · ${run.model}` : ""}</h1>
    <p class="note">
      ${when(run.created_at)} · suite ${run.suite} · harness ${run.harness_version}
    </p>
    ${badges(run)} ${notices(run)}
    <section class="stats">
      <div class="stat"><span>Passed tasks</span><b>${run.passed_count}/${run.task_count}</b></div>
      <div class="stat"><span>Mean pass rate</span><b>${percent(run.mean_pass_rate)}</b></div>
      <div class="stat"><span>Mean composite</span><b>${percent(run.mean_composite)}</b></div>
      <div class="stat"><span>Agent time</span><b>${duration(run.total_latency_ms)}</b></div>
    </section>
    <p class="note">
      ${run.cost_unknown_count > 0 ? "Cost is unknown for at least one task, so no total is shown." : html`Known cost ${money(run.total_cost_usd)}.`}
    </p>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Task</th>
            <th>Result</th>
            <th>Tests</th>
            <th>Composite</th>
            <th>Latency</th>
            <th>Diff</th>
            <th>Detail</th>
          </tr>
        </thead>
        <tbody>
          ${results.map(resultRow)}
        </tbody>
      </table>
    </div>
  `;
  return page({ title: run.id, active: "/runs", body });
}

export function taskPage(taskId: string, rows: (ResultRecord & RunRecord)[]): string {
  const passed = rows.filter((row) => row.passed === 1).length;
  const body = html`
    <h1>${rows[0]?.task_title ?? taskId}</h1>
    <p class="lede">
      <span class="mono">${taskId}</span> · ${passed}/${rows.length} stored attempts passed. That
      fraction is only the attempts in this database.
    </p>
    ${
      rows.length === 0
        ? html`<p class="note">No stored attempts.</p>`
        : html`<div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Run</th>
                  <th>When</th>
                  <th>Agent</th>
                  <th>Result</th>
                  <th>Tests</th>
                  <th>Composite</th>
                </tr>
              </thead>
              <tbody>
                ${rows.map(
                  (row) =>
                    html`<tr>
                      <td>
                        <a href="/runs/${row.run_id}">${row.run_id.slice(0, 8)}</a> ${badges(row)}
                      </td>
                      <td class="mono">${when(row.created_at)}</td>
                      <td>
                        ${row.agent}${row.variant ? html`<div class="note">${row.variant}</div>` : ""}
                      </td>
                      <td class="${row.passed ? "pass" : "fail"}">
                        ${row.passed ? "pass" : "fail"}
                      </td>
                      <td class="num">${row.tests_passed}/${row.tests_total}</td>
                      <td class="num">${percent(row.composite)}</td>
                    </tr>`,
                )}
              </tbody>
            </table>
          </div>`
    }
  `;
  return page({ title: taskId, active: "/runs", body });
}

function groupTable(title: string, groups: LeaderboardGroup[]): Html {
  if (groups.length === 0)
    return html`<h2>${title}</h2>
      <p class="note">None stored.</p>`;
  return html`<h2>${title}</h2>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Agent</th>
            <th>Model</th>
            <th>Runs</th>
            <th>Attempts</th>
            <th>Tasks</th>
            <th>Mean pass rate</th>
            <th>Mean composite</th>
            <th>Mean latency</th>
            <th>Cost</th>
          </tr>
        </thead>
        <tbody>
          ${groups.map(
            (group) =>
              html`<tr>
                <td>${group.agent}</td>
                <td class="mono">${group.model ?? "—"}</td>
                <td class="num">${group.runs}</td>
                <td class="num">${group.attempts}</td>
                <td class="num">${group.tasks}</td>
                <td class="num">${percent(group.meanPassRate)}</td>
                <td class="num">${percent(group.meanComposite)}</td>
                <td class="num">${duration(group.meanLatencyMs)}</td>
                <td class="num">
                  ${group.totalCostUsd === null ? "—" : money(group.totalCostUsd)}${group.costUnknownAttempts > 0 ? html`<div class="note">${group.costUnknownAttempts} unknown</div>` : ""}
                </td>
              </tr>`,
          )}
        </tbody>
      </table>
    </div>`;
}

export function leaderboardPage(input: {
  uploaded: LeaderboardGroup[];
  mock: LeaderboardGroup[];
  banner: string | null;
  truncated: boolean;
}): string {
  const body = html`
    <h1>Leaderboard</h1>
    <p class="lede">
      Sorted by mean pass rate so the table is readable. Each stored task attempt counts once. This
      is not a certified ranking.
    </p>
    ${input.banner ? html`<div class="banner">${input.banner}</div>` : ""}
    ${input.truncated ? html`<p class="note">Showing the latest 5000 attempts.</p>` : ""}
    ${groupTable("Uploaded runs", input.uploaded)} ${groupTable("Mock agent fixtures", input.mock)}
  `;
  return page({ title: "Leaderboard", active: "/leaderboard", body });
}

export function comparePage(input: {
  runs: RunRecord[];
  baseId: string | null;
  candidateId: string | null;
  comparison: RunComparison | null;
}): string {
  const option = (run: RunRecord, selected: string | null): Html => {
    const mark = run.id === selected ? raw(" selected") : raw("");
    const source = run.is_mock ? "mock" : "uploaded";
    return html`<option value="${run.id}" ${mark}>
      ${source} ${run.variant ?? run.agent} ${run.id.slice(0, 8)}
    </option>`;
  };
  const body = html`
    <h1>Compare</h1>
    <p class="lede">
      A regression is a task that passed in the base run and fails in the candidate, or a composite
      drop of at least 0.05. Latency is shown and is not called a regression.
    </p>
    <form method="get" action="/compare">
      <label
        >Base
        <select name="base">
          ${html`<option value="">Select</option>`}${input.runs.map((run) => option(run, input.baseId))}
        </select>
      </label>
      <label
        >Candidate
        <select name="candidate">
          ${html`<option value="">Select</option>`}${input.runs.map((run) => option(run, input.candidateId))}
        </select>
      </label>
      <button type="submit">Compare</button>
    </form>
    ${
      input.comparison
        ? html`<section class="stats">
              <div class="stat">
                <span>Regressions</span><b>${input.comparison.regressionCount}</b>
              </div>
              <div class="stat"><span>Fixes</span><b>${input.comparison.fixCount}</b></div>
              <div class="stat">
                <span>Only in base</span><b>${input.comparison.onlyBase.length}</b>
              </div>
              <div class="stat">
                <span>Only in candidate</span><b>${input.comparison.onlyCandidate.length}</b>
              </div>
            </section>
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Base</th>
                    <th>Candidate</th>
                    <th>Composite Δ</th>
                    <th>Latency Δ</th>
                    <th>Call</th>
                  </tr>
                </thead>
                <tbody>
                  ${input.comparison.shared.map(
                    (row) =>
                      html`<tr>
                        <td><a href="/tasks/${row.taskId}">${row.taskId}</a></td>
                        <td class="${row.base.passed ? "pass" : "fail"}">
                          ${row.base.passed ? "pass" : "fail"}
                        </td>
                        <td class="${row.candidate.passed ? "pass" : "fail"}">
                          ${row.candidate.passed ? "pass" : "fail"}
                        </td>
                        <td class="num">${row.compositeDelta.toFixed(3)}</td>
                        <td class="num">${row.latencyDeltaMs} ms</td>
                        <td>
                          ${row.regressed ? html`<span class="fail">${row.reasons.join(", ")}</span>` : row.passFixed ? "fix" : "—"}
                        </td>
                      </tr>`,
                  )}
                </tbody>
              </table>
            </div>`
        : input.baseId || input.candidateId
          ? html`<p class="note">Choose two stored runs.</p>`
          : ""
    }
  `;
  return page({ title: "Compare", active: "/compare", body });
}

export function messagePage(title: string, message: string, statusNote: string): string {
  return page({
    title,
    active: "/",
    body: html`<h1>${title}</h1>
      <p class="lede">${message}</p>
      <p class="note">${statusNote}</p>`,
  });
}
