#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root/dashboard"

if [[ "${EVALBENCH_D1_REMOTE:-}" != "1" ]]; then
  pnpm exec wrangler d1 migrations apply evalbench --local --force
  exit 0
fi

list_file="$(mktemp)"
create_file="$(mktemp)"
trap 'rm -f "$list_file" "$create_file"' EXIT

if pnpm exec wrangler d1 list --json >"$list_file"; then
  id="$(node "$root/scripts/d1-id.mjs" list <"$list_file" || true)"
else
  id=""
fi

if [[ -z "$id" ]]; then
  config_copy="$(mktemp)"
  cp wrangler.jsonc "$config_copy"
  if ! CI=true pnpm exec wrangler --config "$config_copy" d1 create evalbench >"$create_file" 2>&1; then
    cat "$create_file" >&2
    rm -f "$config_copy"
    exit 1
  fi
  rm -f "$config_copy"
  id="$(node "$root/scripts/d1-id.mjs" text <"$create_file")"
fi

if [[ -z "$id" || "$id" == "00000000-0000-0000-0000-000000000000" ]]; then
  echo "could not resolve a D1 database id for evalbench" >&2
  exit 1
fi

printf '%s\n' "$id" > .d1-database-id
node "$root/scripts/render-wrangler.mjs"
pnpm exec wrangler d1 migrations apply evalbench --remote --config .wrangler-deploy.jsonc --force
