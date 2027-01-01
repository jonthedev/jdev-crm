# JDev CRM — strategy (v2)

**Status:** owner-approved plan, 2026-12-31. Doctrine unchanged from v1: the pull
rule governs — built when pulled by pain, in priority order, never before.

**Purpose:** v1 runs the books. v2 removes the quarterly tax chore and the
manual-workarounds that the first real quarter exposed.

## Scope

1. **Quarterly btw-aangifte preparation** — section sums (1a / 4a / 5b / 5e)
   computed from the ledger per quarter, exact-integer math, whole-euro
   per-section rounding (portal order), read-only. The filing itself stays human
   (DigiD → Mijn Belastingdienst); the CRM prepares, the owner checks and files.
   Includes: reverse-charge flag on costs (explicit 4a bucket), and the cost-entry
   derivation helper (÷1.21 split, split-rules guidance).
   Pull evidence: Q4 2026 filed by hand from a runbook. Deadline: Q1 2027 filing.
   Proven when: the prep view reproduces the filed Q4 return exactly.
2. **Multi-currency costs** — original currency + amount, EUR equivalent from
   the bank statement (the authoritative conversion — no rate API), rate implied
   and stored. Pull evidence: recurring USD costs, converted by hand each month.
   Invoice-side multi-currency stays backlog until a real foreign-currency invoice.
3. **Credit-invoice UI** — the one books operation with no UI. Schema and domain
   already support it (ADR-009/013). Insurance-grade: built in the first open
   slot or at the first real correction, whichever comes first.

## Style foundation

shadcn-style components (Radix + Tailwind v4, copied in per screen, no runtime
dependency) — first components land with the aangifte view; the choice gets an
ADR when it lands. Trigger: v2's data-heavy surfaces.

## Backlog (pulled by pain, as ever)

Printable invoice (trigger: Wise breaks) · deployment host + off-machine backup
(trigger: Wise webhooks / Tailscale gaps) · NL income-tax module (trigger: 2027
filing prep; rules-as-data, accountant-validated) · earnings projections ·
AI integration (behind ADR-015's four constraints) · multi-user, email sending,
payment processing, analytics · invoice multi-currency (trigger: first real
foreign-currency invoice).

## Non-goals

Filing automation (DigiD and submit stay human) · auth/multi-user · anything
public-facing.

## Success criteria

- Q1 2027 aangifte prepared from the app, cross-checked once against the hand
  method, filed by the human — in minutes, not an evening
- USD costs recorded with currency + bank-EUR + implied rate, no hand conversion
- A correction (when one happens) done through the UI, not SQL
