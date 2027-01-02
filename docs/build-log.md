# Build log — jdev-crm

One entry per build arc: what shipped, how it went, and — on the final entry —
the handoff to the website agent (j-dev.online case study).

## v1 — shipped 2026-12-31 (final entry)

**The arc (2026-12):** strategy v1 locked the essential cutline — clients,
engagements, hours, invoices, costs, and the money rules behind them — then the
build ran staged: billing domain first (rate tiers, retainer-vs-overflow, day
caps, BTW, set-aside, gapless draft → sent numbering), table-driven tested
before any UI called it; then the screens (hours tracker with its calendar,
engagements, invoices with the Wise worksheet, costs ledger); then flow passes
and hardening. Twenty-one ADRs recorded along the way, each naming the
alternative it beat. v1.0.0 went out through the first squash release — which
taught the ancestry-sync rule now in AGENTS.md (a squash release stales the
merge-base, and the next release PR shows spurious whole-build diffs until dev
syncs origin/main).

**What it proved:** one person plus an agent loop — Architect plans, Builder
implements, CI gates, human reviews every stage — can take a real business's
books from strategy to shipped in about two weeks, with the money math never
trusted to the UI and every schema change a forward-only migration.

**Handoff to the website agent:** v1 is the case-study candidate for
j-dev.online. Source material: `docs/strategy-v1.md` (scope discipline — the
cutline and what stayed out), `docs/architecture-decisions.md` (the decision
trail), CHANGELOG `v1.0.0` (the feature arc), and the ai-assisted-delivery repo
for the method itself. Positioning: a production B2B CRM running a real
business's books — built AI-assisted, human-gated, money-grade. Numbers only
from `personal/metrics-ledger.md` — no ledger entry, no claim. The case study
lands in `jdev/app/data/`, and `jonthedev` syncs when it does.
