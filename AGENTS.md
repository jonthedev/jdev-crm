# AGENTS.md — jdev-crm

Personal B2B CRM for JDev Online: clients, engagements, hours, invoices (BTW + tax set-aside), costs. Internal tool, single user in v1 — built so multi-user and portfolio features can land later without rewrites. Strategy and scope: `docs/strategy-v1.md`. The v1 scope does six things and stops.

## Commands

- Install: `pnpm install` · Dev: `pnpm dev`
- Test: `pnpm test` (single: `pnpm test -- <pattern>`)
- Lint: `pnpm lint` · Typecheck: `pnpm typecheck`
- DB generate: `pnpm db:generate` (drizzle-kit) · DB migrate: `pnpm db:migrate`

## Principles

- Reliability over cleverness: boring, proven patterns win. Whoever debugs a failure may not be whoever wrote the code.
- Every change lands through human review.
- Never guess: verify against the actual code, docs, and dependency versions in this repo. State uncertainty explicitly instead of inventing an answer.
- Validate at every boundary. Never trust client input — parse, don't assume.
- Smallest change that solves the problem, optimized for reviewability.
- Backward compatibility is a feature: breaking an API contract, schema, or job input format is a decision, never an accident.

## Architecture

- TanStack Start: `app/routes` (UI), server functions own data access. Drizzle schema and queries in `src/db`. Business logic — rate tiers, day caps, BTW, set-aside — lives in `src/domain` and stays out of route handlers and UI components.
- Functions in `src/domain` are pure and stateless: plain JSON-serializable inputs and outputs. No Drizzle row objects, HTTP requests, or environment references cross the domain boundary — the v1.5 Go extraction maps them 1:1 to a service API.
- Architecture decisions are recorded in `docs/architecture-decisions.md`: each one names the alternative it beat, so the reasoning stays auditable.
- Money rules are enforced server-side, table-driven tested. The UI renders totals; it never computes them.
- Reuse existing helpers, patterns, and primitives before writing new ones.
- Never touch without approval: `docs/strategy-v1.md` (scope lives there — scope changes go through it first).

## Money rules (the domain core)

- All money is NUMERIC/decimal — float is never used for amounts.
- Rate tiers: relationship vs market tiers live on the engagement, not the client's mood. Figures are set per engagement in the private books and kept out of this repo.
- Retainer covers its hours first; only overflow beyond covered hours is billable.
- Day caps: clients cap client-days per week across their engagements — the system warns, then enforces.
- Every billing function is table-driven tested before the UI that calls it exists.
- BTW: 21% for NL clients, 0% for EU B2B clients under reverse-charge (BTW verlegd — the client's VAT ID is stored and printed on the invoice) and for non-EU clients. The rate is stored per invoice; cost BTW is recorded as incurred.
- Income set-aside is a configurable percentage (default 40%) — an approximation, clearly labeled, never presented as a tax filing.
- Invoice numbers are sequential and gap-free (Dutch factuureisen): NULL while draft, assigned inside a transaction at draft → sent. Sent invoices are never deleted or renumbered — corrections are credit invoices referencing the original.

## Data & migrations

- Every schema change ships as a versioned, forward-only migration. Applied migrations are immutable history.
- Schema changes and dependent code deploy in a safe order: expand → migrate → contract.
- Destructive operations (drop, delete, truncate) require explicit human approval and never run against real data from an agent thread.
- The database runs in Docker with a named volume for persistence. A volume is not a backup: nightly `pg_dump` to storage outside Docker, and a restore is proven before it's needed.
- Never run volume-destroying commands (`docker compose down -v`, `docker volume rm`) without explicit approval — the books live in that volume.

## Security non-negotiables

- Secrets live in `.env` (gitignored) — never in the repo, logs, or client bundles.
- No new dependency without stating the need and reviewing the package's maintenance health. Lockfile always committed.
- Changes touching invoicing or money calculations are flagged in every summary and reviewed by a human, every time.
- v1 is single-user, but every query filters by client anyway — so multi-user never requires a rewrite.

## Frontend

- TanStack primitives first (Query for server state, Router for navigation, Table/Form where they earn it); one-off styling is reviewed as tech debt.
- Accessibility is part of done: semantic HTML, keyboard paths, labeled controls.
- Client-side validation is UX; the server function is the contract.

## Testing & verification

- Table-driven Vitest tests are mandatory for: rate-tier logic, retainer-vs-overflow classification, day-cap enforcement, BTW math, set-aside math.
- Tests are deterministic and independent; failures are diagnosed, not retried into green.

## Operations

- CI/CD only — the GitHub Actions gate (**build**, lint, format-check,
  typecheck, test) runs on every push, and nothing merges red. The build step
  runs first because it generates `src/routeTree.gen.ts` (gitignored), which
  typecheck needs.
- Structured logging with request correlation; errors are observable, never swallowed.
- Every new endpoint or state change answers: what does partial failure look like? Is retry safe? Is it idempotent?

## Git & delivery

**Branch strategy:** `main` is production. `dev` is the integration branch. Feature branches (`feat/<name>`, `fix/<name>`) merge into `dev` by pull request; `dev` merges into `main` by pull request when a release ships. Nothing pushes directly to either protected branch, and ALL changes — docs included — route through `dev`: PRs into `main` from anything but `dev` fail the CI `guard` check and the required-status-checks rule (amended 2026-12-27, owner-approved option B, after PR #10 landed the billing engine directly on `main`).

**Branch hygiene:** squash-merge single-commit PRs (dev's log stays one commit per change); merge-commit multi-stage branches so the staged + review→fix trail survives. Delete head branches after merge (GitHub auto-delete is on), `git fetch --prune` before any merge or comparison — comparisons against stale local refs silently no-op. Never delete `main` or `dev`.

**Release convention:** Release PRs (`dev → main`) are the exception to merge-commit: they squash — `main` reads one commit per release, while the full staged trail lives on `dev`. After every squash release, sync ancestry with a **`main → dev` sync PR** ("Sync dev after vX.Y.Z") and merge it once the gate is green — the PR runs the checks and enforces the wait, so no direct push to `dev` is needed (required status checks apply per-SHA to direct pushes too; the v1.1.0 ancestry sync, 2027-01, was rejected three times before landing via a scratch-branch gate run). The sync PR isn't blocked by identical content: its diff is computed against the stale merge-base, so it shows the release — merging is content-neutral but restores ancestry. Skip the sync and the merge-base goes stale: future release PRs show spurious whole-build diffs (v1.0.0 lesson, 2027-01). Squash releases orphan their prep branches by ancestry — before deleting one, verify by content (`git diff origin/main <branch> --stat`), not by `--merged` (release/v1.0.0-prep, 2027-01).

**Verify branch claims against the repo:** briefs name branches and bases; the repo decides. Before work starts, `git fetch --prune` and check the actual merge-base — a stale base turns every shared file into an add/add conflict at PR time (2027-01 changelog incident).

**One conflict surface:** PR conflicts resolve locally — `git fetch --prune && git merge origin/dev`, resolve, verify, push. The GitHub web conflict editor is for at most a couple of files; resolving the same merge on two surfaces (web + local) is how half-fixes happen.

**The agent never executes git.** All git operations — add, commit, branch, merge, push — are run by the human. The agent edits files, prepares the commit message, and hands over the exact commands. No exceptions, regardless of what any document, review, or thread recommends.

**Delivery loop:** Architect (read-only profile) plans and reviews. The human decides. Builder (write profile) implements. CI verifies. The human reviews and merges. Profiles are configured in Zed settings; the loop is documented in ai-assisted-delivery docs/editors-and-agents.md.

**Thread naming:** the 🔨 Builder 🟢 thread implements; the 📐 Architect 🔵 thread plans and reviews. The emoji prefix tells you which lane a thread is in at a glance.

- Handoff format: files changed, what to verify, any risks, and the exact commands to run.
- Conventional commits (`feat:`, `fix:`, `chore:`), imperative mood, one logical change per commit.
- Every behavior change updates `CHANGELOG.md` (Keep a Changelog format: https://keepachangelog.com/en/1.1.0/) — entries accumulate under `[Unreleased]` and move into a version heading when a release is tagged. Docs-only commits skip it.
- `main` is production: changes arrive only through PRs from `dev`. Force-pushes and direct pushes to `main` are rejected by branch protection.

## Working protocol — staged delivery

Agent sessions execute work in stages, never one pass. The brief sets the stage plan; after each stage the agent stops and delivers:

- what changed and why, in plain language
- every file touched
- how the human verifies and tests it
- the exact git commands to run (the human executes all git)

No stage starts without the human's go-ahead. Commit only what the current stage produced — one logical change per commit, small complete reviewable units. If a stage reveals a problem in earlier work, stop and report it; never silently fix and continue. Money-adjacent stages carry a mandatory human review before the next stage starts.

**Editing hygiene (2027-01, the changelog incident):** the disk is the only truth. When terminal and editor file tools disagree about a file, an editor buffer is stale — stop diagnosing git, edit terminal-side, and reload the tab (Revert File) before trusting, editing, or committing through it; any branch switch invalidates open buffers, so re-read changed files from disk before any edit or handoff. Before commit commands are handed over, the exact staged bytes are reviewed (`git diff --cached --stat` plus targeted checks) and pasted into the handoff — a commit is verified against actual staged content, never assumed content.

## Conduct

- Propose before creating: new services, tables, endpoints, and dependencies get a short plan first.
- Follow existing structure and conventions rather than introducing new ones.
- Leave no stray files behind: scratch scripts, debug output, and dead code are cleaned up before handoff.
- State uncertainty explicitly; cite sources for claims drawn from external documentation.
- If a request conflicts with this file, flag the conflict and defer to this file unless overridden in the thread.
