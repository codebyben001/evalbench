# evalbench

## In the release path

This tool has one job on the [release path](https://codebyben.dev/path): Hold a candidate that regresses on hidden tests. Before it: Hold grades the release patches. After it: a person decides whether the migration may ship. The samples are scripted. The published sample is a scripted fixture. The local sandbox is not isolation. No live model was scored. The combined command is `node catalog/release-path.mjs` in the codebyben.dev repository.

The active product is one skill from `codebyben001/codebyben.dev`. For a new task, open Compare on the [verified site install page](https://codebyben.dev/plugin). Ask: “Compare these two saved runs by task. Show regressions first.” The site skill handles paired evidence. It does not import the runner, claim to run hidden tests, start this repository, upload the person’s work here, or require this checkout. Skills deliver instructions and bundled static resources. They do not install a CLI, provision a Worker or run a checkout. Public marketplace commands still install v1 until a separately approved release. Do not treat v2 as already live.

Source for this repository stays at [github.com/codebyben001/evalbench](https://github.com/codebyben001/evalbench). Keep these pages reachable: [codebyben.dev/plugin](https://codebyben.dev/plugin), [codebyben.dev/evalbench](https://codebyben.dev/evalbench), [codebyben.dev/docs/evalbench](https://codebyben.dev/docs/evalbench), [codebyben.dev/agents/evalbench](https://codebyben.dev/agents/evalbench), [evalbench.codebyben.dev](https://evalbench.codebyben.dev), and the [seeded comparison](https://evalbench.codebyben.dev/compare?base=11111111-1111-4111-8111-111111111111&candidate=22222222-2222-4222-8222-222222222222).

## Sample comparison

Baseline `11111111-1111-4111-8111-111111111111` (mock / scripted, reference) against candidate `22222222-2222-4222-8222-222222222222` (mock / scripted, incomplete) on the same fixtures. Two cases go from Passed to Failed: `json-pointer` and `semver-compare`. `json-pointer` is held because the incomplete mock skipped RFC 6901 unescape order. `semver-compare` is held because the incomplete mock ignored pre-release precedence. Stored samples are mock.

Comparison view: `/compare?base=11111111-1111-4111-8111-111111111111&candidate=22222222-2222-4222-8222-222222222222`

The table writes `Passed` and `Failed` in text. Color is not the signal.

Hidden tests are withheld from the agent's workspace. Grading runs in the sandbox after the agent finishes. Real scores are not shown until isolated grading exists.

The public hostname always uses sample mode. Source then lists only those two mock seed runs on HTML and JSON routes, including direct-id lookups. Extra stored rows stay in the database and are not shown. A missing seed yields a clear unavailable response. The board does not fall back to another run and does not mutate stored data. This source change is not a production switch. A person decides production. Passing checks grant no release authority.

## Reproduce the example

One command reruns both scripted mock agents and prints the comparison. It does not call a model. The local sandbox is a working directory, not the isolation boundary, so this output is not a real score.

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
  jsonl --> privateUpload["Private authenticated upload"]
  privateUpload --> d1[("D1")]
  d1 --> board["Workers dashboard"]
```

Details, including the Cloudflare Sandbox option, are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Existing integrations

Requires Node 22 and pnpm 10. These commands are for an existing checkout. A new Compare task does not need them.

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

`pnpm db:setup` applies the D1 migrations locally, including the mock sample. The local dashboard defaults to `BOARD_MODE=sample`.

A separately operated private origin may set `BOARD_MODE=private`. Private operators keep authenticated uploads. The public hostname `evalbench.codebyben.dev` stays in sample mode even if that var is set.

Upload uses an environment variable, not a flag, and only against a private origin:

```bash
EVALBENCH_UPLOAD_TOKEN=... EVALBENCH_UPLOAD_ENDPOINT=https://private-evalbench.example \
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

Hidden tests are withheld from the agent's workspace. During a run they are copied in only after the diff is captured, and a fixture that already contains `test/hidden` is rejected. Readers of this repository can see them. Grading then runs in the sandbox, apart from the agent. Real scores are not shown until isolated grading exists. The [fixture](#reproduce-the-example) command above is the scripted sample, and it is not a real score.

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

Server-rendered HTML, no client JavaScript. `BOARD_MODE` defaults to `sample`. The overview leads with the two changed task ids, prior and current outcomes, and why each is held. Other pages: runs, a run with cases and the patch, a task across runs, a leaderboard of the mock sample, and compare. Every listed sample is labeled mock. Seeded runs are also labeled scripted. The pages state: No live model was scored.

In sample mode, `POST /api/runs` is rejected before the request body is read or credentials are resolved. A token cannot enable public uploads. On a private origin, `POST /api/runs` requires `Authorization: Bearer` matching the `UPLOAD_TOKEN` secret. The body is validated against the same schema the runner writes. A mock agent with `isMock: false` is rejected. Clients cannot set the sample flag. Public routes are rate-limited. Private uploads also have a per-address and global hourly counter in D1.

## Design decisions

- One TypeScript codebase for the scorer and the dashboard, so the formula cannot drift between them.
- API agents have no shell. The harness runs the tests. A shell tool would make the hidden tests readable and the network policy optional.
- The local sandbox is opt-in and prints a warning. It is not isolation. Docker is the default isolated path a contributor can run: no network, 512 MB, one CPU, 128 processes, all capabilities dropped, read-only root, a tmpfs on `/tmp`, and the workspace mounted for the host user.
- No bundled model prices. A wrong price is worse than a null cost.
- The sample is produced by `pnpm sample` and committed as JSONL plus a D1 migration. The dashboard does not write on GET.
- The production `database_id` in git is the nil UUID. The `preview` environment pins the existing `evalbench` database. The config comment describes the historical deploy setup, which is now blocked.
- Public evidence stays bounded to the two mock seeds. Private uploads remain a separate path. No database migration or production cleanup is part of this change.

## Deploy

Workers Builds publishes main. The Worker named `evalbench` serves `evalbench.codebyben.dev`. A documentation-only merge can still trigger the hosted build. **Production is on hold.** The historical build command sets `EVALBENCH_D1_REMOTE=1`; setup now refuses it, even with cached deploy artifacts or credentials. The legacy D1 ID selector and deploy-config writer also stop. Use `pnpm db:setup` only for local development.

Both `pnpm db:setup` (noninteractive) and `pnpm --dir dashboard db:migrate` (interactive) use the reviewed `dashboard/wrangler.jsonc` and the existing default local persistence root `dashboard/.wrangler/state`. The guard refuses linked or nonregular config, SQL and D1 storage paths and observed directory or migration changes. It inspects only D1 path metadata, never SQLite contents or other Wrangler products’ state. Stable new local SQL can be exercised here, but the production preflight remains frozen. These checks are not a sandbox against hostile concurrent changes; use an isolated checkout. Direct manual Wrangler commands bypass them.

Run `pnpm release:preflight` for an offline comparison of the reviewed Worker configuration, migration files and dependency lock. It does not contact Cloudflare or approve a deployment. Missing, ambiguous or unverified production identities and migration-ledger state require a separate reviewed existing-resource gate, not a setup fallback. Before any production merge, verify the existing account, Worker, route, D1 database and migration ledger, obtain explicit authorization, and review the external production trigger. Direct Wrangler commands bypass this repository check. Keep production config and migrations unchanged until that separate review.

The custom domain route requires the `codebyben.dev` zone on that account. `https://evalbench.codebyben.dev` currently serves the board.

`BOARD_MODE` is `sample` by default. The public hostname always uses sample mode. After a private origin is operated separately, set the upload secret out of band:

```bash
pnpm --dir dashboard exec wrangler secret put UPLOAD_TOKEN
```

Until that secret exists on a private origin, private uploads return 503. The seeded sample still renders in sample mode without that secret.

Resources: Worker `evalbench`, D1 database `evalbench`, rate-limit namespaces `1001` (reads, 120 per 60 seconds) and `1002` (uploads, 15 per 60 seconds). The platform limits are approximate and per location. The D1 counters are 30 uploads per address per hour and 120 globally, both configurable as Worker vars.

## Preview

The Wrangler environment `preview` publishes Worker `evalbench-preview` on `workers.dev`. It has no route and no custom domain. Its `DB` binding is the existing D1 database `evalbench` (`071e8735-bec3-4177-ba18-1a698db64220`). Preview stays in sample mode.

Remote preview migrations are not part of setup or testing. The preview binding is an existing database; do not infer that it is isolated or that its migration ledger is current. The seeded comparison view is `/compare?base=11111111-1111-4111-8111-111111111111&candidate=22222222-2222-4222-8222-222222222222`.

Check the bundle without deploying:

```bash
pnpm --dir dashboard exec wrangler deploy --dry-run --env preview
```

When the secret `PREVIEW_PASSWORD` is set, every request requires HTTP Basic Auth as user `preview`. The password is compared in constant time. Responses then send `X-Robots-Tag: noindex, nofollow`. Set the secret with `pnpm --dir dashboard exec wrangler secret put PREVIEW_PASSWORD --env preview`. When the secret is unset, the gate is off. While it is on, the `Authorization` header is the Basic credential, so a bearer upload cannot share that request.

Published samples are invented and scripted. No live model was scored. The migration stays BLOCK because its checkpoint is stale. A person decides production.

## License

MIT. Copyright 2026 CodeByBen.
