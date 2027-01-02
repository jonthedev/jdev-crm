# Kickoff checklist — CRM prep day

**Date:** 2026-12-22 · **Build starts:** when this list is green
**Source of truth:** `docs/strategy-v1.md` (scope, stack, decisions, 14-day plan with cutlines)

## Hosting & showcase

- **v1 is local-only, on purpose.** The CRM runs on localhost (Docker + pnpm dev); the Postgres volume never leaves the machine. Invoices, client names, and rates are private books — there is no reason to host them publicly, and hosting would add an auth surface for zero benefit. Remote access, if ever needed from another machine: Tailscale to the local instance (already in use for client work), no public exposure.
- **The showcase is the repository, not a running app.** Strategy doc, ADR, AGENTS.md, CI gate, schema, and a table-tested billing engine are public in the repo — that is verifiable evidence without hosting anything. A hiring manager or client can read the decisions and the tests.
- **Case study, not live demo:** when v1 ships, the write-up gets screenshots (hours view, generated invoice, CI gate green) plus links to the repo. Same pattern as the Toekomst and Netlify studies, which worked without linkable products.
- **Sanitized public demo: v2 candidate, pulled by pain.** If a client or interviewer ever needs to click something, seed it with fake clients (Acme BV, Demo Ltd), no real records, separate deploy. Deliberately not built until someone asks.

## Day 0 — prep (today)

**Git execution:** every git operation is run by the human. The agent prepares files and hands over commands (AGENTS.md, Git & delivery).

- [x] `git init` in repo root · remote: `github.com/jonthedev/jdev-crm`
- [x] Commit `AGENTS.md` + `docs/` (strategy + this checklist) as the first commit
- [x] GitHub: protect `main` (require pull request before merging, no force-push) — done 23 Dec via ruleset `main-production` (empty bypass list: the rules apply to the owner too, as the rejected direct push proved)
- [x] Create `dev` branch from `main`; feature work happens on `feat/*` branches merged into `dev` by PR — first real cycle already run: delivery-loop docs landed on `main` by PR
- [x] Assemble agent profile/permissions config — done in Zed settings (22 Dec): **Builder** (GLM-5.3 Flash, write + terminal with per-command prompts) and **Architect** (GLM-5.3, read-only) profiles; delivery loop documented in ai-assisted-delivery docs/editors-and-agents.md
- [x] Skills installed (see shortlist below) — only the ones needed for the build
- [x] Node + pnpm versions pinned (`packageManager` field / `.nvmrc`)

## Day 1 — foundation

- [x] Scaffold TanStack Start (TypeScript, SSR + server functions), pnpm
- [x] docker-compose.yml: `db` (postgres:17-alpine + named volume) — `web` runs via pnpm dev until containerized
- [x] Drizzle init: schema from `docs/strategy-v1.md` data model (clients, engagements, hours_entries, invoices, invoice_lines, costs)
- [x] First migration runs clean; drizzle-kit studio opens against real tables
- [x] GitHub Actions CI gate: eslint → typecheck → vitest → build on every push. Nothing merges red

## Week 1 — domain before UI

- [x] `src/domain`: retainer-vs-overflow classification, day-cap enforcement, VAT regime + BTW math, set-aside (configurable %, default 40), effective-rate guard — **table-driven Vitest tests first** (ADR-017: no tier logic — the tier is a display label)
- [x] Server functions CRUD: clients, engagements, hours, costs — with typed error taxonomy (docs/server-functions.md)
- [ ] Minimal UI: list/create clients, log hours, list invoices — plain forms are fine (HUMAN-authored — Stage 5, see docs/tanstack-roadmap.md)

## Week 2 — invoices and the gate

- [ ] Invoice generation from overflow hours + retainer, line-itemed, BTW computed
- [ ] Printable invoice view (browser print-to-PDF)
- [ ] Nightly `pg_dump` backup scheduled outside the container; one restore proven
- [ ] End-to-end verification pass: enter real December hours → generate the real January Toekomst invoice → send it

**Essential cutline:** compose up, schema, tested billing engine, CRUD, minimal UI, BTW + set-aside, nightly backup.
**Slippable:** polished tables/forms, gift-labeling UI extras, anything cosmetic.
**Named risk:** a pending market-rate engagement landing full-time mid-sprint — essential list ships first, in order; slippable items slide.

## Docker strategy (three phases)

1. **Now (build weeks):** only `db` runs in Docker — postgres:17-alpine, named volume, port on 127.0.0.1, healthcheck. The app runs on the host via `pnpm dev` for hot-reload speed. The compose file in the Day 1 section is the whole day-1 setup.
2. **At ship (v1 works):** add the `web` container — multi-stage Dockerfile (build stage: pnpm install + build; runtime stage: output only, no devDependencies), `depends_on: db: service_healthy`, `DATABASE_URL` pointing at the compose hostname, secrets from gitignored `.env`.
   - Ship-phase checklist (architect ruling, 2026-12-26 — record now, build later): the web container's `DATABASE_URL` is derived inside compose from the parts (`postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB}`); the app connects as a **non-superuser** role — `POSTGRES_USER` is the cluster superuser, fine locally, wrong for a deployed container.
3. **v1.5:** `api-go` joins as the third container (billing/PDF domain boundary — not a layer split).

Never: `docker compose down -v` without approval (the books live in the volume), DB port exposed beyond 127.0.0.1, or backups stored inside Docker.

## Skills shortlist (skills.sh)

Install per need, not all at once — every skill loads into agent context:

| Phase       | Skill                              | Install                                                         | Why                                                                                 |
| ----------- | ---------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Plan        | `domain-modeling`                  | `npx skills add mattpocock/skills`                              | Modeling the engagement/hours/invoice domain before coding — **days 1–3, then off** |
| Plan        | `to-spec` / `grill-me`             | `npx skills add mattpocock/skills`                              | Turns the strategy doc into an implementable spec                                   |
| Build (API) | `vercel-react-best-practices`      | `npx skills add vercel-labs/agent-skills`                       | React/TS patterns the agents should follow                                          |
| Build (UI)  | `frontend-design`                  | `npx skills add anthropics/skills`                              | Design quality on the minimal UI — **from day 7, when the UI week starts**          |
| Data        | `supabase-postgres-best-practices` | `npx skills add supabase/agent-skills`                          | Postgres patterns (applies self-hosted, not just Supabase)                          |
| Verify      | `verification-before-completion`   | `npx skills add obra/superpowers`                               | Matches the house doctrine — **active from day 1, every PR**                        |
| v2          | `pdf`, `playwright-cli`            | `npx skills add anthropics/skills` / `microsoft/playwright-cli` | PDFs and e2e when pulled                                                            |

Skip for this build: Prisma skills (Drizzle is chosen), deploy-to-vercel (compose target), Azure skills (no AWS/Azure in v1).

## Open questions (answer as they block, not before)

- Postgres driver: **ANSWERED — `postgres` (postgres.js)**: Drizzle docs default, pure JS with no native bindings, which keeps the multi-stage Docker build simple. Lean confirmed.
- Deploy target for v1: same VPS pattern as j-dev.online (Cloudflare Tunnel / compose on host)? Decide when the app runs.
- Invoice sequence number format: **ANSWERED — legally mandatory** (Dutch factuureisen: sequential, gap-free, unique). Format `2027-001`, assigned inside a transaction at draft → sent; corrections are credit invoices, never deletions. Verify the exact sequence rules with the accountant at the first real invoice.
- DBA note for foreign clients: work performed for a client **abroad** may sit outside the Dutch employment-assessment framework entirely — verify the exact rules with the accountant before the first non-Dutch contract signs.
- Quarter rule for the btw-aangifte: an invoice lands in the return its `issued_at` (factuurdatum) governs — including straddling invoices whose work month sits in another quarter (ADR-022). Confirm the edge treatment with the accountant at the Q1 2027 filing.
