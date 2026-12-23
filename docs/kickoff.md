# Kickoff checklist — CRM prep day

**Date:** 2026-12-22 · **Build starts:** when this list is green
**Source of truth:** `docs/strategy-v1.md` (scope, stack, decisions, 14-day plan with cutlines)

## Day 0 — prep (today)

- [x] `git init` in repo root · remote: `github.com/jonthedev/jdev-crm`
- [x] Commit `AGENTS.md` + `docs/` (strategy + this checklist) as the first commit
- [ ] Assemble agent profile/permissions config (Stage 3 items from the AI track) so agents can run in this repo under the rules
- [ ] Skills installed (see shortlist below) — only the ones needed for the build
- [ ] Node + pnpm versions pinned (`packageManager` field / `.nvmrc`)

## Day 1 — foundation

- [ ] Scaffold TanStack Start (TypeScript, SSR + server functions), pnpm
- [ ] docker-compose.yml: `db` (postgres:17-alpine + named volume) — `web` runs via pnpm dev until containerized
- [ ] Drizzle init: schema from `docs/strategy-v1.md` data model (clients, engagements, hours_entries, invoices, invoice_lines, costs)
- [ ] First migration runs clean; drizzle-kit studio opens against real tables
- [ ] GitHub Actions CI gate: eslint → typecheck → vitest → build on every push. Nothing merges red

## Week 1 — domain before UI

- [ ] `src/domain`: rate-tier logic, retainer-vs-overflow classification, day-cap enforcement, BTW (21%), set-aside (configurable %, default 40) — **table-driven Vitest tests first**
- [ ] Server functions CRUD: clients, engagements, hours
- [ ] Minimal UI: list/create clients, log hours, list invoices — plain forms are fine

## Week 2 — invoices and the gate

- [ ] Invoice generation from overflow hours + retainer, line-itemed, BTW computed
- [ ] Printable invoice view (browser print-to-PDF)
- [ ] Nightly `pg_dump` backup scheduled outside the container; one restore proven
- [ ] End-to-end verification pass: enter real December hours → generate the real January Toekomst invoice → send it

**Essential cutline:** compose up, schema, tested billing engine, CRUD, minimal UI, BTW + set-aside, nightly backup.
**Slippable:** polished tables/forms, gift-labeling UI extras, anything cosmetic.
**Named risk:** a pending market-rate engagement landing full-time mid-sprint — essential list ships first, in order; slippable items slide.

**Named risk:** if a pending market-rate engagement lands full-time mid-sprint, daytime goes to it and this plan stretches — the essential list ships first, in order; slippable items slide.

## Docker strategy (three phases)

1. **Now (build weeks):** only `db` runs in Docker — postgres:17-alpine, named volume, port on 127.0.0.1, healthcheck. The app runs on the host via `pnpm dev` for hot-reload speed. The compose file in the Day 1 section is the whole day-1 setup.
2. **At ship (v1 works):** add the `web` container — multi-stage Dockerfile (build stage: pnpm install + build; runtime stage: output only, no devDependencies), `depends_on: db: service_healthy`, `DATABASE_URL` pointing at the compose hostname, secrets from gitignored `.env`.
3. **v1.5:** `api-go` joins as the third container (billing/PDF domain boundary — not a layer split).

Never: `docker compose down -v` without approval (the books live in the volume), DB port exposed beyond 127.0.0.1, or backups stored inside Docker.

## Skills shortlist (skills.sh)

Install per need, not all at once — every skill loads into agent context:

| Phase | Skill | Install | Why |
|---|---|---|---|
| Plan | `domain-modeling` | `npx skills add mattpocock/skills` | Modeling the engagement/hours/invoice domain before coding |
| Plan | `to-spec` / `grill-me` | same repo | Turns the strategy doc into an implementable spec |
| Build (API) | `vercel-react-best-practices` | `npx skills add vercel-labs/agent-skills` | React/TS patterns the agents should follow |
| Build (UI) | `frontend-design` | `npx skills add anthropics/skills` | Design quality on the minimal UI |
| Data | `supabase-postgres-best-practices` | `npx skills add supabase/agent-skills` | Postgres patterns (applies self-hosted, not just Supabase) |
| Verify | `verification-before-completion` | `npx skills add obra/superpowers` | Matches the house doctrine |
| v2 | `pdf`, `playwright-cli` | `npx skills add anthropics/skills` / `microsoft/playwright-cli` | PDFs and e2e when pulled |

Skip for this build: Prisma skills (Drizzle is chosen), deploy-to-vercel (compose target), Azure skills (no AWS/Azure in v1).

## Open questions (answer as they block, not before)

- Which Postgres driver: `postgres` (postgres.js) vs `pg`? Lean `postgres` — Drizzle docs default.
- Deploy target for v1: same VPS pattern as j-dev.online (Cloudflare Tunnel / compose on host)? Decide when the app runs.
- Does the invoice need a sequence number format (2027-001 style) for KVK/tax records? Ask the accountant with the first real invoice.
