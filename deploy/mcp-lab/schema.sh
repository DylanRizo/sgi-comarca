#!/bin/sh
# Image build only. Migrate a newly created cluster, with no external input.
set -eu
test "$(id -un)" = postgres
test ! -e /tmp/empty-lab
test -z "${DATABASE_URL:-}"
umask 077
export PGDATA=/tmp/empty-lab PGHOST=/tmp PGPORT=55432
initdb --encoding=UTF8 --locale=C --auth-local=peer --auth-host=trust >/dev/null
pg_ctl -w -o "-h 127.0.0.1 -k /tmp -p 55432" start >/dev/null
psql -X -v ON_ERROR_STOP=1 -d postgres <<'SQL'
CREATE ROLE mcp_lab LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE DATABASE mcp_lab_catalog OWNER mcp_lab;
SQL
cd /lab/packages/database
DATABASE_URL=postgresql://mcp_lab@127.0.0.1:55432/mcp_lab_catalog \
  node node_modules/prisma/build/index.js migrate deploy --config prisma.config.ts
pg_ctl -m fast -w stop >/dev/null
printf '%s\n' 'local all postgres peer' 'host mcp_lab_catalog mcp_lab 127.0.0.1/32 scram-sha-256' > "$PGDATA/pg_hba.conf"
