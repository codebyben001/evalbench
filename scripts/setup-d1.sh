#!/usr/bin/env bash
set -euo pipefail

# Keep the existing local developer entry point. Production resources and their
# migration ledger have not been independently reviewed; never fall back to
# provisioning or a remote migration from this setup command.
if [[ "$#" != "0" || ( "${EVALBENCH_D1_REMOTE-0}" != "0" ) ]]; then
  echo "EvalBench remote setup is blocked; use pnpm db:setup only for local development." >&2
  exit 1
fi

root="$(cd "$(dirname "$0")/.." && pwd -P)"
exec node "$root/scripts/setup-local-d1.mjs"
