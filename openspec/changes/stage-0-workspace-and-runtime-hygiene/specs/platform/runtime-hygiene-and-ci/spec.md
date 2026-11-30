# Runtime Hygiene and CI Baseline

## Purpose

Establish a clean, secure, cross-platform repository baseline with trusted-local loopback bindings, externalized credentials, accurate FastAPI route registration, worker environment parity, and automated lint and test CI gates before major refactoring begins.

## ADDED Requirements

### Requirement: Loopback-Only Host Port Exposure and Externalized Compose Credentials
All host-exposed infrastructure and debugging ports in `docker-compose.yml` MUST bind exclusively to `127.0.0.1`, and database credentials MUST be injected via `${POSTGRES_PASSWORD}` environment interpolation rather than hardcoded plaintext literals repeated across services.

#### Scenario: Operator inspects Compose port bindings and password configuration
- **WHEN** `docker compose config` is rendered from `docker-compose.yml` with a custom `POSTGRES_PASSWORD` value in `.env`
- **THEN** PostgreSQL (`5433`), Redis (`6379`), debugpy (`5678`), and Scrapyd (`6800`) bind to `127.0.0.1` on the host
- **AND** every database connection URL reflects the configured `${POSTGRES_PASSWORD}` without hardcoded `dev_password` overrides

### Requirement: Deduplicated FastAPI Router Registration and Worker LLM Parity
The FastAPI application in `backend/app/main.py` SHALL register each API router exactly once, and `enrichment-worker` in `docker-compose.yml` MUST receive the same LLM provider and API key environment variables as `backend-api` so `.env`-only setups behave identically across API and worker runtimes.

#### Scenario: Inspecting OpenAPI routes and enrichment worker environment
- **WHEN** the FastAPI application starts and generates its OpenAPI schema
- **THEN** routes from `app.api.skills` appear exactly once without duplicate route entries from `root_router.py` and `main.py`
- **AND** `enrichment-worker` receives `LLM_PROVIDER`, `CUSTOM_*`, `GEMINI_*`, `ANTHROPIC_*`, and `ZHIPU_API_KEY` environment variables

### Requirement: Clean Repository Hygiene and Cross-Platform Line Endings
The repository MUST exclude OS metadata (`__MACOSX/`, `._*`), credential-extraction helper scripts (`get-docker-cred.ps1`), and large binary test/research artifacts (`*.trace.zip`, compressed receipt dumps) from Git tracking, MUST track all backend tests under `backend/tests/` and architecture docs under `docs/adr/` without fragile per-file `.gitignore` whitelists, and MUST enforce LF line endings via `.gitattributes` (CRLF only for `.ps1` and `.cmd`).

#### Scenario: Running git status on Windows host
- **WHEN** a developer runs `git status --short` on Windows 11 in the repository root
- **THEN** the command completes in under 3 seconds with zero `__MACOSX/` clutter, zero missing long-path `.trellis/tasks/archive/` deletions, and zero spurious LF/CRLF warnings on modified source files
- **AND** all 150 backend test modules under `backend/tests/` are tracked without requiring manual `.gitignore` exceptions

### Requirement: Functional Local Verification Toolchain and Automated CI Gate
Both frontend (`eslint`, `vitest`) and backend (`ruff`, `pytest`) checks MUST run cleanly on Windows 11 and in `.github/workflows/ci.yml`, with `frontend/package.json` declaring ESLint v9 and `@eslint/js` matching `frontend/eslint.config.js`.

#### Scenario: Executing lint and unit test gates locally and in CI
- **WHEN** `npm run lint` and `npm test` run in `frontend/` and `pytest --collect-only -q backend/tests` runs on the host or in GitHub Actions CI
- **THEN** ESLint v9 evaluates `frontend/eslint.config.js` with exit code 0 without missing `@eslint/js` or missing `.cmd` shim errors
- **AND** `pytest` collects all backend test modules with zero `ModuleNotFoundError` errors (including `psutil`)
