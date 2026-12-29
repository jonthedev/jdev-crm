#!/usr/bin/env bash
# Reset the local database: drop everything, replay migrations.
#
# Safe only while the database holds test data (docs/backup-restore.md —
# production-zero). Once real books exist, this must never run: sent invoice
# numbers are sequential, gap-free, and permanent (ADR-009).
#
# Runs as: pnpm db:reset

set -euo pipefail

echo "Reset drops every row and replays the migrations."
read -r -p "Type 'reset' to continue: " answer
if [[ "$answer" != "reset" ]]; then
  echo "Aborted — nothing was touched."
  exit 1
fi

docker compose exec -T db psql -U jdev -d jdev_crm -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
docker compose exec -T db psql -U jdev -d jdev_crm -c 'DROP SCHEMA IF EXISTS drizzle CASCADE;'
pnpm db:migrate

echo "Done: schema dropped, migrations applied, all tables empty."
