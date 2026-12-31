# Architecture

evalbench is a pnpm workspace.

| Package           | Role                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------ |
| `packages/core`   | Schemas, scoring, agreement, regression, leaderboard, pricing, honesty copy. No Node APIs. |
| `packages/runner` | Sandboxes, agent adapters, hidden-test install, git diff, TAP parsing.                     |
| `packages/cli`    | `evalbench run` and `evalbench upload`.                                                    |
| `dashboard`       | Cloudflare Worker. Server-rendered HTML and the JSON API over D1.                          |
| `tasks`           | The builtin suite.                                                                         |
| `scripts`         | Sample generation, D1 setup, the check that git still has the nil database id.             |

Harness version is `0.1.0` (`HARNESS_VERSION`). A stored run records the version that produced it.

## Run sequence

```mermaid
sequenceDiagram
  participant CLI
  participant Runner
  participant Sandbox
  participant Agent
  participant Scorer
  CLI->>Runner: load suite, open sandbox
  Runner->>Sandbox: copy fixture, git snapshot
  Runner->>Agent: instruction and file tools, or argv
  Agent->>Sandbox: write files
  Runner->>Sandbox: git diff
  Note over Runner: diff is captured before hidden tests exist
  Runner->>Sandbox: install hidden tests, node --test
  Runner->>Scorer: TAP, diff, usage, optional judge
  Scorer->>CLI: one JSONL line per task
```

`loadSuite` reads `suite.json` and each task directory. Paths are resolved and rejected if they escape the suite root. A fixture that already contains `test/hidden` aborts the task. After the agent returns, `git diff` runs with `core.hooksPath=/dev/null` and empty global and system git configs, so a hook planted by the agent does not run. Then `installHiddenTests` deletes `test/hidden` and writes the official files. The test command is `node --test --test-reporter=tap`. Empty TAP becomes a harness failure, not a pass.

The agent process environment is a clean `PATH`, `HOME`, `TMPDIR`, and `LANG`. It is not `process.env`, so `OPENAI_API_KEY` on the host is not visible inside the sandbox.

## Tasks

`task.json` is validated by `taskSchema`. Weights must sum to 1. Rubric weights must sum to 1. Ids are slugs. The builtin tasks are JavaScript, ES modules, with a `test/visible.test.js` the instruction may mention and a `hidden/hidden.test.js` the agent does not receive.

The mock agent copies `reference/` into the workspace. For variant `incomplete`, it copies `reference-incomplete/` when that directory exists and `reference/` otherwise. Only `semver-compare` and `json-pointer` have an incomplete tree. Both fail their hidden tests and pass their visible tests. A visible suite would not catch them.

## Adapters

OpenAI-compatible and Anthropic adapters share a tool surface: `list_files`, `read_file`, `write_file`, `finish`. Paths go through `resolveInside`, which rejects `..`, absolute paths, and symlink escapes. There is no shell tool. The model cannot run the hidden tests because they are not in the workspace yet, and it cannot install packages because the Docker sandbox has no network.

The CLI adapter receives an argv array. `tokenizeCommand` splits a command string without invoking a shell. Unquoted `;|&`$<>`and newlines are rejected. Characters inside quotes become literal arguments.`spawn` is called with that argv. Usage is marked incomplete, so the scorer stores a null cost.

The mock adapter does not call a model. `isMock` is true and the schema rejects a mock run that claims otherwise.

## Sandboxes

`LocalSandbox` is a temporary directory on the host. The CLI warns when it is selected. Use it for the mock agent and for development. Do not point an untrusted model at it.

`DockerSandbox` starts `node:22-bookworm-slim` (overridable, with an image-name allowlist) and then execs further commands in that container:

- `--network none`
- `--memory 512m` and the same swap cap
- `--cpus 1`
- `--pids-limit 128`
- `--cap-drop ALL`
- `--security-opt no-new-privileges:true`
- `--read-only` with a 64 MB tmpfs on `/tmp`
- the workspace mounted at `/workspace`, owned by the host uid and gid

Arguments are an argv array. The container name is `evalbench-` plus a random suffix. This is a practical sandbox, not a claim of perfect isolation: a kernel bug, a Docker daemon misconfiguration, or a mount of a sensitive host path would still matter. The workspace path is checked so it cannot smuggle extra mount options via `:`.

### Cloudflare Sandbox

evalbench does not ship a Cloudflare Sandbox adapter.

The current stable package is `@cloudflare/sandbox` on Cloudflare Containers. A Worker holds a `Sandbox` binding, obtains an instance with `getSandbox(env.Sandbox, id)`, and runs `await sandbox.exec(command)`. `exec` takes a command string and resolves when the command finishes, with stdout, stderr, and exit code. Sessions preserve the working directory across commands. Credentials stay on the Worker. The container should receive only the non-secret environment it needs. Do not mix the stable package with a `cloudflare/sandbox:next` image. New projects may prefer `@cloudflare/sandbox@next`. That preview API is a different line from the stable package.

The runner stays outside the Worker. A builtin task allows 60 seconds for the agent and 20 seconds for scoring, and a suite is sequential. That does not fit a Worker request. Docker on the runner is the isolated grading path a contributor can execute without a Cloudflare account. evalbench does not ship a Cloudflare Sandbox adapter. The `Sandbox` interface is copy the fixture in, exec the agent or the file-tool loop, diff, install hidden tests, exec `node --test`, and dispose the instance. The scorer does not move.

## Scoring

Implemented once in `packages/core` and imported by the runner and, through the stored numbers, displayed by the dashboard. The upload schema recomputes pass rate, composite, rubric weight, and the mock flag, and rejects a body that disagrees. A client cannot submit a prettier number than the formula allows.

Judge samples are repeated calls. The reported score for a criterion is `sorted[floor((n - 1) / 2)]`, the lower median. The mock judge returns two identical samples derived from whether the hidden tests passed, and its rationale says it is not an LLM judgment. An API judge sees the patch and the rubric prompts. It does not see hidden tests or the test outcome.

`pricing.example.json` uses the fictional model id `example-model` so the file shows the shape without quoting a vendor price.

## Storage

JSONL is one object per line: `{ run, result }`. Every line in a file must share one run header. `parseJsonl` enforces that before upload.

D1 tables are `runs`, `task_results`, and `upload_buckets`. Migrations:

1. `0001_init.sql` creates the tables.
2. `0002_sample.sql` inserts the two mock runs with `is_sample = 1` and `is_mock = 1`.

`0002_sample.sql` is generated by `pnpm sample`, which runs the mock agent locally twice with pinned ids. Both runs are mock / scripted. No live model was scored. `pnpm fixture` reruns that pair and prints the comparison. Its expected output is in the README under the `fixture` anchor.

- `11111111-1111-4111-8111-111111111111` reference, all 10 tasks pass
- `22222222-2222-4222-8222-222222222222` incomplete, `semver-compare` and `json-pointer` go from Passed to Failed

Hidden tests are withheld from the agent workspace until grading. The sample command uses the local sandbox, so those rows are not real scores. Real scores are not shown until isolated grading exists. Uploads insert with `is_sample = 0` and use `INSERT` rather than the migration's `INSERT OR IGNORE`. A repeated upload of the same run id and the same task ids returns 200 with `deduped: true`. The same id with different tasks returns 409.

The top-level `database_id` is `00000000-0000-0000-0000-000000000000`. `scripts/check-no-hardcoded-ids.mjs` fails CI if that changes or if any other UUID appears besides the preview environment's database id `071e8735-bec3-4177-ba18-1a698db64220`. That preview environment is Worker `evalbench-preview`, `workers_dev` true, `routes` empty, and the existing `DB` binding. The historical remote D1 setup, ID selector and config writer now refuse, even if an old gitignored deploy config is present. `pnpm db:setup` and the dashboard migration alias apply local migrations only, with the reviewed absolute config and existing default persistence root; the guard rejects linked and nonregular inputs and checks D1 path metadata without reading database contents. The offline release preflight checks the exact reviewed configuration, migration files and lockfile; it does not prove existing provider identities or migration-ledger state. A separately reviewed external trigger and authorized existing-resource gate are required before a production merge or preview migration.

## Dashboard

`dashboard/src/index.ts` is the Worker. HTML is built with an escaping tagged template. The content security policy is `default-src 'none'` with inline styles, because there is no script. Security headers include `nosniff`, `no-referrer`, `DENY` framing, and `cache-control: no-store`.

Honesty strings live in `packages/core/src/honesty.ts` and the pages render those constants. The client does not supply the banner text. Seeded mock runs show the mock / scripted notice. A mock upload without the sample flag shows the mock notice and is not labeled scripted. Other uploads show that a token proves the sender, not that a model produced the run. The leaderboard is two tables. The mock table is headed mock / scripted when every mock run is seeded.

`CF-Connecting-IP` is the only address used for limits, and only when it matches a short IP pattern. `X-Forwarded-For` is ignored. The Workers rate-limit bindings are approximate and per location. Uploads additionally increment D1 counters, per address and global, inside the current hour. A missing `UPLOAD_TOKEN` disables uploads with 503. Comparison uses SHA-256 of both token strings and a constant-time compare when the runtime provides one.

Observability logs and traces are enabled at sampling rate 1. The request log is method, path, and status. The authorization header is not logged.

## Tests

`packages/core` tests the formula, agreement, regression, leaderboard, pricing, and schema rejection. `packages/runner` tests path escapes, symlink escapes, the clean environment, the command tokenizer, Docker argv, git hooks, TAP, redaction, URL joining, scripted API agents and judges, the CLI agent, and both full mock-agent passes over the builtin suite. `packages/cli` tests help, the token flag rejection, and one real mock task written to JSONL. The dashboard tests run in the Workers Vitest pool with the migrations applied, and cover the sample pages, the seeded comparison, the preview gate, XSS escaping, upload auth, mock spoofing, the D1 upload cap, and the ignored forwarding header.
