# Tasks

## 1. Safety Backup, Workspace Cleanup & Git Normalization

- [x] 1.1 Create a safety backup branch from current `HEAD` (`git branch backup/pre-stage-0`) and document the 850-commit branch divergence status before modifying the working tree
- [x] 1.2 Delete untracked `__MACOSX/` (80,267 files), `backend/tmp_stress_test.py`, and empty stray directories (`backend/frontend/`, `backend/docs/`, `frontend/real-e2e/`)
- [x] 1.3 Remove credential helper script from Git (`git rm get-docker-cred.ps1`)
- [x] 1.4 Reconcile the 4,661 missing long-path `.trellis/tasks/archive/` entries and binary Playwright/research artifacts from the Git index; add opt-in `git filter-repo` cleanup notes for shrinking `.git`
- [x] 1.5 Triage and cleanly commit or park the 33 uncommitted working-tree modifications (`access_block.py`, `manual_action.py`, `bootstrap_db.py`, `README.md`, `useCompanyEnrichmentRun.js`, `host_manual_action_helper.py`, `journal-4.md`)
- [x] 1.6 Update `.gitattributes` to enforce `* text=auto eol=lf` (`*.ps1` / `*.cmd` CRLF) and update `.gitignore` to ignore `__MACOSX/`, `._*`, `*.trace.zip`, remove the 48-line `backend/tests/*` whitelist (tracking the 6 previously untracked test files), and unblock `docs/adr/`
- [x] 1.7 Freeze legacy `.trellis/tasks/` (document transition to OpenSpec in `AGENTS.md` and `CLAUDE.md`)

## 2. P1 Runtime Security & Configuration Fixes

- [x] 2.1 Remove the duplicate `app.include_router(skills_router, prefix="/api")` registration from `backend/app/main.py` (already registered in `backend/app/api/root_router.py`)
- [x] 2.2 Update `docker-compose.yml` to bind host ports (`5433`, `6379`, `5678`, `6800`) strictly to `127.0.0.1` and replace hardcoded `dev_password` literals with `${POSTGRES_PASSWORD:-dev_password}`
- [x] 2.3 Pass the LLM provider and API key environment variables (`LLM_PROVIDER`, `CUSTOM_*`, `GEMINI_*`, `ANTHROPIC_*`, `ZHIPU_API_KEY`) to `enrichment-worker` in `docker-compose.yml`
- [x] 2.4 Remove the obsolete `crawl-worker` service override from `docker-compose.dev.yml`

## 3. Windows Dev Toolchain & Automated CI

- [x] 3.1 Upgrade `frontend/package.json` to `eslint` v9 and declare `@eslint/js` to match `frontend/eslint.config.js`; delete macOS `frontend/node_modules` and run clean `npm install` on Windows to generate `.cmd` shims
- [x] 3.2 Install backend dev dependencies (`backend/requirements-dev.txt`, including `psutil`) in a clean host Python virtual environment and verify `python -m pytest --collect-only -q backend/tests` collects all 150 test modules with 0 collection errors
- [x] 3.3 Create `.github/workflows/ci.yml` with parallel backend (`ruff`, `pytest`) and frontend (`npm ci`, `npm run lint`, `npm test`, `npm run build`) jobs
- [x] 3.4 Run end-to-end verification: `git status --short` (<3s), `docker compose config`, `npm run lint`, `npm test`, `npm run build`, and `pytest -q backend/tests`
