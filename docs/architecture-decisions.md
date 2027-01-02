# Architecture decisions — jdev-crm

**Updated:** 2026-12-26 · **Status:** all accepted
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

## ADR-009 — BTW is per-invoice configurable; invoice numbers are sequential and gap-free

**Context (2026-12-22):** the pipeline targets UK, US, and EU clients. Dutch factuureisen require a sequential, gap-free, unique invoice number on every sent invoice, and BTW treatment differs by client: 21% for NL, 0% under EU reverse-charge (BTW verlegd, client VAT number on the invoice), 0% for non-EU clients.

**Alternatives rejected:** hardcoding 21% for every invoice (breaks reverse-charge and export billing). Deleting or renumbering sent invoices (violates factuureisen and audit history).

**Decision:** `vat_rate` stored per invoice (default 21, 0 where reverse-charge or export applies), client `vat_id` stored on the client record, invoice numbers assigned inside a transaction at the draft → sent transition, and corrections issued as credit invoices referencing the original.

**Consequence:** one billing engine handles NL, EU, and non-EU clients from day 1; the print view states BTW verlegd where applicable; the books survive an audit. Cost: the invoice number assignment must be transactional, not a counter read.

## ADR-010 — `src/domain` is pure and serializable (the v1.5 boundary)

**Context (2026-12-22):** the plan extracts the billing and PDF domain into a Go service at v1.5. A clean boundary makes that extraction mechanical instead of a rewrite.

**Alternative rejected:** letting domain functions accept Drizzle row objects and HTTP request context (faster to write, but every function signature would be rewritten at extraction time).

**Decision:** functions in `src/domain` are pure and stateless: plain JSON-serializable inputs and outputs, no Drizzle objects, no HTTP context. Drizzle rows convert to plain objects at the call boundary.

**Consequence:** every domain function maps 1:1 to a Go handler signature and struct set; unit tests run without a database or HTTP layer. Cost: thin conversion functions at the edges.

## ADR-011 — Git delivery model: protected `main`, integration `dev`, agent never executes git

**Context (2026-12-22):** agents in this workflow hold broad tool access, including terminal commands with git reach. A prose-only rule does not stop an action; enforcement must live in tooling. Per the house doctrine, machine-checkable rules belong in CI, branch protection, and permission walls.

**Alternative rejected:** relying on agent behavior plus per-command approval prompts. Approval prompts work only while the human reads every one, and they become a rubber stamp once a pattern of prior approvals is established.

**Decision:**

- `main` is production: protected on GitHub, changes arrive only through pull requests.
- `dev` is the integration branch: feature branches (`feat/<name>`, `fix/<name>`) merge into `dev` by pull request; `dev` merges into `main` when a release ships.
- The agent never executes git. It edits files, prepares the commit message, and hands the exact commands to the human, who runs them.

**Consequence:** unauthorized publication becomes impossible — a push to protected `main` is rejected by GitHub regardless of what the agent attempts. Cost: every delivery is a branch + PR + merge (~30 seconds), and renders, docker builds, and git operations are all run by the human. Accepted deliberately.

**Enforcement (GitHub settings, live as of 2026-12-27):** rulesets on `main` and `dev` — pull request required before merging; required status checks: `gate` on all PRs, and `guard` on PRs into `main` (fails any PR not coming from `dev` — enforced after PR #10 landed the billing engine directly on `main`). Force-pushes blocked on both. The merge-method convention (squash single-commit PRs, merge-commit multi-stage branches) and branch hygiene (auto-delete head branches, `git fetch --prune`, never delete `main`/`dev`) live in AGENTS.md, Git & delivery.

## ADR-012 — Hours classification is computed, never stored

**Context (2026-12-24):** the strategy sketch stored `kind ∈ ('retainer','overflow','gift')` on hours entries — conflating intent (a gift is chosen at entry) with derived state (retainer vs overflow depends on cumulative hours vs covered hours). Stored classification goes stale on every edit, and "retainer covers its hours first" would be enforced by memory — the exact failure this app exists to remove.

**Decision:** hours entries store intent only (`kind ∈ ('billable','gift')`; the `billable` boolean is dropped as derivable). Retainer-vs-overflow classification is computed by pure functions in `src/domain` at read/invoice time. Invoice lines snapshot the computed kind — a sent invoice is an immutable record, so snapshotting there is correct.

**Consequence:** entries stay truthfully classified no matter how they're edited; fits ADR-010's serializable boundary (functions map 1:1 to the future Go service). Cost: classification is recomputed rather than read from a column.

## ADR-013 — Invoice lifecycle: billing period, issue date, credits, one active invoice

**Context (2026-12-24):** the sketch had no dates (Dutch factuureisen require a factuurdatum on every invoice), an ambiguous `month` (December's work is invoiced in January — which month?), no credit-invoice support despite ADR-009 promising corrections as credits, and no guard against billing the same month twice.

**Decision:** `billing_period DATE` (the month being billed) + `issued_at DATE` (factuurdatum, set in the same transaction as `invoice_number` at draft → sent) + `paid_at DATE NULL`; `kind ∈ ('invoice','credit')` with `corrects_invoice_id` FK to the original; a partial unique index on `(client_id, billing_period)` for sent/paid invoices — drafts stay regenerable (NULL-numbered, deletable), credits are excluded.

**Consequence:** completes ADR-009's promise at the schema level; kills the worked-month/issue-month ambiguity; a period can never be billed twice. Cost: draft regeneration is delete-and-recreate, and the unique index must exclude credits (they reference the same period as the original).

## ADR-014 — Day cap lives on the client; rate tier is a label

**Context (2026-12-24):** doc conflict — the strategy sketch put `max_days_per_week` on clients, AGENTS.md says "engagements may cap client-days per week." A client-day is inherently a client-level count: a day worked for that client, across whatever engagements.

**Decision:** the cap lives on `clients.max_days_per_week`, enforced against the client's total weekly hours across all their engagements. `clients.rate_tier` (`relationship` | `market`) is display/filter only — all math reads engagement figures, per the AGENTS.md rule that rates live on the engagement, not the client's mood.

**Consequence:** resolves the conflict in favor of the strategy sketch; v1's one-engagement-per-client reality satisfies AGENTS.md's wording either way. If per-engagement caps ever become real, they are an expand-safe addition. The AGENTS.md day-cap line was reconciled to this wording on 2026-12-24 with explicit owner approval — policy files are never silently rewritten.

## ADR-015 — AI integration constraints: text-only, zero-PII, provider-agnostic (design deferred)

**Context (2026-12-26):** the strategy backlog holds AI integration as "deliberately undesigned until pulled." A review of the risks — vendors absorbing business data for training, GDPR cross-border transfers to non-EEA processors (an external LLM API, e.g. Z.ai — terms unverified), client NDAs, and LLM non-determinism against Belastingdienst audit strictness — produced boundary rules worth recording now, while the design itself stays deferred per the pull rule.

**Decision:** when AI integration is pulled, any design must pass four constraints:

1. **Deterministic-only money.** All arithmetic, VAT logic, and tax aggregation stay in tested TypeScript/SQL (ADR-004/006/010). LLMs get unstructured text only — descriptions, summaries, drafts.
2. **Zero-PII prompting.** Client identifiers (legal name, contact, email, KVK/VAT, IBAN, rates) are stripped before any API call; metadata merges back locally at render time.
3. **Explicit opt-out.** NDA-sensitive engagements can exclude AI processing entirely. The opt-out flag lands as an additive migration together with the integration — never before (pull rule; no schema for absent features).
4. **Provider-agnostic.** Vendor terms (training exclusions, processing location, DPAs) are verify-at-pull-time facts, never load-bearing assumptions; the text layer stays thin and swappable.

**Consequence:** the pull rule holds — no schema, no prompts, no provider commitments today. When pulled, the design starts from these four rules instead of a blank page. Cost: none until then.

## ADR-016 — Client country drives the VAT regime; invoices snapshot the regime

**Context (2026-12-26):** the schema could not derive BTW treatment: `clients` had no country, and `vat_id` cannot distinguish an NL client from an EU B2B one (both carry VAT IDs). The print template must state "BTW verlegd" only for EU reverse-charge (ADR-009) — a bare `vat_rate = 0.00` loses the why, and deriving the statement at print time from live client data would let historical invoices shift when a client's classification changes. The target market spans NL, EU, UK, and US; post-Brexit the UK sits with the US in the non-EU export bucket. Dutch invoices additionally require the buyer's name and address, which the client model lacked.

**Alternatives rejected:** regime as print-time derivation — breaks snapshot immutability; regime as a client attribute without country — underivable from the data the books actually hold.

**Decision:** add `clients.country` (ISO 3166-1 alpha-2, free — any country; target market NL/EU/UK/US) and `clients.address` (print requirement). At invoice generation, derive the regime from country + VAT ID validity — `nl_21` (NL), `eu_reverse_charge` (EU B2B), `non_eu_zero` (rest, including UK/US) — and snapshot it onto `invoices.vat_regime` alongside `vat_rate`. Exact place-of-supply edge rules are confirmed with the accountant before the first non-NL invoice (kickoff open question, unchanged).

**Consequence:** the print template renders the correct statement from each invoice's own snapshot — history never shifts when a client moves or changes classification — and the billing engine's BTW function takes regime as a table-driven input. Lands as forward migration 0001 (pure additive: two columns + one enum, no regeneration) at the start of the billing-engine stage. Cost: one enum, two columns, one derivation rule to table-test.

## ADR-017 — One overflow rate per engagement; term resets are new engagements

**Context (2026-12-26):** the strategy sketch stored `overflow_rate_low`/`overflow_rate_high`, but no document ever defined a selection rule (the long-open "Q8"). The 2027 arrangement plan (private books, deliberately not in this repo) settles why: meerwerk is priced at a single rate chosen at signing — the two columns modeled the negotiating band as if it were two operational rates. Contract-market practice matches: clients price one hourly rate through their procurement systems.

**Alternatives rejected:** two columns holding equal values (one fact stored twice — drift bait); keeping two columns for a hypothetical future two-tier client (pull rule: expand-safe to add the day one is real).

**Decision:** engagements carry a single `overflow_rate`. A term reset during a relationship (rate change, contract amendment) becomes a new engagement record bounded by `started_at`/`ended_at` — each engagement is an immutable set of terms; there is no rate history to track. Retainer-less pay-as-you-go engagements were already supported (NULL retainer and covered hours): the legacy retainer client and the future market client are one model with different data. Fixed-fee milestone billing stays unmodeled until a client chooses it — backlog candidate.

**Consequence:** the billing engine prices overflow as hours × rate — no tier logic exists to design or test. The engine gains a parameterized warning: an engagement's effective hourly rate below the statutory ZZP presumption threshold (Wet DBA; 2027 value €38/hr — rules-as-data, yearly, accountant-verified) flags the arrangement. The schema change lands in the billing-engine stage's regeneration of migration 0000.

## ADR-018 — A reimbursable cost bills at most once, ever

**Context (2026-12-26):** ADR-007 promises client-tied reimbursable costs surface as invoice lines, but the frozen schema had no link between a cost and the line that billed it — the same cost could appear on two invoices (ADR-013's index guards one-invoice-per-period, not one-line-per-cost). Surfaced while designing `createInvoiceDraftFn`; landed as additive migration 0001 on the empty dev DB, disclosed for retro-approval.

**Decision:** `invoice_lines.cost_id` (FK RESTRICT — a billed cost cannot be deleted) + a partial unique index `WHERE cost_id IS NOT NULL`: one invoice line per cost across all time. Credit lines carry `cost_id` NULL — the original line holds the link; a credit references the invoice, not the cost. A reversed-then-rebilled cost is a new cost record, never line reuse.

**Consequence:** double-billing a reimbursement is structurally impossible — the database enforces it, not discipline. Cost: the re-bill edge requires a new cost record; accepted, the invariant errs safe.

## ADR-019 — Invoice delivery stays in Wise; the CRM computes and records

**Context (2026-12-30):** The owner invoices through Wise (banking, templates, payment links, automatic paid-tracking in one place — two real invoices to date). ADR-008/009 planned the CRM as the invoice of record: server-rendered print view and gapless self-minted numbering, both built and tested before the invoices UI. Lane decision taken before Stage 5d was built.

**Decision:** Wise mints the invoice numbers of record and handles delivery and payment collection. The CRM assembles the draft (hours + retainer + costs, BTW regime, totals, set-aside), renders a Wise worksheet — each Wise form field with its exact value — and records the Wise reference plus sent/paid dates, keeping the books single-entry and complete. `sendInvoiceFn` (ADR-009 gapless minting) stays in the codebase, tested, unused operationally.

**Consequence:** no double-entry of amounts (the worksheet is the seam), but the number sequence lives in Wise — one sequence of record, maintained there. ADR-008's print view is deferred until invoicing ever moves in-house. Marking sent/paid stays manual (two clicks) until Wise payment webhooks are pulled — a backlog candidate that drags the deployment-host decision with it.

## ADR-020 — Deployment: local-only at v1

**Context (2026-12-30):** The Pending deployment question (recorded 2026-12-28) came due at v1 completion. Single user; the compose stack runs on the laptop; backups are runbook-proven; remote access is currently covered by Tailscale.

**Decision:** v1 runs local-only — laptop compose + proven backups, per the first Pending candidate. The always-on host pulls with Wise payment webhooks or when Tailscale stops covering remote access; the off-machine backup copy joins at the same moment (a backup on the same disk as the books is not a backup).

**Consequence:** zero recurring cost and no deployed surface at v1 — the trade is availability tied to one machine, with backups load-bearing until the pull. Managed cloud and Kubernetes stay rejected per ADR-005; the Wise-webhooks backlog item drags this decision with it when pulled.

## ADR-021 — shadcn-style component foundation, wearing the j-dev.online brand

**Context (2027-01):** v2's data-heavy surfaces (aangifte prep, summary cards) plus a half-migrated UI after the clients-screen R&D made the known-gaps trigger fire: consistency pain. Alternatives rejected: full runtime libraries (Mantine/Chakra — wrong shape beside Tailwind v4, real dependency surface); staying hand-rolled (compounding cost per screen).

**Decision:** shadcn-style — Radix primitives + Tailwind v4, components copied into `src/components/ui` per screen (no runtime dependency lock-in). Tokens in `styles.css` carry the j-dev.online brand greens (one brand system across properties — light #359268, dark #34d399). TanStack Table joins as the headless engine under the Table skin for list screens (the canonical pairing — new dependency, stated need: sorting for the books lists).

**Consequence:** one style kit, accessibility from Radix primitives, components reviewed as repo code — no silent upgrades, ever. Migration is mechanical from the clients pattern. Cost: copy-in components are updated deliberately.

## ADR-022 — Aangifte math: integer cents, per-section whole-euro rounding in portal order

**Context (2027-01):** Q4 2026 was filed by hand from the runbook; the prep
view must reproduce the portal's arithmetic exactly. The portal accepts
whole-euro figures per section and auto-computes 5a/5e from the entered
values.

**Alternatives rejected:** per-entry rounding (drifts — and the filed 5b
proves component-rounding wrong: round(114.67)+round(14.62) = 130, but 129
was filed: exact-sum-then-round is the rule); float sums (never — AGENTS.md);
rounding in the view (untestable, violates totals-in-domain); computing 5a/5e
from exact values (mismatches the portal's auto-totals).

**Decision:** all sums exact in integer cents (money kernel). Each reported
figure — 1a base, 1a VAT, 4a base, 4a VAT, 5b — is the whole-euro rounding of
its own exact computation (HALF_AWAY_FROM_ZERO: 14.6181 → 15). 5a = 1a VAT +
4a VAT, and 5e = 5a − 5b, computed from the ROUNDED values — the portal's own
arithmetic. Sources: **1a** = invoices, regime nl_21, status sent/paid,
`issued_at` in quarter. **4a** = costs flagged reverse-charge, `date` in
quarter; self-assessment at the rules-as-data rate, computed, never stored.
**5b** = sum of `costs.vat` in quarter + the 4a self-assessment,
exact-sum-then-rounded.

**Consequence:** foreign-regime invoices in a quarter surface a warning
(sections 3a/3b not computed — file per the runbook, never silent); unflagged
zero-VAT costs surface in the verify-bucket; straddling invoices show their
timing. All warnings computed domain-side, rendered view-side.

## ADR-023 — Desktop sidebar shell, full-width content

**Context (2027-01):** every screen centered itself (`max-w-4xl`/`max-w-5xl`, `mx-auto`) inside a centered top nav. On a desktop-first internal tool (owner decision: mostly used on a computer, not a phone) that surrendered half the screen, and the money tables — clients, costs, invoices — paid for it. The shape the owner wanted was concrete: the Z.ai usage dashboard — fixed navigation, content that uses the width.

**Alternatives rejected:** keeping the centered column (tables truncate; dashboard cards idle at half width); a full-width top bar with the old stacked layout (nav is stable chrome, not content, and horizontal links stop scaling as sections grow); a layout/runtime dependency (the shadcn-style foundation is copy-in per ADR-021 — layout is two divs and CSS, not a package); a collapsible-drawer sidebar with state (a desktop-first tool does not need drawer machinery to be usable on a phone).

**Decision:** a fixed-width left sidebar (`w-56`, full height, sticky, brand accent on the active item) rendered once in the root shell, with one `NAV` array rendered twice — sidebar on `md+`, a full-width top bar below it (no JS, no state). Every route drops its centered max-width and fills the remaining width. VAT joins the navigation — it was previously reachable only through the home card.

**Consequence:** data tables and dashboards use the screen; adding a section is a one-line `NAV` entry. Costs: prose-heavy pages would get long line lengths (none exist today — if one appears, it caps itself locally); the mobile fallback is a top bar, not a drawer, by deliberate trade-off.

## v1.5 shortlist (not yet decided — each gets an ADR before it lands)

- Money math: `shopspring/decimal` (exact decimal, mirrors the NUMERIC discipline)
- PDF generation: `maroto` or `gofpdf`, or Typst CLI wrapped in Go — compared when pulled
- Structured logging: `log/slog`, matching the AGENTS.md logging rule
- Observability: Prometheus `/metrics` endpoint + `/healthz` readiness probe
- Image: multi-stage Dockerfile, `CGO_ENABLED=0` static binary on distroless nonroot
- Supply chain: trivy container scan as a required step in the CI gate

## Pending — deployment host, decided at v1 completion (recorded 2026-12-28)

Not an ADR yet: no decision made. The candidates were named at the backend review grill so the eventual choice is between known options, not a discovery under time pressure.

- **Laptop compose + proven backups** — zero recurring cost, ADR-005 reasoning holds; availability tied to one machine, and backups become load-bearing.
- **One cheap always-on host, same compose stack** — small monthly cost; the ADR-005 pattern shipping the way it does for client deployments.

Trigger: clients UI complete. Rejected up front: managed cloud and Kubernetes — per ADR-005, one user on one host has nothing to orchestrate.

**Resolved by ADR-020 — local-only at v1 (2026-12-30).**

---

_Each decision supersedes only what it explicitly names. New decisions append with date and context; superseded entries stay for the record._
