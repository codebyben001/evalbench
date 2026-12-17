# Security

evalbench runs code it did not write, then publishes the diff. This page is the threat model for that.

## Reporting

Open a GitHub issue on [benslamahassen/evalbench](https://github.com/benslamahassen/evalbench) for anything that is not actively exploitable against a deployment you do not own. If you believe a deployment is exposed, contact the owner through [codebyben.dev](https://codebyben.dev) and include the path, the request, and the effect. There is no paid bounty program.

## What the upload token means

`POST /api/runs` requires a bearer token equal to the Worker secret `UPLOAD_TOKEN`. The comparison hashes both sides and uses a constant-time compare when the runtime has one. The token is read from `EVALBENCH_UPLOAD_TOKEN`. The CLI rejects `--token` so the secret is less likely to land in a shell history.

The token authenticates the sender. It does not prove that a model produced the run. The dashboard says that on every uploaded run that is not itself a mock agent. If `PREVIEW_PASSWORD` is set, every request must first pass HTTP Basic Auth as user `preview`. Both the user and the password are hashed and compared in constant time. Failure returns 401 with `WWW-Authenticate: Basic`. While the gate is on, every response includes `X-Robots-Tag: noindex, nofollow`. The `Authorization` header carries that Basic credential, so a bearer upload token cannot be sent on the same request.

Anyone with the token can store JSON that passes the schema, including a run whose `agent` is `openai` and whose patch was written by hand. Treat uploaded rows as submissions, not as certified measurements.

Reads are public on purpose. Do not upload a patch you would not show to every visitor. Patches, case errors, and uploader notes are rendered as text, escaped, but they are still published. The body cap is 1_000_000 bytes. There is no delete API yet. A leaked token should be rotated with `wrangler secret put UPLOAD_TOKEN`, and the rows it wrote stay until the database is edited out of band.

If `UPLOAD_TOKEN` is unset, uploads return 503. The seeded sample does not need the secret.

## Sandboxes

The Docker sandbox is the isolation boundary for an agent you do not trust: no network, a memory cap, a process cap, dropped capabilities, a read-only root, and a non-root user. It is not a promise against every container escape. Run the daemon with its usual precautions, and do not mount extra host paths.

`--sandbox local` is not a boundary. The CLI prints that when you select it. The mock agent is safe there because it only copies files. An API or CLI agent on the local sandbox can read and write whatever the host user can.

API agents have file tools only. Paths must stay inside the workspace. Symlink escapes are rejected. The CLI agent does not use a shell. Quoted metacharacters are literal argv, which is still enough to run `node` or anything else in the image. That is the point of the CLI adapter, and it is why it belongs in Docker.

Git commands inside the sandbox set `core.hooksPath=/dev/null`. An agent that writes `.git/hooks` does not get those hooks executed by the harness. The sandbox environment is not the parent environment, so host API keys are not exported into it.

Hidden tests are applied after the diff. They are not a secret in this public repository.

## Dashboard

Responses send `content-security-policy: default-src 'none'`, `x-content-type-options: nosniff`, `referrer-policy: no-referrer`, `x-frame-options: DENY`, and `cache-control: no-store`. Styles are inline because there is no script. Task ids and run ids are matched against a slug and a UUID before they are bound into SQL. The SQL uses bound parameters.

The address for rate limits is `CF-Connecting-IP` when it looks like an IP, otherwise the single bucket `unknown`. `X-Forwarded-For` is not trusted. The Workers rate-limit bindings (120 reads per minute, 15 uploads per minute) are approximate and enforced per location, so they are not a global ceiling. Uploads also increment D1 counters: 30 per address per hour and 120 globally by default. Those counters are strict for a single database and can be raced by concurrent requests only up to the atomic increment. A flood of distinct addresses can still spend the global budget. A Durable Object would be a stricter global limit; it is not what is deployed.

The request log records method, path, and status. It does not record the bearer token, the preview password, or the body.

The nil UUID in `wrangler.jsonc` is intentional. A real database id in git would couple the public repo to one account. CI fails if a non-nil id is committed.

## Dependencies and supply chain

`pnpm install --frozen-lockfile` is what CI runs. Wrangler, the Workers types, and the Vitest pool are pinned. There is no telemetry client in the harness. API calls happen only when you select an API agent or an API judge and provide a key.
