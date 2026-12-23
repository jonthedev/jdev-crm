# Architecture decisions — jdev-crm

**Updated:** 2026-12-22 · **Status:** all accepted
**How to read:** each decision records the context, the alternative it beat, and the consequence. New stack decisions get a new numbered entry; a decision can only be changed by writing a new entry that supersedes it. The README Stack section is the summary view of this document.

## How the pieces work together

```mermaid
graph TB
    U["Browser"] --> W
    subgraph compose["Docker Compose network"]
        W["web: TanStack Start<br/>React + TypeScript<br/>server functions own the money logic"]
        DB[("db: PostgreSQL<br/>NUMERIC money, FK constraints")]
        G["api-go: billing + PDF service<br/>(joins at v1.5)"]
    end
    CI["GitHub Actions gate<br/>lint, typecheck, test, build"] -.->|"blocks red pushes"| W
    W -->|"Drizzle ORM, typed queries"| DB
```

The CI gate and the database never change shape as the app grows. The Go service joins at v1.5 as a deliberate domain boundary (billing + PDF extraction), not a rewrite.

---

## ADR-001 — TypeScript end to end, TanStack Start for v1

**Context:** solo build on a two-week window. The money logic (rate tiers, day caps, BTW, set-aside) must ship bug-free, and the agents' output must be reviewable at full strength.

**Alternatives rejected:** Go API from day 1 (rev 2 of this doc) — unfamiliar syntax under a deadline weakens the human verification gate, which is the paid skill. Vue and Svelte — fully viable on capability; lost on ecosystem depth for this app type (tables, forms, state are the whole product) and the largest component and hiring ecosystem if the project outgrows one developer.

**Decision:** TanStack Start (React + TypeScript, SSR + server functions). One language from database to UI: the shape of an invoice or an hour entry is typed the same way everywhere, so a schema change surfaces as a compile error instead of a production bug. Server functions keep the money logic on the server, testable and reviewable.

**Consequence:** agent output is verifiable at full strength; schema drift is caught at compile time. Revisit planned at v1.5 via the Go extraction.

## ADR-002 — PostgreSQL from day 1

**Context:** rev 1 used SQLite, and the known cost was a later database migration project.

**Alternatives rejected:** SQLite (lighter, zero ops — but the migration debt was the exact cost this architecture exists to avoid). MySQL (would work equally; Postgres won on ecosystem fit with the TypeScript ORM layer and stricter defaults). MongoDB (the data is relational: clients → engagements → hours → invoices; relations are the product).

**Decision:** PostgreSQL 17 in Docker, NUMERIC columns for all money (exact decimal math, never float), FK constraints enforcing the books.

**Consequence:** exact money math from day 1, scales to multi-user without a database migration. Cost: one more container to run, trivially.

## ADR-003 — Drizzle ORM over Prisma

**Context:** the core queries are per-client sums, overflow calculations, and BTW lines. Reading exactly what reaches the database matters.

**Alternatives rejected:** Prisma (better-known, larger ecosystem) — heavier abstraction: codegen engine, its own migration format. For this app, SQL proximity beats a thicker wrapper.

**Decision:** Drizzle. Schema written as TypeScript mirroring real SQL, NUMERIC declared explicitly, migrations as plain reviewable files.

**Consequence:** typed queries inferred from the schema; the SQL is always visible for audit. Cost: fewer batteries included than Prisma, acceptable for this scope.

## ADR-004 — Money rules as table-driven Vitest tests

**Context:** the billing rules are the product: two-tier rates, retainer-vs-overflow classification, day caps, BTW 21%, configurable set-aside. Untested money math is a hobby.

**Alternatives rejected:** Jest (extra TS/ESM configuration for the same result). Arithmetic inline in server functions (untestable by construction).

**Decision:** Vitest, table-driven: each billing rule is a table of scenario in, expected out, running in milliseconds on every save. Vite-native, sharing the app's toolchain, and already proven in production work.

**Consequence:** the rules are executable documentation. Cost: tests written before UI, which is the point.

## ADR-005 — Docker Compose with two containers, no Kubernetes

**Context:** one host, one user, one stateless app container plus one database container.

**Alternatives rejected:** Kubernetes/k3s (nothing to orchestrate on one host; ops overhead to manage a single process). Serverless platforms (server functions plus a long-lived Postgres is simpler, and compose runs anywhere). Bare metal scripts (no reproducibility).

**Decision:** docker compose with `web` and `db`. DB in a named volume, port bound to 127.0.0.1, healthcheck, nightly `pg_dump` to storage outside Docker. `down -v` requires explicit approval.

**Consequence:** one command runs the whole system, identical local and deployed. Revisit only if the app grows multiple services beyond the planned Go extraction.

## ADR-006 — Money rules live in `src/domain`, tested before UI

**Context:** the UI must render totals, never compute them. The discipline that saved the Toekomst arrangement (rate tiers, day caps, no uninvoiced work) should be enforced by software.

**Decision:** rate-tier logic, retainer-vs-overflow classification, day caps, BTW, and set-aside live in `src/domain` with table-driven tests written before the UI that calls them.

**Consequence:** the rules are enforced by tested code, not memory. Any UI change can break visually, but never financially.

## ADR-007 — Costs ledger in v1

**Context:** quarterly BTW filing needs expense records with VAT from Q1 2027 onward, and the planned AI-homelab hardware (phase 2) needs a deduction record from its first purchase.

**Decision:** a costs entity in v1: date, description, category, amount ex BTW + BTW, optional client link, reimbursable flag. Client-tied costs surface as invoice lines; unlinked costs feed the tax picture.

**Consequence:** the BTW filing and reimbursement math have a source of truth from day 1. Cost: one extra CRUD screen.

## ADR-008 — Printable invoices via browser print, Go PDFs deferred to v1.5

**Context:** invoices must reach clients as PDFs. Programmatic PDF generation in Go is planned as part of the v1.5 extraction, but is not needed to run January's invoicing.

**Alternatives rejected:** Go PDF generation in v1 (extra library and pipeline work inside the delivery window), third-party invoice SaaS (dependency and cost for a solved problem).

**Decision:** server-rendered invoice view + browser print-to-PDF in v1; Go-generated PDFs arrive with the v1.5 extraction.

**Consequence:** zero PDF dependencies in v1. Cost: manual print step per invoice until v1.5.

---

*Each decision supersedes only what it explicitly names. New decisions append with date and context; superseded entries stay for the record.*
