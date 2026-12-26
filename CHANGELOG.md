# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- TanStack Start scaffold (pnpm, ESLint, TanStack Query)
- Postgres db via docker compose (loopback-only port, healthcheck, named volume)
- Drizzle schema + initial migration — constraint-hardened, delete-guard trigger
- GitHub Actions CI gate (`gate`: lint → format-check → typecheck → test → build)

### Changed

- A fresh clone now gets exact tool versions: Node 22 (`.nvmrc`, `engines`) and pnpm 10.28.2 (`packageManager`)

### Fixed

- `pnpm lint` and `pnpm check` pass again: generated build output and third-party agent skills are no longer linted or formatted

[unreleased]: https://github.com/jonthedev/jdev-crm/compare/main...HEAD
