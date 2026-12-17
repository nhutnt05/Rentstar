#!/usr/bin/env bash
# Container entrypoint (Dockerfile): starts web, relayer and keeper; if any of them exits, stops the
# others and exits non-zero so the platform restarts the whole container (Railway restart policy).
set -uo pipefail
cd /app
mkdir -p logs

# The hosted demo never holds these keys (docs/06, apps/web/next.config.ts).
unset ADMIN_SECRET TENANT_SECRET LANDLORD_SECRET

# No Stellar CLI in the image, so the keys must come from service variables.
missing=0
for v in RELAYER_SECRET KEEPER_SECRET; do
  if [ -z "${!v:-}" ]; then echo "railway-start: $v is not set (service variables)" >&2; missing=1; fi
done
[ "$missing" -eq 0 ] || exit 1
[ -n "${AGENT_SECRET:-}" ] || echo "railway-start: AGENT_SECRET not set; agent proposals that sign will fail" >&2

PORT="${PORT:-3000}"
pids=()
(cd apps/web && exec node_modules/.bin/next start -H 0.0.0.0 -p "$PORT") & pids+=($!)
(cd scripts && exec node_modules/.bin/tsx relayer.ts) & pids+=($!)
(cd scripts && exec node_modules/.bin/tsx keeper.ts) & pids+=($!)

stop() { kill "${pids[@]}" 2>/dev/null; wait; }
trap 'stop; exit 0' TERM INT

wait -n
code=$?
echo "railway-start: a process exited (code $code); stopping the others" >&2
stop
exit 1
