# Contributing

Thanks for looking. The useful change is one that keeps a score honest.

## Setup

Node 22 (see `.nvmrc`) and pnpm 10. The package manager is pinned in `package.json`.

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:coverage
pnpm check:ids
```

`pnpm test` is the same tests without the coverage thresholds. CI runs the coverage script.

A local dashboard:

```bash
pnpm db:setup
pnpm dev:dashboard
```

That applies migrations to local D1, including the mock sample. The dashboard’s `pnpm --dir dashboard db:migrate` alias uses the same local-only guard without forcing confirmations. Use the reviewed config and real, unlinked local storage; neither command authorizes production. Do not point an untrusted agent at `--sandbox local`.

## Adding a task

Create `tasks/<id>/` with:

- `task.json` matching `taskSchema` in `packages/core`
- `fixture/` containing the broken project, including `test/visible.test.js`, and not containing `test/hidden`
- `hidden/hidden.test.js`
- `reference/` with a solution that passes both visible and hidden tests

Add the id to `tasks/suite.json`. If you want the incomplete mock run to fail the task, add `reference-incomplete/` as well and update the expected failure list in `packages/runner/test/suite.test.ts` and `scripts/generate-sample.ts`. Then regenerate the committed sample:

```bash
pnpm sample
```

The sample command runs the mock agent. Commit the JSONL files and `dashboard/migrations/0002_sample.sql` together. Do not hand-edit those files to change a pass into a fail or to remove the mock / scripted wording. `pnpm fixture` reruns the pair and prints the comparison recorded in the README.

Hidden tests in this repository are public. Write them so they still mean something when the fixture's visible tests pass and the interesting cases are only in `hidden/`.

## Agents and sandboxes

Scripted `fetch` tests belong in `packages/runner/test`. Do not call a live model from CI. A pricing file is never committed with real vendor prices; `pricing.example.json` stays a shape example.

Docker argv changes belong next to `dockerRunArgs` and its test. Do not add a shell flag that joins a string and passes it to `sh -c`.

## Dashboard

Worker types come from `pnpm --dir dashboard types`, which runs `wrangler types --include-runtime false`. Bindings live in `dashboard/wrangler.jsonc`. The `UPLOAD_TOKEN` secret is declared in `dashboard/src/secrets.d.ts` because Wrangler does not put secrets in the generated env. Do not duplicate the D1 or rate-limit bindings by hand.

Keep the top-level `database_id` as the nil UUID and the preview binding unchanged. `pnpm check:ids` enforces them. The historical remote setup, ID selection and deploy-config generation are blocked; gitignored cached IDs or configs do not authorize a release. `pnpm release:preflight` is an offline input check, not permission to deploy. Prepare production migrations, resource identities and trigger changes in a separate reviewed release.

HTML goes through the `html` tagged template so interpolated values are escaped. If you add a page, render the honesty constants from `@evalbench/core` rather than a new sentence that could be shorter than the truth.

## Commits

[Conventional Commits](https://www.conventionalcommits.org/), one or two short phrases. `pnpm format` before you push. CI is `.github/workflows/ci.yml`. Workers Builds publishes main.

Do not commit `.env`, API keys, or a filled-in `UPLOAD_TOKEN`.
