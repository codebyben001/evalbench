import {
  GRADING_NOTICE,
  MOCK_AGENT_NOTICE,
  MOCK_UPLOAD_NOTICE,
  NO_LIVE_MODEL,
  PASSED_TO_FAILED,
  SAMPLE_BASELINE_ID,
  SAMPLE_CANDIDATE_ID,
  SAMPLE_NOTICE,
  UPLOAD_NOTICE,
  collectionHonesty,
  type LeaderboardGroup,
  type RunComparison,
  type TaskDelta,
} from "@evalbench/core";
import { diffSize, duration, money, percent, when } from "./format.js";
import { html, page, raw, type Html } from "./html.js";
import type { ResultRecord, RunRecord } from "./store.js";

function badges(run: { is_mock: number; is_sample: number }): Html {
  if (!run.is_mock && !run.is_sample) return html`<span class="badge">uploaded</span>`;
  return html`${run.is_mock ? html`<span class="badge mock">mock</span>` : ""}${
    run.is_sample ? html`<span class="badge sample">scripted</span>` : ""
  }`;
}

function harnessNote(scripted: boolean, repeatLiveModel = true): Html {
  return html`<div class="banner">
    ${scripted && repeatLiveModel ? html`<p>${NO_LIVE_MODEL}</p>` : ""}
    <p>${GRADING_NOTICE}</p>
  </div>`;
}

function overviewCollectionBanner(input: {
  storedRuns: number;
  mockRuns: number;
  sampleRuns: number;
}): string | null {
  const banner = collectionHonesty(input);
  if (!banner) return null;
  if (input.mockRuns === input.storedRuns) {
    if (input.sampleRuns === input.storedRuns) {
      return "Every stored run is mock / scripted. These examples test the harness and cannot rank models.";
    }
    return "Every stored run is mock. Not every stored run is labeled scripted. The figures describe how the test harness behaved.";
  }
  return banner;
}

function notices(run: { is_mock: number; is_sample: number; uploader_note: string | null }): Html {
  return html`<div class="banner">
    ${run.is_mock || run.is_sample ? html`<p>${NO_LIVE_MODEL}</p>` : ""}
    ${
      run.is_mock
        ? html`<p>${run.is_sample ? MOCK_AGENT_NOTICE : MOCK_UPLOAD_NOTICE}</p>`
        : html`<p>${UPLOAD_NOTICE}</p>`
    }
    ${run.is_sample ? html`<p>${SAMPLE_NOTICE}</p>` : ""}
    <p>${GRADING_NOTICE}</p>
    ${run.uploader_note ? html`<p class="note">Uploader note: ${run.uploader_note}</p>` : ""}
  </div>`;
}

function statusText(passed: boolean): string {
  return passed ? "Passed" : "Failed";
}

function changeText(row: TaskDelta): string {
  if (row.passRegressed) return PASSED_TO_FAILED;
  if (row.passFixed) return "Failed -> Passed";
  return row.base.passed ? "Passed -> Passed" : "Failed -> Failed";
}

function caseRows(rows: TaskDelta[]): Html {
  if (rows.length === 0) {
    return html`<tr>
      <td colspan="4">No case went from Passed to Failed.</td>
    </tr>`;
  }
  return html`${rows.map(
    (row) =>
      html`<tr>
        <th scope="row">${row.taskId}</th>
        <td>${statusText(row.base.passed)}</td>
        <td>${statusText(row.candidate.passed)}</td>
        <td>${changeText(row)}</td>
      </tr>`,
  )}`;
}

function caseTable(caption: string, rows: TaskDelta[]): Html {
  return html`<div class="table-wrap">
    <table>
      <caption>
        ${caption}
      </caption>
      <thead>
        <tr>
          <th scope="col">Case</th>
          <th scope="col">Baseline</th>
          <th scope="col">Candidate</th>
          <th scope="col">Change</th>
        </tr>
      </thead>
      <tbody>
        ${caseRows(rows)}
      </tbody>
    </table>
  </div>`;
}

const sampleComparePath = `/compare?base=${SAMPLE_BASELINE_ID}&candidate=${SAMPLE_CANDIDATE_ID}`;
const HOST_COMPARE_PROMPT = "Compare these two saved runs by task. Show regressions first.";

function heldReason(taskId: string): string {
  if (taskId === "json-pointer") {
    return "Held because the incomplete mock skipped RFC 6901 unescape order and hidden tests failed after the reference passed.";
  }
  if (taskId === "semver-compare") {
    return "Held because the incomplete mock ignored pre-release precedence and hidden tests failed after the reference passed.";
  }
  return "Held because a required case went from Passed to Failed.";
}

function heldTable(rows: TaskDelta[]): Html {
  if (rows.length === 0) {
    return html`<p class="note">No case went from Passed to Failed.</p>`;
  }
  return html`<div class="table-wrap">
    <table>
      <caption>
        Changed tasks, prior and current outcomes, and why each is held.
      </caption>
      <thead>
        <tr>
          <th scope="col">Case</th>
          <th scope="col">Baseline</th>
          <th scope="col">Candidate</th>
          <th scope="col">Change</th>
          <th scope="col">Why held</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map(
          (row) =>
            html`<tr>
              <th scope="row">${row.taskId}</th>
              <td>${statusText(row.base.passed)}</td>
              <td>${statusText(row.candidate.passed)}</td>
              <td>${changeText(row)}</td>
              <td>${heldReason(row.taskId)}</td>
            </tr>`,
        )}
      </tbody>
    </table>
  </div>`;
}

function sampleLead(comparison: RunComparison | null): Html {
  const regressed = comparison?.shared.filter((row) => row.passRegressed) ?? [];
  return html`<h1>Sample comparison</h1>
    <p class="lede">${NO_LIVE_MODEL}</p>
    <p>
      Baseline <span class="mono">${SAMPLE_BASELINE_ID}</span> (mock / scripted, reference) against
      candidate <span class="mono">${SAMPLE_CANDIDATE_ID}</span> (mock / scripted, incomplete) on
      the same fixtures. Stored samples are mock.
    </p>
    ${harnessNote(true, false)}
    ${
      comparison
        ? heldTable(regressed)
        : html`<p class="note">The scripted sample comparison is unavailable.</p>`
    }
    <p><a href="${sampleComparePath}">Comparison view</a></p>
    <p class="note">
      For work in your host, ask: “${HOST_COMPARE_PROMPT}” Compare on the site install page handles
      paired evidence. It does not import the runner or claim to run hidden tests.
    </p>
    <p class="note">
      <a href="https://codebyben.dev/plugin">Compare on the verified site install page</a>
    </p>`;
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
  <th>Passed tasks</th>
  <th>Mean test pass rate</th>
  <th>Composite</th>
  <th>Agent time</th>
  <th>Cost</th>
</tr>`;

export function overviewPage(input: {
  runs: RunRecord[];
  storedRuns: number;
  mockRuns: number;
  sampleRuns: number;
  attempts: number;
  comparison: RunComparison | null;
  sampleBoard?: boolean;
}): string {
  const uploaded = input.storedRuns - input.mockRuns;
  const banner = overviewCollectionBanner({
    storedRuns: input.storedRuns,
    mockRuns: input.mockRuns,
    sampleRuns: input.sampleRuns,
  });
  const sampleBoard = input.sampleBoard === true;
  const body = html`
    ${sampleLead(input.comparison)} ${banner ? html`<div class="banner">${banner}</div>` : ""}
    ${
      input.storedRuns === 0
        ? html`<p class="note">
            ${sampleBoard ? "The scripted sample comparison is unavailable." : "No runs stored."}
          </p>`
        : html`<section class="stats">
              <div class="stat"><span>Stored runs</span><b>${input.storedRuns}</b></div>
              <div class="stat"><span>Task attempts</span><b>${input.attempts}</b></div>
              <div class="stat"><span>Mock runs</span><b>${input.mockRuns}</b></div>
              ${
                sampleBoard
                  ? ""
                  : html`<div class="stat"><span>Uploaded runs</span><b>${uploaded}</b></div>`
              }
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

export function runsPage(runs: RunRecord[], banner: string | null, sampleBoard = false): string {
  const body = html`
    <h1>Runs</h1>
    ${harnessNote(runs.length > 0 && runs.every((run) => run.is_mock === 1))}
    ${banner ? html`<div class="banner">${banner}</div>` : ""}
    ${
      runs.length === 0
        ? html`<p class="note">
            ${sampleBoard ? "The scripted sample runs are unavailable." : "No runs stored."}
          </p>`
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
    <td>${result.passed ? "Passed" : "Failed"}</td>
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
      <div class="stat"><span>Mean test pass rate</span><b>${percent(run.mean_pass_rate)}</b></div>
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
    ${harnessNote(rows.length > 0 && rows.every((row) => row.is_mock === 1))}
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
                      <td>${row.passed ? "Passed" : "Failed"}</td>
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

function mockGroupHeading(mockRuns: number, sampleRuns: number): string {
  if (mockRuns > 0 && sampleRuns === mockRuns) return "mock / scripted";
  return "mock";
}

export function leaderboardPage(input: {
  uploaded: LeaderboardGroup[];
  mock: LeaderboardGroup[];
  banner: string | null;
  truncated: boolean;
  mockRuns: number;
  sampleRuns: number;
  sampleBoard?: boolean;
}): string {
  const sampleBoard = input.sampleBoard === true;
  const body = html`
    <h1>Leaderboard</h1>
    <p class="lede">
      Sorted by mean pass rate so the table is readable. Each stored task attempt counts once. This
      is not a certified ranking.
    </p>
    ${input.banner ? html`<div class="banner">${input.banner}</div>` : ""}
    ${input.truncated ? html`<p class="note">Showing the latest 5000 attempts.</p>` : ""}
    ${harnessNote(input.mock.length > 0 && (sampleBoard || input.uploaded.length === 0))}
    ${sampleBoard ? "" : groupTable("Uploaded runs", input.uploaded)}
    ${groupTable(mockGroupHeading(input.mockRuns, input.sampleRuns), input.mock)}
  `;
  return page({ title: "Leaderboard", active: "/leaderboard", body });
}

export function comparePage(input: {
  runs: RunRecord[];
  baseId: string | null;
  candidateId: string | null;
  comparison: RunComparison | null;
  sampleBoard?: boolean;
}): string {
  const option = (run: RunRecord, selected: string | null): Html => {
    const mark = run.id === selected ? raw(" selected") : raw("");
    const source = [run.is_mock ? "mock" : "", run.is_sample ? "scripted" : ""]
      .filter((part) => part.length > 0)
      .join(" ");
    return html`<option value="${run.id}" ${mark}>
      ${source || "uploaded"} ${run.variant ?? run.agent} ${run.id.slice(0, 8)}
    </option>`;
  };
  const base = input.runs.find((run) => run.id === input.baseId);
  const candidate = input.runs.find((run) => run.id === input.candidateId);
  const samplePair =
    input.baseId === SAMPLE_BASELINE_ID && input.candidateId === SAMPLE_CANDIDATE_ID;
  const scriptedPair = Boolean((base?.is_mock && candidate?.is_mock) || samplePair);
  const regressed = input.comparison?.shared.filter((row) => row.passRegressed) ?? [];
  const ordered = input.comparison
    ? [...input.comparison.shared].sort((left, right) => {
        if (left.passRegressed !== right.passRegressed) return left.passRegressed ? -1 : 1;
        return left.taskId.localeCompare(right.taskId);
      })
    : [];
  const body = html`
    <h1>Compare</h1>
    <p class="lede">${scriptedPair ? NO_LIVE_MODEL : "Compare two stored runs."}</p>
    ${
      samplePair
        ? html`<p>
            Baseline <span class="mono">${SAMPLE_BASELINE_ID}</span> (mock / scripted, reference)
            against candidate <span class="mono">${SAMPLE_CANDIDATE_ID}</span> (mock / scripted,
            incomplete) on the same fixtures. Stored samples are mock.
          </p>`
        : ""
    }
    ${harnessNote(scriptedPair, false)}
    <p class="note">
      A regression is a case that went from Passed to Failed, or a composite drop of at least 0.05.
      The Change column shows which tasks passed or failed.
    </p>
    ${
      samplePair
        ? html`<p class="note">
              For work in your host, ask: “${HOST_COMPARE_PROMPT}” Compare on the site install page
              handles paired evidence. It does not import the runner or claim to run hidden tests.
            </p>
            <p class="note">
              <a href="https://codebyben.dev/plugin">Compare on the verified site install page</a>
            </p>`
        : ""
    }
    ${
      input.comparison
        ? html`${samplePair ? heldTable(regressed) : caseTable("Cases that went from Passed to Failed.", regressed)}
            <section class="stats">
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
            ${caseTable("Every shared case. The change column names the result in text.", ordered)}`
        : input.baseId || input.candidateId
          ? html`<p class="note">Choose two stored runs.</p>`
          : ""
    }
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
