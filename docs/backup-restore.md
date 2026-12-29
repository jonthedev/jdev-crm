# Backup and restore — the books' safety net

A volume is not a backup (AGENTS.md). This runbook makes the rule operational:
a nightly dump outside Docker, a restore that is _proven_ in a drill before it
is needed, and a defined moment the database becomes the real books.

Destructive steps are run by the human, never from an agent thread, and only
while the database holds no real books.

## The database

Postgres 17 in the `db` compose service — 127.0.0.1:5433, database `jdev_crm`,
user `jdev`, named volume. The book tables: `clients`, `engagements`,
`hours_entries`, `invoices`, `invoice_lines`, `costs`.

## Nightly backup

Pick a directory outside this repo and outside Docker — the books contain
client data; the repo is never their home.

```sh
BACKUP_DIR="$HOME/jdev-crm-backups" # your choice, outside the repo
mkdir -p "$BACKUP_DIR"
docker compose exec -T db pg_dump -U jdev -d jdev_crm \
  > "$BACKUP_DIR/jdev_crm-$(date +%Y-%m-%d).sql"
```

Cron entry (03:00 nightly; note the escaped `%`):

```cron
0 3 * * * cd /Users/jdk-cis/Desktop/PROJECTS/jdev-crm && docker compose exec -T db pg_dump -U jdev -d jdev_crm > "$HOME/jdev-crm-backups/jdev_crm-$(date +\%Y-\%m-\%d).sql"
```

Retention: keep 30 daily dumps plus each month-end; prune by hand until
automation earns itself.

## The restore drill — prove it before you need it

The drill restores a dump into a **scratch database** — the live one is never
touched. Run it once before the clients UI goes into real use, then quarterly
and after any migration that touches the book tables.

1. **Fresh dump** (the nightly-backup command above) — this is the artifact
   being proven.

2. **Create the scratch database and restore into it:**

```sh
docker compose exec db createdb -U jdev jdev_crm_drill
docker compose exec -T db psql -U jdev -d jdev_crm_drill -v ON_ERROR_STOP=1 \
  < "$BACKUP_DIR/jdev_crm-$(date +%Y-%m-%d).sql"
```

3. **Compare row counts**, live vs drill — they must match exactly:

```sh
docker compose exec db psql -U jdev -d jdev_crm -t -c "
  SELECT 'clients', count(*) FROM clients UNION ALL
  SELECT 'engagements', count(*) FROM engagements UNION ALL
  SELECT 'hours_entries', count(*) FROM hours_entries UNION ALL
  SELECT 'invoices', count(*) FROM invoices UNION ALL
  SELECT 'invoice_lines', count(*) FROM invoice_lines UNION ALL
  SELECT 'costs', count(*) FROM costs ORDER BY 1"
docker compose exec db psql -U jdev -d jdev_crm_drill -t -c "
  SELECT 'clients', count(*) FROM clients UNION ALL
  SELECT 'engagements', count(*) FROM engagements UNION ALL
  SELECT 'hours_entries', count(*) FROM hours_entries UNION ALL
  SELECT 'invoices', count(*) FROM invoices UNION ALL
  SELECT 'invoice_lines', count(*) FROM invoice_lines UNION ALL
  SELECT 'costs', count(*) FROM costs ORDER BY 1"
```

4. **Check the sequence** — every sent `invoice_number` present, highest
   matches live, no gaps (ADR-009):

```sh
docker compose exec db psql -U jdev -d jdev_crm_drill -t -c "
  SELECT invoice_number FROM invoices WHERE invoice_number IS NOT NULL ORDER BY invoice_number"
```

5. **Drop the scratch database:**

```sh
docker compose exec db dropdb -U jdev jdev_crm_drill
```

Any mismatch at any step: the restore is not proven — stop, fix, repeat.

## Production-zero — when the test bed becomes the books

After the drill passes:

1. Final reset (the README procedure: DROP SCHEMA, recreate, `pnpm
db:migrate`). The database is now empty — migrations only, zero rows.
2. The **first real client entered through the UI** marks production-zero.
   From that moment: no resets, no destructive commands — explicit human
   approval only, per AGENTS.md — and the nightly backup is load-bearing. If
   it has not run, that is the day to fix it.
