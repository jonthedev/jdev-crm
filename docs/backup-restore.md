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

The backup directory lives in `.env` as `BACKUP_DIR` — gitignored, so this
machine's layout never enters the repo. Requirements for wherever it points:
outside this repo, outside Docker, inside no project. Known limits: same disk
as the source, so this covers volume- and repo-level failure (`docker compose
down -v`, bad migrations, bad data) but not disk loss — an off-machine copy
joins when the deployment host decision lands (see architecture-decisions.md).
If the path sits under Desktop and Desktop syncs to iCloud (macOS Desktop &
Documents setting), dumps also land there; pick elsewhere if client data
should not. Desktop & Documents iCloud sync verified OFF (2026-12-31); the
backup path is local-only by design and lives in `BACKUP_DIR` (`.env`).

```sh
set -a; source .env; set +a
mkdir -p "$BACKUP_DIR"
docker compose exec -T db pg_dump -U jdev -d jdev_crm \
  > "$BACKUP_DIR/jdev_crm-$(date +%Y-%m-%d).sql"
```

Cron (03:00 nightly; note the escaped `%`). Crontab is machine-local and never
in this repo — the real paths go in the crontab itself:

```cron
0 3 * * * cd <repo-root> && docker compose exec -T db pg_dump -U jdev -d jdev_crm > "<backup-dir>/jdev_crm-$(date +\%Y-\%m-\%d).sql"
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

1. Final reset: `pnpm db:reset` (confirmation-guarded; the README documents what
   it runs). The database is now empty — migrations only, zero rows.
2. The **first real client entered through the UI** marks production-zero.
   From that moment: no resets, no destructive commands — explicit human
   approval only, per AGENTS.md — and the nightly backup is load-bearing. If
   it has not run, that is the day to fix it.
