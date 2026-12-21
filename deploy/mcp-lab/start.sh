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
# A platform restart after the window must fail before creating a database.
node --input-type=module -e '
  import { labDeadline } from "./apps/api/dist/mcp/lab/deadline.js";
  labDeadline(process.env.MCP_LAB_EXPIRES_AT);
'
export NODE_ENV=test MCP_LAB_ORIGIN="$RENDER_EXTERNAL_URL"
PGDATA="$(mktemp -d)"
export PGDATA PGPORT=55432
export PGHOST="$PGDATA"
cp -a /lab/empty-lab/. "$PGDATA"
# An image COPY can recreate the parent directory with mode 0755. PostgreSQL
# requires a private data directory even after copying the template metadata.
chmod 0700 "$PGDATA"
if ! pg_ctl -w -l "$PGDATA/server.log" -o "-k $PGDATA -p 55432 -h 127.0.0.1 -c shared_buffers=16MB -c max_connections=24 -c log_statement=none -c log_min_error_statement=panic" start >/dev/null; then
  # At this point the fixture is empty and no runtime password has been set.
  grep -m 1 'FATAL:' "$PGDATA/server.log" >&2 || true
  exit 1
fi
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
