# Design: Stage 0 — Workspace Hygiene, Windows Dev Baseline, Runtime Security & CI

## Context

The repository transitioned from macOS to Windows 11, leaving an 80,267-file `__MACOSX/` directory, macOS-only symlinks inside `frontend/node_modules/.bin/`, 4,661 long-path tracked files missing under `.trellis/tasks/archive/`, 33 uncommitted working-tree modifications, and an 850-commit local divergence from `origin`. At the same time, several low-risk P0/P1 defects in `docker-compose.yml`, `docker-compose.dev.yml`, `backend/app/main.py`, `frontend/package.json`, and `.gitignore` impair local safety and testability.

## Goals / Non-Goals

**Goals:**
- Establish a fast, deterministic Git working tree and safety backup tag/branch before touching any files.
- Restore native Windows execution of `npm run lint`, `npm test`, `ruff`, and `pytest` across all 150 backend test modules.
- Eliminate immediate security and config bugs (`get-docker-cred.ps1`, `0.0.0.0` port binds, hardcoded `dev_password`, duplicate `skills_router`, missing `enrichment-worker` LLM vars, dead `crawl-worker` in `docker-compose.dev.yml`).
- Stand up `.github/workflows/ci.yml` immediately so Stages 1–6 execute with continuous regression protection.
- Freeze legacy `.trellis/tasks/` cleanly so OpenSpec is the single active planning system.

**Non-Goals:**
- Rewriting Git history (`git filter-repo` to shrink the 570 MiB `.git` pack is documented as an explicit opt-in operator runbook, not forced automatically during Stage 0).
- Re-architecting Docker containers, introducing Alembic, or replacing scraping/AI/frontend libraries (Stages 1–6).

## Decisions

1. **Safety-First Triage of Uncommitted Work & Archive Bloat**:
   - Create a lightweight backup branch (`backup/pre-stage-0-20261129`) before cleaning the working tree.
   - Triage the 33 uncommitted modified files into two clear buckets:
     - *Keep & Commit*: Valid bug fixes that stay useful regardless of Stage 2 (`backend/app/scraper/access_block.py` granular `source_blocked`/`access_denied` classes, `backend/app/scraper/manual_action.py`, `backend/scripts/bootstrap_db.py` type-mismatch guards, `README.md` Compose corrections, `frontend/src/components/companies/useCompanyEnrichmentRun.js` fixes).
     - *Park on Reference Branch*: The 1,335-LOC host-CDP listing tunnel WIP (`host_manual_action_helper.py` / `jobsdb_browser_listing_scraper.py`) can be retained in a clean commit or parked on a reference branch until Stage 2 replaces it with `Scrapling` + `curl_cffi`.
   - Remove the 4,661 missing long-path files and binary research artifacts from Git index (`git rm --cached`) while leaving `.trellis/spec/` reference docs intact.
2. **ESLint v9 Alignment**:
   - Upgrade `eslint` in `frontend/package.json` from `^8.55.0` to `^9.x`, explicitly add `@eslint/js`, and verify plugin compatibility with `eslint-plugin-react-hooks` and `eslint-plugin-react-refresh` against `frontend/eslint.config.js`.
3. **Standard `.gitignore` & `.gitattributes`**:
   - Remove the 48-line `backend/tests/*` negation block and blanket `docs/*`; instead ignore only generated outputs (`docs/reports/*.tmp`, `*.trace.zip`, `*.dump`, `__MACOSX/`, `._*`, `.playwright-mcp/`, `runtime/`).
   - Add `* text=auto eol=lf` alongside `*.ps1 text eol=crlf` and `*.cmd text eol=crlf` in `.gitattributes`.
4. **Loopback Binding & Env Parity in Compose**:
   - Use YAML anchors or explicit `${POSTGRES_PASSWORD:-dev_password}` interpolation across all database URLs in `docker-compose.yml`.
   - Prefix host port mappings with `127.0.0.1:`.
   - Mirror the `backend-api` LLM environment block onto `enrichment-worker`.
5. **Lightweight GitHub Actions CI**:
   - Run two parallel jobs in `.github/workflows/ci.yml`: `backend` (`ruff check`, `pytest -m "not integration and not e2e"`) and `frontend` (`npm ci`, `npm run lint`, `npm test`, `npm run build`).

```text
+-----------------------------------------------------------------------+
|                    STAGE 0 HYGIENE & CI GATE                          |
+-----------------------------------------------------------------------+
  [Backup Branch] --> [Clean __MACOSX & Archive Index & .gitignore]
                             |
                             v
  [Fix Compose Security + main.py Duplicate Router + ESLint v9 + psutil]
                             |
                             v
  [Local Windows: lint + vitest + pytest] --> [.github/workflows/ci.yml]
```

## Risks / Trade-offs

- **Risk**: Upgrading ESLint 8 -> 9 may surface latent lint errors across existing `frontend/src/**/*.jsx` files.
  - *Mitigation*: Audit `npm run lint` output immediately after upgrade; fix real issues or temporarily scope noisy legacy rules only with an explicit follow-up reference to Stage 6.
- **Risk**: Removing the 4,661 missing `.trellis/tasks/archive/` entries from Git index touches many historical evidence paths.
  - *Mitigation*: All history remains preserved in Git commits and the pre-Stage-0 backup branch; only the active tree and index are unblocked.
