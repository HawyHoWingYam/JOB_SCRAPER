# Proposal: Stage 0 — Workspace Hygiene, Windows Dev Baseline, Runtime Security & CI

## Why

The repository currently has critical workspace, Git hygiene, Windows local verification, and runtime security defects that block safe refactoring across Stages 1–6:

1. **Workspace & Git Bloat**: An untracked `__MACOSX/` folder (80,267 AppleDouble files, missing from `.gitignore`) causes `git status` timeouts; `.trellis/tasks/archive/` accounts for 96.4% of tracked files (30,817 files, ~570 MiB `.git` pack including MB-sized Playwright `.trace.zip`, `.tar.gz`, `.json.gz`, and `.png` artifacts), with 4,661 tracked archive files missing on disk due to Windows `MAX_PATH` limits; branch `codex/offertoday-it-coverage-20260702` is 850 commits ahead of `origin` with 33 uncommitted modified files and pervasive LF/CRLF warnings.
2. **Broken Windows Verification Loop**: `frontend/node_modules/.bin/` lacks Windows `.cmd` shims (`npm run lint` fails immediately); `frontend/package.json` declares `eslint: ^8.55.0` without `@eslint/js` while `frontend/eslint.config.js` uses ESLint v9 flat config; host Python 3.11 lacks `psutil`, blocking collection of 11 backend test modules; and no `.github/workflows/` CI exists.
3. **P0/P1 Security & Config Defects**: Credential-reading script `get-docker-cred.ps1` is committed at repo root; `docker-compose.yml` hardcodes `dev_password` in 8 places, exposes PostgreSQL (`5433`), Redis (`6379`), debugpy (`5678`), and Scrapyd (`6800`) on `0.0.0.0`, and omits LLM environment variables on `enrichment-worker`; `docker-compose.dev.yml` references a removed `crawl-worker` service; `backend/app/main.py` mounts `skills_router` twice (`root_router.py` L22 and `main.py` L171); `.gitignore` uses a brittle 48-line `backend/tests/*` negation whitelist (leaving 6 tests untracked) and blanket `docs/*` hiding ADRs; and stray files (`backend/tmp_stress_test.py`, empty dirs `backend/frontend/`, `backend/docs/`, `frontend/real-e2e/`) clutter the repo.

## What Changes

- **Workspace & Git Cleanup**: Create a safety backup branch/tag before cleanup; delete `__MACOSX/`, `backend/tmp_stress_test.py`, and empty stray directories; `git rm get-docker-cred.ps1`; reconcile the 4,661 missing long-path `.trellis/tasks/archive/` files and stop tracking binary research artifacts; triage the 33 uncommitted working-tree modifications; normalize `.gitattributes` to enforce LF line endings; freeze legacy `.trellis/tasks/` in favor of OpenSpec and align `AGENTS.md` / `CLAUDE.md`.
- **`.gitignore` Cleanup**: Replace the 48-line `backend/tests/*` whitelist with standard tracking of all `backend/tests/**/*.py` (capturing the 6 untracked tests), unblock `docs/adr/` and architecture docs, and ignore `__MACOSX/`, `._*`, `*.trace.zip`, and binary Playwright/research captures.
- **Local Toolchain & CI**: Rebuild Windows `frontend/node_modules`, upgrade `frontend/package.json` to ESLint v9 + `@eslint/js`, install host Python dev dependencies (`psutil`, `pytest`, `ruff`), and add `.github/workflows/ci.yml` running backend (`ruff`, `pytest`) and frontend (`eslint`, `vitest`) checks.
- **P1 Runtime & Security Fixes**: Remove duplicate `skills_router` mount in `backend/app/main.py`; externalize `${POSTGRES_PASSWORD:-dev_password}` across `docker-compose.yml`; bind all host-exposed Docker Compose ports to `127.0.0.1`; pass LLM environment variables to `enrichment-worker`; and remove obsolete `crawl-worker` from `docker-compose.dev.yml`.

## Capabilities

### New Capabilities
- `platform/runtime-hygiene-and-ci`: Enforces trusted-local loopback port bindings, externalized Compose database credentials, deduplicated FastAPI router registration, worker LLM environment parity, clean Git/ignore rules, cross-platform Windows/Linux lint and test execution, and automated GitHub Actions CI gates.

### Modified Capabilities
None (initial capability baseline).

## Impact

- **Affected Files**: `.gitignore`, `.gitattributes`, `get-docker-cred.ps1` (removed), `docker-compose.yml`, `docker-compose.dev.yml`, `backend/app/main.py`, `backend/tmp_stress_test.py` (removed), `frontend/package.json`, `frontend/package-lock.json`, `frontend/eslint.config.js`, `.github/workflows/ci.yml` (new), `AGENTS.md`, `CLAUDE.md`, and `.trellis/tasks/` archive cleanup.
- **Out of Scope**: Schema migrations (Alembic), container consolidation, Meilisearch/Scrapling/Prefect adoption, new crawl sources, and frontend UI/UX redesign (all handled in Stages 1–6).
