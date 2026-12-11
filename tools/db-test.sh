#!/usr/bin/env bash
# Corre todas las migraciones y los tests SQL en un Postgres 16 + PostGIS local y descartable.
# Uso: tools/db-test.sh            (requiere postgresql-16 y postgresql-16-postgis-3)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
DIR="$(mktemp -d)"
PORT="${PGPORT_TEST:-54329}"
if [ "$(id -u)" = 0 ]; then RUN="runuser -u postgres --"; else RUN=""; fi
trap '$RUN "$PGBIN/pg_ctl" -D "$DIR" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
[ -n "$RUN" ] && chown -R postgres "$DIR"
$RUN "$PGBIN/initdb" -D "$DIR" -U postgres -A trust -E UTF8 --locale=C.UTF-8 >/dev/null  # UTF8 como Supabase
$RUN "$PGBIN/pg_ctl" -D "$DIR" -o "-p $PORT -k /tmp -c listen_addresses=''" -l "$DIR/log" start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
PSQL=(psql -h /tmp -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X)
"${PSQL[@]}" -f "$ROOT/supabase/tests/supabase_shim.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  # pg_net y pg_cron no existen fuera de Supabase: el shim los imita.
  grep -vE 'create extension if not exists (pg_net|pg_cron)' "$f" | "${PSQL[@]}" -f - >/dev/null || { echo "FALLÓ la migración $(basename "$f")"; exit 1; }
done
echo "Migraciones OK"
for t in "$ROOT"/supabase/tests/*_test.sql; do
  "${PSQL[@]}" -f "$t" >/dev/null && echo "OK  $(basename "$t")" || { echo "FALLÓ $(basename "$t")"; exit 1; }
done
