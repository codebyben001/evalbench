# evalbench

## In the release path

This tool has one job on the [release path](https://codebyben.dev/path): Hold a candidate that regresses on hidden tests. Before it: Hold grades the release patches. After it: a person decides whether the migration may ship. The samples are scripted. The published sample is a scripted fixture. The local sandbox is not isolation. No live model was scored. The combined command is `node catalog/release-path.mjs` in the codebyben.dev repository.

evalbench runs a coding agent against a declarative task, in a sandbox, and keeps the score.

A task is a fixture repository, an instruction, hidden tests, and a rubric. The runner executes one of several agent adapters, diffs the workspace before the hidden tests are applied, and records pass rate, diff size, tokens, cost, latency, and an optional judge. Results are JSONL. A Cloudflare Worker stores uploads in D1 and renders a dashboard: leaderboards, per-task drill-down, run comparison, and regression detection.

The board at [evalbench.codebyben.dev](https://evalbench.codebyben.dev) stores three mock runs. The seeded pair stays labeled **mock** / **scripted**: `11111111-1111-4111-8111-111111111111` (reference) and `22222222-2222-4222-8222-222222222222` (incomplete). Run `4849bd12-2e43-4ed2-8190-3232a72ba63a` is labeled **mock**. The scripted badge is absent on that run. The live overview banner says every stored run is mock, and that not every stored run is labeled scripted. The live run page for that mock says this run is not labeled scripted. No live model was scored.

Deployed commit: `acc633b`. Workers Builds published that commit. Dashboard source labels a mock run without the sample flag as mock, and it says every stored run is mock / scripted only when every stored run has the scripted badge. The live board shows those labels.

## Sample comparison

Baseline `11111111-1111-4111-8111-111111111111` (mock / scripted, reference) against candidate `22222222-2222-4222-8222-222222222222` (mock / scripted, incomplete) on the same fixtures. Two cases go from Passed to Failed: `json-pointer` and `semver-compare`.

Comparison view: `/compare?base=11111111-1111-4111-8111-111111111111&candidate=22222222-2222-4222-8222-222222222222`

The table writes `Passed` and `Failed` in text. Color is not the signal.

Hidden tests are withheld from the agent's workspace. Grading runs in the sandbox after the agent finishes. Real scores are not shown until isolated grading exists.

<a id="fixture"></a>

## Fixture

One command reruns both scripted mock agents on the local sandbox and prints the comparison. It does not call a model. The local sandbox is a working directory, not the isolation boundary, so this output is not a real score.

```bash
pnpm fixture
```

Expected output:

```
No live model was scored.
baseline 11111111-1111-4111-8111-111111111111 mock scripted reference
candidate 22222222-2222-4222-8222-222222222222 mock scripted incomplete
Passed -> Failed json-pointer
Passed -> Failed semver-compare
regressions 2
```

The two scripted regressions are expected. The command also checks every task ID and
outcome against the committed mock JSONL samples, even if the regression list is
unchanged. For example, removing a passing task from both runs now exits with
status 1 and names the missing task on stderr.

To save the per-task evidence locally, run:

```bash
pnpm --silent fixture --evidence > fixture-evidence.json
```

A completed comparison writes JSON with status `match` (exit 0) or `drift` (exit 1).
Inspect `runs.baseline` and `runs.candidate` for expected and observed outcomes.
A match means the mock behaved as scripted. It does not certify a candidate for release.

## Scope

In scope: declarative JavaScript tasks, adapters for a mock agent, OpenAI-compatible chat, Anthropic Messages, and a CLI argv runner, a Docker sandbox, scoring, JSONL, and the Workers dashboard. The committed sample is the two mock / scripted runs above. Hidden tests stay out of the agent workspace until grading.

Out of scope: live model scores. No live model was scored. Real scores are not shown until a run is graded in the isolated sandbox. The Cloudflare Sandbox product is described in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and is not an adapter in this repository. This dashboard does not rank models.

## Why

Agent evaluations go wrong in a few repeatable ways. The agent sees the tests it will be graded on. The score treats a partial test pass as a task pass. Cost is a hardcoded price list that goes stale. A single judge call is reported as agreement. A dashboard mixes a scripted baseline into a model leaderboard. evalbench is the harness that refuses those shortcuts, with the refusal checked by tests.

## Architecture

```mermaid
flowchart LR
  tasks["Declarative tasks"] --> runner["Runner"]
  adapters["Agent adapter"] --> runner
  runner --> sandbox["Sandbox"]
  sandbox --> scorer["Scorer"]
  scorer --> jsonl["JSONL"]
  jsonl --> upload["Authenticated upload"]
  upload --> d1[("D1")]
  d1 --> board["Workers dashboard"]
```

Details, including the Cloudflare Sandbox option, are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Quickstart

Requires Node 22 and pnpm 10.

```bash
pnpm install
pnpm evalbench -- run --sandbox local --agent mock --out /tmp/evalbench.jsonl
```

`--sandbox local` executes the agent and the hidden tests on this machine. It is a working directory, not an isolation boundary. The default sandbox is Docker (`node:22-bookworm-slim`, no network, read-only root, dropped capabilities). Docker must be running for that default.

```bash
pnpm evalbench -- run --agent mock --task paginate
pnpm db:setup
pnpm dev:dashboard
```

`pnpm db:setup` applies the D1 migrations locally, including the mock sample. The dev server then serves the same board the deployment serves.

Upload uses an environment variable, not a flag:

```bash
EVALBENCH_UPLOAD_TOKEN=... EVALBENCH_UPLOAD_ENDPOINT=https://evalbench.codebyben.dev \
  pnpm evalbench -- upload /tmp/evalbench.jsonl
```

Copy `.env.example` for the variable names. API keys stay on the host. The sandbox process does not receive them.

## Builtin tasks

Ten JavaScript tasks live in `tasks/`. Each fixture is wrong. The reference solution passes the hidden tests. `semver-compare` and `json-pointer` also have an incomplete solution so a second mock run can show regressions.

| Task               | What the fixture gets wrong                                        |
| ------------------ | ------------------------------------------------------------------ |
| `paginate`         | Treats page as 0-indexed                                           |
| `parse-duration`   | Throws instead of parsing                                          |
| `retry-backoff`    | Retries too often, sleeps 0, ignores `shouldRetry`                 |
| `csv-format`       | Does not quote fields the way RFC 4180 requires                    |
| `semver-compare`   | Ignores prerelease precedence                                      |
| `stable-dedupe`    | Keeps the last value instead of the first                          |
| `json-pointer`     | Skips escape decoding. Decode `~1` to `/` first, then `~0` to `~`. |
| `token-bucket`     | Floors elapsed time and does not cap the bucket                    |
| `html-escape`      | Escapes only `<` and `>`                                           |
| `interval-overlap` | Treats touching half-open endpoints as overlap                     |

Hidden tests are withheld from the agent's workspace. During a run they are copied in only after the diff is captured, and a fixture that already contains `test/hidden` is rejected. Readers of this repository can see them. Grading then runs in the sandbox, apart from the agent. Real scores are not shown until isolated grading exists. The [fixture](#fixture) command above is the scripted sample, and it is not a real score.

## Scoring

A task passes only when every hidden test passes. Zero tests is not a pass.

When a judge ran, the composite is `testsWeight × passRate + rubricWeight × (rubricScore / 4)`, with the task's weights (0.75 and 0.25 on the builtin suite). Rubric scores are integers from 0 to 4. The reported rubric score is the lower median of the judge samples. Agreement is `unanimousRate` and `withinOneRate` across those samples. Agreement is not ground truth.

When no judge ran, the composite is the pass rate and the recorded weights become tests 1, rubric 0.

Cost is null unless the caller supplies a pricing file that lists that model. Incomplete token counts cannot carry a cost. A run with any unknown cost has no total. Latency is reported and is not a regression.

A regression, when comparing a base run to a candidate, is a task that passed and then failed, or a composite drop of at least 0.05.

## Agents

| Adapter     | What it does                                                                               |
| ----------- | ------------------------------------------------------------------------------------------ |
| `mock`      | Copies a prepared solution. `reference` or `incomplete`. Always `isMock`.                  |
| `openai`    | OpenAI-compatible chat completions. File tools only: list, read, write, finish.            |
| `anthropic` | Anthropic Messages API. The same file tools.                                               |
| `cli`       | Runs an argv array in the sandbox. No shell. Token counts are incomplete, so cost is null. |

The default judge is the mock judge when the agent is mock, and no judge otherwise. An API judge is opt-in so a run does not spend money you did not ask it to spend.

## Dashboard

Server-rendered HTML, no client JavaScript. The overview leads with the scripted sample comparison. Other pages: runs, a run with cases and the patch, a task across runs, a leaderboard split into uploaded and mock, and compare. The mock table is headed mock / scripted when every mock run is seeded. Every mock run is labeled mock. Every seeded run is also labeled scripted. A mock upload without the sample flag is labeled mock. The collection banner says every stored run is mock / scripted only when every stored run has the scripted badge. The live board also stores one mock run without the scripted badge. The pages state: No live model was scored.

`POST /api/runs` requires `Authorization: Bearer` matching the `UPLOAD_TOKEN` secret. The body is validated against the same schema the runner writes. A mock agent with `isMock: false` is rejected. Clients cannot set the sample flag. Reads are public. Public routes are rate-limited, and uploads also have a per-address and global hourly counter in D1.

## Design decisions

- One TypeScript codebase for the scorer and the dashboard, so the formula cannot drift between them.
- API agents have no shell. The harness runs the tests. A shell tool would make the hidden tests readable and the network policy optional.
- The local sandbox is opt-in and prints a warning. Docker is the default isolation: no network, 512 MB, one CPU, 128 processes, all capabilities dropped, read-only root, a tmpfs on `/tmp`, and the workspace mounted for the host user.
- No bundled model prices. A wrong price is worse than a null cost.
- The sample is produced by `pnpm sample` and committed as JSONL plus a D1 migration. The dashboard does not write on GET.
- The production `database_id` in git is the nil UUID. `scripts/setup-d1.sh` writes the real id into an untracked deploy config. The `preview` environment pins the existing `evalbench` database.

## Deploy

Workers Builds publishes main. The Worker named `evalbench` serves `evalbench.codebyben.dev`.

The custom domain route requires the `codebyben.dev` zone on that account. `https://evalbench.codebyben.dev` currently serves the board.

After the first deploy, set the upload secret out of band:

```bash
pnpm --dir dashboard exec wrangler secret put UPLOAD_TOKEN
```

Until that secret exists, uploads return 503 and the seeded sample still renders.

Resources: Worker `evalbench`, D1 database `evalbench`, rate-limit namespaces `1001` (reads, 120 per 60 seconds) and `1002` (uploads, 15 per 60 seconds). The platform limits are approximate and per location. The D1 counters are 30 uploads per address per hour and 120 globally, both configurable as Worker vars.

## Preview

The Wrangler environment `preview` publishes Worker `evalbench-preview` on `workers.dev`. It has no route and no custom domain. Its `DB` binding is the existing D1 database `evalbench` (`071e8735-bec3-4177-ba18-1a698db64220`).

Seed that database with the scripted sample. The migration is idempotent (`INSERT OR IGNORE`), and Wrangler applies each migration once:

```bash
pnpm --dir dashboard exec wrangler d1 migrations apply evalbench --remote --env preview
```

After that seed, and with no other runs stored, the comparison view is `/compare?base=11111111-1111-4111-8111-111111111111&candidate=22222222-2222-4222-8222-222222222222`.

Check the bundle without deploying:

```bash
pnpm --dir dashboard exec wrangler deploy --dry-run --env preview
```

When the secret `PREVIEW_PASSWORD` is set, every request requires HTTP Basic Auth as user `preview`. The password is compared in constant time. Responses then send `X-Robots-Tag: noindex, nofollow`. Set the secret with `pnpm --dir dashboard exec wrangler secret put PREVIEW_PASSWORD --env preview`. When the secret is unset, the gate is off. While it is on, the `Authorization` header is the Basic credential, so a bearer upload cannot share that request.

## License

MIT. Copyright 2026 CodeByBen.
