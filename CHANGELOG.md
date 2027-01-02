# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Desktop sidebar shell (ADR-023): fixed left sidebar — brand + nav (Home, Clients, Hours, Invoices, Costs, VAT) with the brand accent on the active item — rendered once in the root shell; every route drops its centered max-width and fills the width (the money tables finally use the screen); below `md` the sidebar hides and a full-width top bar renders the same nav (one `NAV` array, two renderings, no JS). VAT joins the navigation — previously reachable only through the home card

## v1.1.0 (2027-01-01)

### Fixed

- `/vat` quarter navigation: the router JSON-parses search values (`?year=2026` arrives as the number 2026), but `validateSearch` gated on `typeof === 'string'` — every real URL failed its guard, fell back to the working quarter, and the router 307'd the navigation right back to where it started. Search params are now coerced with `Number()` and bound-checked; valid URLs round-trip untouched

### Added

- Aangifte prep view (stage 2a-iii): `/vat?year=YYYY&quarter=N` (tracker's search-param pattern) — warnings first (foreign-regime 3a/3b, the zero-VAT verify bucket, straddling invoices), then section cards per portal section with reported figures, derivation, and expandable source rows, a 5a/5e auto-totals card, and a plain-HTML portal checklist in entry order (copy-per-figure). Home's reserved slot fills: current-quarter card with 5e, warning count, and the link. Cost form gains the reverse-charge checkbox, the runbook entry rules as helper text, and a “Total incl. BTW” input that fills ex VAT + BTW via the tested `splitVatInclusive` (÷1.21)
- `getQuarterVatSummaryFn({ year, quarter })` — read-only aangifte prep per quarter (ADR-022, stage 2a-ii): returns the six portal figures, source buckets, exact derivation, and the three warning lists; fetches only the quarter's rows (via the domain's `quarterDateRange`) and delegates all math to the reviewed domain. Contract documented in `docs/server-functions.md`: key `['vat-summary', year, quarter]`, invalidated by cost mutations and invoice sent/paid transitions
- Btw-aangifte domain, stage 2a-i (ADR-022): `src/domain/vat-aangifte.ts` — `quarterVatSummary` computes the portal figures per quarter (1a from sent/paid nl_21 invoices by `issued_at`, 4a from reverse-charge costs with the rules-as-data self-assessment `SELF_ASSESSMENT_RATE_2027 = 21`, 5b exact-sum-then-rounded; 5a/5e from the rounded figures — the portal's own arithmetic), with source buckets, the exact pre-rounding derivation, and three warnings (foreign-regime invoices, the zero-VAT verify bucket, straddling invoices); `splitVatInclusive` is the ÷1.21 cost-entry split. Costs gain the `reverse_charge` flag (migration `0003`, expand-only, no backfill); the contract's `reverseCharge` defaults false so pre-flag callers stay valid. Table-driven tests carry the golden fixture (synthetic numbers, Q4 2026's structure) before any UI
- Remaining screens migrated to the component kit — costs, engagements, and invoices join the clients pattern (ADR-021): contract keys, error envelope, a11y, and the domain-language hints kept. `@tanstack/react-table` (v8, pinned — v9 is a fresh signals-based rewrite) brings column sorting to the clients, costs, and invoices lists; no pagination by design (pull when lists hurt). The hours tracker keeps its calendar; `dev/rpc` stays raw
- Home page (`/`) — the app's spine: this-month card (logged hours per active engagement with the covered-pool state, server warnings rendered verbatim), outstanding invoices (sent + unpaid, amount and days since sent, click to detail), and ready-to-invoice (the draftable periods, one click assembles the draft — same wiring as the invoices screen). Layout reserves the slot for the VAT quarter preview card (stage 2). Hours rollups are display aggregation of returned rows (tracker precedent); every money figure is a contract return shape
- shadcn-style component foundation (ADR-021): nine ui components copied into `src/components/ui` (button, card, checkbox, dialog, input, label, select, table, textarea) on Radix primitives + Tailwind v4, with the j-dev.online brand tokens in `styles.css` (light #359268, dark #34d399)
- Clients screen migrated to the foundation — the reference pattern for the remaining screens (contract keys, error envelope, a11y, domain-language labels)

### Removed

- the stray `cn` npm dependency — the components import the local `cn` util (`src/lib/utils.ts`, clsx + tailwind-merge)

## v1.0.0 (2026-12-31)

### Added

- TanStack Start scaffold (pnpm, ESLint, TanStack Query)
- Postgres db via docker compose (loopback-only port, healthcheck, named volume)
- Drizzle schema + initial migration — constraint-hardened, delete-guard trigger
- GitHub Actions CI gate (`gate`: lint → format-check → typecheck → test → build)
- Server-function API layer (`src/functions`, TanStack Start): typed result envelope with a five-code error taxonomy and zod-validated inputs at every boundary — CRUD for clients, engagements, hours, and costs; invoice draft assembly from the books; and the gapless draft → sent number transaction (advisory-locked per issue year, ADR-009). Migration 0001 links `invoice_lines.cost_id` so a reimbursable cost can never be billed twice (ADR-007). Contract reference for the UI: `docs/server-functions.md`
- Domain purity guard: ESLint `no-restricted-imports` scoped to `src/domain` (ADR-010) — CI fails on database, environment, or framework imports crossing the v1.5 extraction boundary
- `pnpm db:reset` (`scripts/reset-db.sh`): confirmation-guarded local reset — drop schema, replay migrations; test-data only, per the production-zero protocol
- Hours tracker UI: `/engagements` picker plus `/engagements/$id?month=YYYY-MM` — month navigation via validated search params, engagement picker, entry form (billable / gift), and delete + re-create as the correction flow (query keys and invalidation per `docs/server-functions.md`)
- Engagement creation form on `/engagements` (client picker, optional retainer + covered hours, single overflow rate, currency, term dates) — create-only: terms are immutable per ADR-017
- Cache key `['engagements', 'all']` for `listAllEngagementsFn` (the picker's read) — extends the documented key table; engagement mutations now also invalidate it
- Per-day hours bound: entries are capped at 24 h, enforced at the schema boundary (`hoursEntryCreateSchema` refine, table-driven tested), as DB CHECK `hours_entries_hours_max` (migration `0002_omniscient_mindworm.sql`), and in the form (`max=24`, per-day label hint) — an entry is one calendar day's hours; a week is logged as per-day entries. Hours input uses `step="any"` with `min="0"` so the spinner counts whole hours from zero (zero itself is refused server-side) while any 2-decimal value stays accepted (server-enforced)
- Invoices UI (Stage 5d, lane B — ADR-019): `/invoices` list + draft assembly form (client → engagement → period) and `/invoices/$id` detail — lines, totals, and the earnings block (set-aside % + net after set-aside, all server-computed) rendered from the contract shapes
- Wise entry worksheet on the draft detail: each Wise form field with its exact value (line items as qty 1 × amount, per-regime tax instruction, reverse-charge note with the client VAT ID, verification total)
- `recordInvoiceSentFn` (Wise number + issue date, draft → sent) and `markInvoicePaidFn` (paid date, sent → paid) — lane B's status flow; duplicate Wise numbers refuse as `conflict`, re-recording refuses as `domain`
- `getInvoiceFn` returns `costDescription` on reimbursable lines (read-side join) and the earnings fields `setAsidePct` / `setAside` / `netAfterSetAside`
- Flow pass — calendar tracker: the hours tracker renders a Monday-first month grid; in-term days are clickable (out-of-term days muted), each cell shows the day's billable and gift totals, the picked day pre-fills the entry form and the date stays sticky after logging, and the form's date bounds mirror the engagement term
- Flow pass — "Ready to invoice": the invoice form's client/engagement/year/month pickers are replaced by the data itself — each engagement's months holding billable hours (server-computed, gifts excluded) with an invoiced flag, one click to assemble (`listDraftablePeriodsFn`, key `['invoices', 'draftable']`)
- Flow pass — term guard: hours dated outside the engagement term are refused server-side (`assertHoursWithinTerm`, table-tested) with a domain error naming the boundary
- Covered-pool warning: when a month's billable hours exceed `coveredHoursMo`, `listHoursFn` returns an amber warning with the overflow hours and the signed overflow rate — computed at read by the tested `classifyHours` (pay-as-you-go engagements skip it: every hour is overflow by design); overflow surfaces on the tracker, not discovered on the invoice
- Draft lifecycle — the period freeze: drafts are working documents, deletable until sent (`deleteInvoiceDraftFn` + a Delete-draft action on the draft detail; sent/paid refuse — ADR-009). While a draft covers a client + month, hours cannot be added or removed (delete the draft to correct); once an invoice is sent/paid, deletions stay refused (corrections are credit invoices) and additions are recorded with an invoiced notice — a draft can never silently diverge from the books
- Costs ledger (`/costs`): list (date, description, category, ex-VAT + BTW, client link, reimbursable flag), create form, and per-row **edit / duplicate / delete** — edit prefills the form (the clients-screen pattern), duplicate prefills with a cleared date for recurring subscriptions, delete confirm-gates; billed costs (on an invoice line) refuse edit and delete as `domain` — corrections are a credit invoice + a new cost record (ADR-007/018). Invalidates `['costs']` + `['invoices']` per the contract map

### Changed

- The day cap (ADR-014) is enforced at hours entry, server-side: the client's worked days in the entry's Monday–Sunday week — across all their engagements, gifts included — are checked against `max_days_per_week`; beyond the cap the entry is refused with a domain error, and warn-level weeks surface via `listHoursFn` warnings (amber on the tracker). The last money rule that was memory-enforced is now code — `weekBounds` / `prospectiveWeek` join `checkDayCap` in the domain, table-tested
- Invoice delivery stays in Wise (owner decision, 2026-12-30 — ADR-019, strategy scope amended): the CRM computes and records, Wise mints the numbers of record and handles delivery/payment. `sendInvoiceFn` (CRM-minted gapless numbering) stays built and tested but is not the operational path; the printable invoice view (ADR-008) is deferred
- A fresh clone now gets exact tool versions: Node 22 (`.nvmrc`, `engines`) and pnpm 10.28.2 (`packageManager`)
- CI gate **builds first** (generating `src/routeTree.gen.ts`) and the generated route tree is **no longer tracked** — fresh checkouts typecheck after the build step, and forgetting to stage the generated file can no longer turn CI red

### Fixed

- Monthly hours queries use the domain's true period bounds — a hardcoded month end of `-31` crashed every February ("date/time field value out of range: 2027-02-31"), breaking both the hours tracker and invoice draft assembly for non-31-day months
- Assembling a draft for an empty period (no retainer, no billable hours, no unbilled reimbursable costs) now returns a `domain` refusal carrying its real message ("nothing to invoice for YYYY-MM") — previously surfaced as a vague `internal` error, via a domain-local `NothingToInvoiceError` mapped at the boundary
- Hours input accepts any positive 2-decimal value (step now mirrors the money schema) — whole hours like 40 are no longer nudged to 40.01 by the browser's step validation
- `pnpm lint` and `pnpm check` pass again: generated build output and third-party agent skills are no longer linted or formatted

[unreleased]: https://github.com/jonthedev/jdev-crm/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/jonthedev/jdev-crm/compare/v1.0.0...v1.1.0
