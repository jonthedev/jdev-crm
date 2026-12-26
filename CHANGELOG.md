# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Project documentation: `AGENTS.md` (rules for AI coding agents), `docs/strategy-v1.md` (scope, stack decisions, data model, 14-day plan), `docs/kickoff.md` (prep checklist, Docker strategy, skills shortlist), `README.md`, `CHANGELOG.md`
- Postgres database service via Docker Compose: `postgres:17-alpine` on a named volume with a healthcheck, bound to host `127.0.0.1:5433` — 5432 stays free for the machine-wide Homebrew postgres. Secrets and config come from a gitignored `.env` (see `.env.example`, placeholders only — never real credentials); the compose file hardcodes no values and refuses to start if any Postgres variable is unset
- Drizzle schema and the first migration for the six tables of the books — clients, engagements, hours_entries, invoices, invoice_lines, costs — NUMERIC money columns, intent-only hour kinds and the invoice lifecycle per ADR-012/013/014, the partial unique index that keeps one sent invoice per client per billing period, a delete guard on sent/paid invoices, and CHECK constraints for credit references, billing-period normalization, and totals; wired as `pnpm db:generate`, `pnpm db:migrate`, `pnpm db:studio`
- GitHub Actions CI gate (`.github/workflows/ci.yml`): lint, format check, typecheck, test, and build on every push and pull request — nothing merges red. The test step runs a schema smoke test (pure import, no database, no secrets in CI by design)

### Changed

- A fresh clone now gets exact tool versions: Node 22 (`.nvmrc`, `engines`) and pnpm 10.28.2 (`packageManager`)

### Fixed

- `pnpm lint` and `pnpm check` pass again: generated build output and third-party agent skills are no longer linted or formatted

[unreleased]: https://github.com/jonthedev/jdev-crm/compare/main...HEAD
