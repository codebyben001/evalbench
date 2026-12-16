# evalbench

evalbench runs a coding agent against a declarative task, in a sandbox, and keeps the score.

A task is a fixture repository, an instruction, hidden tests, and a rubric. The runner executes one of several agent adapters, diffs the workspace before the hidden tests are applied, and records pass rate, diff size, tokens, cost, latency, and an optional judge. Results are JSONL. A Cloudflare Worker stores uploads in D1 and renders a dashboard: leaderboards, per-task drill-down, run comparison, and regression detection.

The board at [evalbench.codebyben.dev](https://evalbench.codebyben.dev) is seeded with a real local run of the deterministic mock agent. That run is labeled **mock** and **sample**. It is a harness fixture so the dashboard is inspectable. It is not a model benchmark, and the UI says so on every page that shows it.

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

| Task               | What the fixture gets wrong                        |
| ------------------ | -------------------------------------------------- |
| `paginate`         | Treats page as 0-indexed                           |
| `parse-duration`   | Throws instead of parsing                          |
| `retry-backoff`    | Retries too often, sleeps 0, ignores `shouldRetry` |
| `csv-format`       | Does not quote fields the way RFC 4180 requires    |
| `semver-compare`   | Ignores prerelease precedence                      |
| `stable-dedupe`    | Keeps the last value instead of the first          |
| `json-pointer`     | Does not unescape `~0` and `~1` in that order      |
| `token-bucket`     | Floors elapsed time and does not cap the bucket    |
| `html-escape`      | Escapes only `<` and `>`                           |
| `interval-overlap` | Treats touching half-open endpoints as overlap     |

The hidden tests ship in this public repository. During a run they are copied into the workspace only after the diff is captured, and a fixture that already contains `test/hidden` is rejected. Readers of the repo can see them. They are hidden from the agent, not secret from you.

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

Server-rendered HTML, no client JavaScript. Pages: overview, runs, a run with cases and the patch, a task across runs, a leaderboard split into uploaded and mock, and compare.

`POST /api/runs` requires `Authorization: Bearer` matching the `UPLOAD_TOKEN` secret. The body is validated against the same schema the runner writes. A mock agent with `isMock: false` is rejected. Clients cannot set the sample flag. Reads are public. Public routes are rate-limited, and uploads also have a per-address and global hourly counter in D1.

## Design decisions

- One TypeScript codebase for the scorer and the dashboard, so the formula cannot drift between them.
- API agents have no shell. The harness runs the tests. A shell tool would make the hidden tests readable and the network policy optional.
- The local sandbox is opt-in and prints a warning. Docker is the default isolation: no network, 512 MB, one CPU, 128 processes, all capabilities dropped, read-only root, a tmpfs on `/tmp`, and the workspace mounted for the host user.
- No bundled model prices. A wrong price is worse than a null cost.
- The sample is produced by `pnpm sample` and committed as JSONL plus a D1 migration. The dashboard does not write on GET.
- The D1 id in git is the nil UUID. `scripts/setup-d1.sh` writes the real id into an untracked deploy config.

## Deploy

GitHub Actions deploys on push to `main` when both `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set. If either secret is missing, the deploy job skips. The workflow creates the D1 database `evalbench` if needed, applies migrations, and runs `wrangler deploy` for the Worker named `evalbench` on `evalbench.codebyben.dev`.

The custom domain route requires the `codebyben.dev` zone on that account. Until the secrets exist, nothing is deployed from CI.

After the first deploy, set the upload secret out of band:

```bash
pnpm --dir dashboard exec wrangler secret put UPLOAD_TOKEN
```

Until that secret exists, uploads return 503 and the seeded sample still renders.

Resources: Worker `evalbench`, D1 database `evalbench`, rate-limit namespaces `1001` (reads, 120 per 60 seconds) and `1002` (uploads, 15 per 60 seconds). The platform limits are approximate and per location. The D1 counters are 30 uploads per address per hour and 120 globally, both configurable as Worker vars.

## Roadmap

Parallel task runs. An optional tool that reveals the visible tests and not the hidden ones. A Durable Object for a strict global rate limit, since the Workers rate-limit binding is per location. An authenticated way to delete a run. Tasks in languages other than JavaScript.

## License

MIT. Copyright 2026 Hassen.
