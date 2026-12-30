# JDev CRM — strategy (v1)

**Updated:** 2026-12-18 (rev 3 — final: TypeScript-first v1 with PostgreSQL + Docker from day 1; Go billing/PDF microservice extraction at v1.5. Rev 2's day-1 Go plan reverted after review — see decisions table)
**Status:** build underway — relaxed timeline (owner decision, 2026-12-24); the essential-cutline ordering still governs
**Purpose:** run JDev Online's business from one place — clients, engagements, hours, invoices, costs, printable invoices. Second purpose: a real production app proving the B2B/technical story. Third: the hub that makes a multi-client portfolio manageable.

Strategy first, generation second — same doctrine as everything else.

## The problem

Right now the business runs in chat logs, markdown files and a spreadsheet-shaped memory. Hours, rates, caps, projections and sign-offs live in docs, invoices go out from memory, and the discipline that saved the Toekomst arrangement (rate tiers, day caps, no uninvoiced work) is enforced by me remembering to enforce it. It should be enforced by software.

## The architecture

Two containers on one compose network from day 1:

| Container | Stack                                                                                                | Job                                                                                          |
| --------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **web**   | TanStack Start (React + TypeScript, SSR + server functions), Drizzle ORM, Vitest for the money rules | The UI _and_ the money brain — server functions own data access, business rules and BTW math |
| **db**    | PostgreSQL + persistent volume                                                                       | The books — NUMERIC money types, FK constraints                                              |

At **v1.5** a third container joins: a Go billing/PDF microservice (see decisions table). The frontend and database never change.

```mermaid
graph LR
    B["Browser"] --> W["web<br/>TanStack Start<br/>React + TS · Drizzle · Vitest"]
    W --> D["db<br/>PostgreSQL<br/>NUMERIC money"]
    W -. "v1.5: billing + PDF<br/>extracted to Go service" .-> G["api-go<br/>Go · slog · metrics"]
```

## v1 scope — clients, engagements, hours, invoices, costs

1. **Clients** — name, status, rate tier (relationship €50–60 / market €75–85), max client-days/week, notes
2. **Engagements** — retainer structure per client: retainer amount, covered hours, single overflow rate (ADR-017); sprint modeling deliberately out of v1 scope
3. **Hours** — entries per client per day, flagged retainer-covered vs overflow, billable vs gifted (labeled gifts exist — the books record them honestly)
4. **Invoices — calculated in the CRM, delivered via Wise** (owner decision, 2026-12-30): the CRM assembles the draft from hours + retainer + costs (lines, BTW regime, totals, set-aside) and renders a Wise worksheet; Wise mints the number and handles delivery/payment. The CRM records the Wise reference + sent/paid dates — the books stay complete and single-entry
5. **Costs** — business expense ledger: date, description, category (tooling, hosting, hardware/homelab, education, other), amount ex BTW + BTW, optional client link with reimbursable flag. Feeds the quarterly BTW filing, per-client reimbursement math, and the AI-homelab hardware record from the first purchase
6. **Printable invoice view — deferred** with the Wise decision; returns if invoicing ever moves in-house. The draft view's Wise worksheet replaces it for v1

**Tax rules — what v1 does and doesn't:** v1 computes BTW exactly and stores the rate on every invoice: 21% for NL clients, 0% for EU B2B clients under reverse-charge (BTW verlegd — the client's VAT number is stored and printed on the invoice) and for non-EU clients. Cost BTW is recorded at 21% for NL purchases. Income set-aside is a **configurable percentage** (default 40%, per the income-model rule) applied as table-tested functions. v1 does NOT compute Dutch income tax — the full engine (IB brackets, zelfstandigenaftrek, MKB-winstvrijstelling, arbeidskorting, heffingskorting, Zvw) is backlog, built as rules-as-data with yearly parameters, validated against the accountant's aangifte. Parameters change every year; hardcoding 2026 rules into software is how CRMs become liars.

Explicit non-goals for v1: everything in the backlog below, plus automation and anything public-facing. v1 does six things and stops.

## Backlog — v2 candidates (deliberately unpulled)

- **Full NL tax module** — rules-as-data (yearly IB brackets, za, MKB, credits, Zvw), true effective net per year, validated against the accountant's aangifte
- **Earnings projections view** — the pace table as a feature: engagement + pace → monthly gross/net and completion calendar
- **Multi-currency records** — GBP invoices incoming (first UK client); record in invoice currency, report in EUR at the booking rate. Pulled the moment a GBP invoice is real
- **AI integration** — deliberately undesigned for now; candidates decided when pulled (invoice line notes, hours-entry assistance, cap-breach warnings)
- Multi-user auth, analytics dashboards, email sending, payment processing
- **Wise payment webhooks** — auto-mark invoices paid via Wise Incoming Transfers/webhooks; requires API credentials + a deployed endpoint (pulls the deployment-host decision with it)

Pull rule unchanged: backlog items get built when pulled by pain, in priority order — never before.

## Decisions (and the alternatives rejected)

| Decision                                                                       | Alternative considered                | Why                                                                                                                                                                                                                   | Revisit trigger                                     |
| ------------------------------------------------------------------------------ | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| **TypeScript-first v1** — TanStack Start + server functions + Drizzle + Vitest | Go API from day 1                     | Existing mastery moves at speed; the money rules ship bug-free in the language where I can review agent output at full strength — the verification gate is the paid skill, and it's weakest in an unfamiliar language | The planned revisit: v1.5 Go extraction             |
| **PostgreSQL from day 1**                                                      | SQLite (rev 1)                        | Native NUMERIC precision for BTW and rate math, FK constraints, no file-locking limits, zero migration debt later — the one improvement worth keeping from rev 2                                                      | Only on a hard blocker                              |
| **Go billing + PDF microservice at v1.5, against the same Postgres DB**        | Go from day 1 (rev 2)                 | Authentic TS→Go extraction case study for the site; Go learning stays fun instead of deadline-stressed; no 14-day risk on unfamiliar syntax                                                                           | —                                                   |
| **Money math with table-driven tests (Vitest)**                                | arithmetic inline in server functions | Enforces the discipline (two-tier rates, 3-day cap, no entry no claim) deterministically                                                                                                                              | never — always tested                               |
| **Docker compose: web + db now, Go service joins at v1.5**                     | 3 services from day 1; bare metal     | Reproducible from day 1, grows exactly when the Go extraction lands                                                                                                                                                   | Managed cloud later                                 |
| **No Kubernetes**                                                              | k3s/minikube lab                      | Two hosts, one user — compose handles it without K8s operational overhead                                                                                                                                             | Dedicated K8s learning lab, or multi-service growth |
| **Costs ledger in v1**                                                         | expenses in a spreadsheet             | Quarterly BTW filing needs expense VAT records; reimbursement math and the homelab hardware record hang off it                                                                                                        | —                                                   |
| **Verification gate per release** — build + tests + manual pass                | shipping on vibes                     | house doctrine                                                                                                                                                                                                        | never                                               |

## Data model sketch (Postgres)

```sql
clients       (id, name, status, rate_tier, max_days_per_week, vat_id,
               country CHAR(2), address TEXT, currency, notes)
engagements   (id, client_id FK, retainer_amount NUMERIC, covered_hours_mo INT,
               overflow_rate NUMERIC, currency,
               active BOOL, started_at DATE, ended_at DATE)
hours_entries (id, engagement_id FK, date, hours NUMERIC CHECK (hours > 0),
               kind TEXT CHECK (kind IN ('billable','gift')), note)
invoices      (id, client_id FK, billing_period DATE CHECK (first of month),
               invoice_number TEXT NULL UNIQUE, status TEXT CHECK (status IN ('draft','sent','paid')),
               issued_at DATE NULL, paid_at DATE NULL,
               kind TEXT CHECK (kind IN ('invoice','credit')), corrects_invoice_id FK NULL,
               currency TEXT, vat_rate NUMERIC NOT NULL DEFAULT 21.00,
               vat_regime TEXT CHECK (vat_regime IN ('nl_21','eu_reverse_charge','non_eu_zero')),
               total_ex_vat NUMERIC, vat NUMERIC, total NUMERIC)
invoice_lines (id, invoice_id FK, kind TEXT CHECK (kind IN ('retainer','overflow','reimbursable_cost')),
               hours NUMERIC NULL, rate NUMERIC NULL, amount NUMERIC, cost_id FK NULL UNIQUE WHEN SET)
costs         (id, date, description, category TEXT, amount_ex_vat NUMERIC, vat NUMERIC,
               client_id FK NULL, reimbursable BOOL, receipt_ref)
```

The authoritative constraint layer — enums, CHECKs, FK graph, the partial unique index, the delete-guard trigger — is `drizzle/` (migrations 0000 + 0001); this sketch stays at shape level (ADR-012/013/014/016/017).

Money is NUMERIC — never float. The `kind` fields matter: retainer-covered, billed overflow, and labeled gifts are different things and the books say so. `costs.client_id` + `reimbursable` is the reimbursement math: client-tied costs surface as invoice lines; unlinked costs are business expenses feeding the tax picture — and, from phase 2, the AI-homelab hardware record.

Invoice numbers follow the Dutch factuureisen: sequential, gap-free, unique. `invoice_number` stays NULL while an invoice is a draft; the next number (2027-001, 2027-002, ...) is assigned inside a transaction at the draft → sent transition. Sent invoices are never deleted or renumbered — corrections are credit invoices referencing the original.

## The 14-day plan — with cutlines

| Days  | Deliverable                                                                                                                                                    |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1–2   | docker-compose.yml (web + db), Drizzle schema + migrations, repo + AGENTS.md rules, GitHub Actions CI gate (eslint + typecheck + vitest + build on every push) |
| 3–6   | Billing/tax engine in TypeScript — two-tier rates, day caps, BTW + set-aside — table-driven Vitest tests, then server functions CRUD                           |
| 7–11  | TanStack UI: clients, hours tracker, invoice builder (Query, Router, Table, Form)                                                                              |
| 12–14 | Printable invoice view, nightly pg_dump backups, end-to-end verification pass                                                                                  |

**Essential (v1 ships when these run):** compose up, schema/migrations, CI gate on every push, tested billing engine, CRUD server functions, minimal UI (clients + hours + invoice list/totals), BTW + set-aside, nightly backup.
**Slippable without breaking v1:** polished TanStack Table/Form (plain forms fine), gift-labeling UI (a `kind` dropdown is enough), anything cosmetic.

**Named risk:** if a pending market-rate engagement lands full-time mid-sprint, daytime goes to it and this plan stretches — the essential list ships first, in order. A working core CRM beats a finished skeleton.

## Governance

This repo runs on the `ai-assisted-delivery` workflow: AGENTS.md policy before any agent session, verification gates per release, boot.dev lessons converted to applied code. TypeScript is deliberately the v1 language for exactly this reason: agent output here is reviewable at full strength. The Go extraction at v1.5 doubles as the exercise that changes that.

## Success criteria (what "v1 done" means)

- January invoices for Toekomst (retainer) and any overflow produced from the app — delivered via the Wise worksheet, the number minted by Wise and recorded in the books (ADR-019)
- Hours entered the same day they're worked, for one full month
- The rules (rate tier, day cap, gift labeling) enforced by tested TypeScript, not memory
- Nightly backup proven by restoring it once
- If those hold, the CRM has paid for itself before a single backlog item exists

---

_Jonathan Kaonga — JDev Online (KVK 93792670). This doc is the source of truth for v1 scope; changes to scope change this doc first._
