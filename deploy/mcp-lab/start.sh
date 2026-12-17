#!/bin/sh
# Dedicated ephemeral fixture. No API or database from the regular SGI is used.
set -eu
umask 077
test "$(id -un)" = postgres
test "${MCP_LAB_MODE:-}" = synthetic-only
test -n "${MCP_LAB_READER_HASH:-}"
test -z "${DATABASE_URL:-}"
test -z "${MCP_LAB_DATABASE_URL:-}"
test -n "${RENDER_EXTERNAL_URL:-}"
export NODE_ENV=test MCP_LAB_ORIGIN="$RENDER_EXTERNAL_URL"
export PGDATA="$(mktemp -d)" PGPORT=55432
export PGHOST="$PGDATA"
cp -a /lab/empty-lab/. "$PGDATA"
pg_ctl -w -o "-k $PGDATA -p 55432 -h 127.0.0.1 -c shared_buffers=16MB -c max_connections=24 -c log_statement=none -c log_min_error_statement=panic" start >/dev/null
child=''
stop() {
  if [ -n "$child" ]; then kill -TERM "$child" 2>/dev/null || true; wait "$child" || true; fi
  pg_ctl -m fast -w stop >/dev/null
}
trap stop EXIT
trap 'exit 0' INT TERM
pass="$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')"
printf "ALTER ROLE mcp_lab PASSWORD '%s';\n" "$pass" | psql -X -v ON_ERROR_STOP=1 -d postgres >/dev/null
export MCP_LAB_DATABASE_URL="postgresql://mcp_lab:$pass@127.0.0.1:55432/mcp_lab_catalog"
unset pass
node --max-old-space-size=200 apps/api/dist/mcp/lab/main.js &
child=$!
wait "$child"
