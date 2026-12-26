# jdev-crm

Personal B2B CRM for JDev Online — clients, engagements, hours, invoices (BTW + tax set-aside), costs. Built to run the business and grow into a multi-client portfolio manager.

**Status:** in active development (v1 scope locked — see docs).

## Docs

- [`docs/strategy-v1.md`](docs/strategy-v1.md) — scope, 14-day plan with cutlines, named risks
- [`docs/architecture-decisions.md`](docs/architecture-decisions.md) — every stack decision, the alternative it beat, and how the pieces connect (with diagram)
- [`docs/kickoff.md`](docs/kickoff.md) — prep checklist, Docker strategy, skills shortlist, open questions
- [`AGENTS.md`](AGENTS.md) — rules for AI coding agents working in this repo
- [`CHANGELOG.md`](CHANGELOG.md) — notable changes per release

## Stack

- **TanStack Start (React + TypeScript)** — one language from the database to the UI. A schema change surfaces as a compile error instead of a production bug, and server functions keep the money logic on the server, testable and reviewable.
- **Drizzle ORM** — the schema is TypeScript that mirrors real SQL, with money columns declared NUMERIC explicitly and migrations as plain reviewable files.
- **PostgreSQL** — exact NUMERIC money math, foreign keys enforcing the books, and no database migration needed to scale past a single user.
- **Vitest** — the billing rules written as table-driven tests: each rule is a scenario in, expected out, running on every save.
- **Docker Compose (web + db)** — one command starts the database and the app with an identical environment everywhere: local, CI, and deployed. Zero recurring infrastructure cost at v1, and the same compose pattern is how client deployments ship, so the deployment knowledge compounds. Kubernetes was rejected on purpose: one host with one user has nothing to orchestrate, and documenting that decision is what keeps it rejected. A Go billing service joins at v1.5.

Full reasoning and the rejected alternatives for each choice: [docs/architecture-decisions.md](docs/architecture-decisions.md).

## Development

Prerequisites: Node 22 (pinned in [`.nvmrc`](.nvmrc)), pnpm (pinned in `package.json` → `packageManager`), Docker (for the database).

```sh
pnpm install
docker compose up -d db   # Postgres 17 on 127.0.0.1:5433 — config from .env (copy .env.example)
pnpm db:migrate           # apply the migrations in drizzle/
pnpm dev                  # the app on http://localhost:3000
```

### Checks

```sh
pnpm lint          # eslint
pnpm check         # prettier
pnpm typecheck     # tsc --noEmit
pnpm test          # vitest
pnpm build         # production build (also the CI gate's last step)
pnpm db:generate   # regenerate SQL from src/db/schema.ts
pnpm db:studio     # browse the database at local.drizzle.studio
```

---

Private business project of JDev Online (KVK 93792670).
