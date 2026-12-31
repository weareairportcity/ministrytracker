#!/usr/bin/env bash
# Proves a backup works: restores it beside the live database, counts rows, removes the copy.
set -euo pipefail
cd "$(dirname "$0")/.."
file="${1:-$(ls -t backups/ministry-*.dump | head -1)}"
db() { docker compose exec -T db "$@"; }
db dropdb -U ministry --if-exists restore_test
db createdb -U ministry restore_test
db pg_restore -U ministry -d restore_test --no-owner < "$file"
db psql -U ministry -d restore_test -c "SELECT (SELECT count(*) FROM people) people, (SELECT count(*) FROM obligations) reports, (SELECT count(*) FROM ledger_entries) ledger"
db dropdb -U ministry restore_test
echo "$file restores correctly"
