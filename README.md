# Job Intelligence Workstation

A multi-region (**Hong Kong** & **Singapore**), multi-source job intelligence platform for collecting, searching, normalizing, and enriching job postings, canonical employers, and social hiring leads.

## Supported Markets & Sources

| Source | Region | Collection & Routing Mode |
|--------|--------|---------------------------|
| **JobsDB** | HK | SEEK adapter (`headless` / `headed` recovery), `sticky_session` proxy policy |
| **JobStreet SG** | SG | Shared SEEK adapter (`headless` / `headed` recovery), `sticky_session` proxy policy |
| **CTgoodjobs** | HK | Headless / headed crawler, `rotating_request` proxy policy |
| **OfferToday** | HK | Classification + inline/CSV keyword sweeps, `direct_or_static_only` (rotating pool forbidden) |
| **LinkedIn Jobs** | HK & SG | 35 `f_F` function sweeps + inline/CSV keyword packs, `rotating_request` with lease quarantine |
| **LinkedIn Hiring Posts** | HK & SG | Social post discovery & LLM extraction into the **LinkedIn Lead Inbox** (review, match employer, promote/dismiss, or opt-in `>= 0.90` direct-employer auto-promote) |
| **Manual Jobs** | HK & SG | Slide-over intake & edit drawer (`+ Add Job`) with `Idempotency-Key` protection |

## Tech Stack

| Layer | Technology |
|-------|------------|
| **Frontend** | React 19, TypeScript (strict), Vite, Tailwind CSS v4, `shadcn/ui` (Radix UI), TanStack Query, TanStack Router (hash history + legacy redirects), TanStack Table, TanStack Virtual, Recharts, OpenAPI codegen (`openapi-typescript` / `openapi-fetch`) |
| **Backend** | Python 3.12, FastAPI, SQLAlchemy, Pydantic v2 |
| **Database & Migrations** | PostgreSQL 15 (`pgvector/pgvector:pg15`), Alembic (`0001_initial` through `0009_browser_budget_lightweight`) |
| **Search** | Meilisearch `v1.13` (`127.0.0.1:7700`) — instant lexical, semantic, and hybrid search across Title, Company, and Description with faceted filtering and cross-source duplicate folding |
| **AI Gateway** | LiteLLM + PydanticAI (Anthropic, Google Gemini, Zhipu, OpenAI-compatible custom providers) supporting interactive runs and **50%-cheaper Batch API** execution |
| **Orchestration** | Prefect 3 (`prefect-server` Web UI at `http://127.0.0.1:4200`, `default` and `crawler` work pools) |

## Frontend Workspaces

The SPA is organized into a Dual-Zone 5-Workspace workstation plus Settings:

- **Research**
  - **Overview** (`#/overview`): Plain KPI cards, exception-first actionable alert strip, and interactive Recharts drill-downs (Top Skills, Source Coverage, HK/SG Region split).
  - **Jobs** (`#/jobs`): Sticky Meilisearch bar, collapsible left Facet Rail (`Country HK/SG`, `Source`, 2-level `Company Industry`, 1-click `Direct Employers Only`, `Fold Duplicate Sources`, `Skill`, `Company`, `Effective Currency` & `Normalized Monthly Salary`, `Saved/Recent Searches`), virtualized list, Master-Detail split preview with `J`/`K` keyboard stepping, `Hiring Contact Evidence` cards for promoted social posts, 1-click **Enrich This Job**, and `+ Add Job` / `Edit Job` slide-over drawer.
  - **Companies** (`#/companies`): Global **Canonical Employers** grouped across sources and HK/SG, unlocked search/filters during active AI runs, 1-click links into filtered `Jobs`, and inline operator overrides for 2-level `Company Industry` and `employer_kind` (`direct` | `agency`).
- **System Ops**
  - **Collection** (`#/collection`): Unified 4-tab control plane — `Automations` (schedules, single-Source one-off dispatch, and **Multi-Source Launch** fan-out dialog with 1-click *Select All Backlogged Sources*, per-Source readiness preview, and concurrent dispatch), `Crawl Runs` (live status, Prefect 3 Web UI run links, frozen-plan indicators, interactive local Host Helper multi-window verification browser recovery controls, collapsible `Technical Details`), `Keywords` (inline toggle/add/edit/delete + bulk CSV preview/confirm for OfferToday & LinkedIn), and `Pacing & Proxy` (live **Global Browser Worker Budget** `1–16` cap per `ADR-0016`, separate per-source **Listing Pacing** and **Detail Pacing** cards, **Isolated Multi-Worker Concurrency** `1–10` per `ADR-0015`, headless-only **Lightweight Page Mode** toggle, 1-click **Balanced** & **Polite** presets, & proxy policy status).
  - **AI & Leads** (`#/ai-leads`): Unified Job AI Enrichment & Canonical Employer AI consoles (with interactive vs **50% Batch API** mode) plus the **LinkedIn Lead Inbox** (`Review`, `Match Employer`, `Promote to Jobs`, `Dismiss`, and opt-in auto-promote toggle).
- **Footer**
  - **Settings** (`#/settings`): `LLM Providers`, `Proxy Policy`, `Search & Orchestration` (Meilisearch & Prefect 3 status), and `Lead Inbox Policy`.

Legacy hash bookmarks (`#dashboard`, `#add-job`, `#scheduler/*`, `#crawl-tasks`, `#offertoday-keywords`, `#settings?section=scraper-pacing`, `#ai?run={id}`) redirect automatically to their canonical workspace routes.

## Quick Start (Docker Compose)

```bash
# Copy environment template and configure provider keys (optional for local crawl/search)
cp .env.example .env

# Start core services (PostgreSQL 15, Alembic db-migrate, Meilisearch, Prefect 3 Server, FastAPI backend, Vite frontend)
docker compose up -d

# Start Prefect workers for background AI/ingest flows and crawlers
docker compose --profile workers up -d prefect-worker-default
docker compose --profile crawler up -d prefect-worker-crawler

# Or serve Prefect 3 crawl/AI flow deployments directly from a local Python host/container
python3 backend/scripts/serve_prefect_flows.py    # Windows: py -3 backend\scripts\serve_prefect_flows.py
```

Tip: Before running large multi-source sweeps, open **Collection -> Pacing & Proxy** (`#/collection?tab=pacing`) to set your **Global Browser Worker Budget (`1–16`, default `6`)**, independent **Listing Pacing** / **Detail Pacing**, **Isolated Multi-Worker Concurrency (`1–10`)**, and optional headless-only **Lightweight Page Mode**, or apply 1-click **Balanced Preset** (multi-worker throughput) / **Polite Preset** (conservative `1`-worker anti-rate-limit defaults). Then use **Collection -> Automations -> Multi-Source Launch** to preview and dispatch independent single-Source runs across multiple Sources simultaneously.

### Local Service Endpoints

| Service | URL |
|---------|-----|
| Frontend (Docker) | `http://localhost:3000` |
| Frontend (host `npm run dev`) | `http://localhost:5173` |
| Backend FastAPI | `http://127.0.0.1:8000` |
| OpenAPI Docs | `http://127.0.0.1:8000/docs` |
| Prefect 3 Web UI | `http://127.0.0.1:4200` |
| Meilisearch | `http://127.0.0.1:7700` |
| PostgreSQL 15 | `127.0.0.1:5433` (`jobsdb`) |

## Database Migrations & Search Indexing

Schema upgrades are managed by **Alembic** (`backend/alembic/versions/0001` through `0009`). The `db-migrate` service runs `python /app/scripts/migrate_db.py` automatically on `docker compose up`.

```bash
# Run migrations explicitly against the configured DATABASE_URL
docker compose run --rm db-migrate

# Reindex PostgreSQL jobs into Meilisearch (idempotent)
docker compose run --rm --no-deps backend-api python -m scripts.reindex_meilisearch
```

## Headed Browser Challenge Recovery (Optional Host Helper)

For sources that encounter interactive anti-bot challenges (e.g. JobsDB or CTgoodjobs `manual_action_required` runs), start the host-side headed browser helper in 1 step so you can launch a visible desktop browser directly from **Collection -> Crawl Runs -> Manual Action Recovery**:

```bash
# Windows (1-step setup + start local helper on http://127.0.0.1:47652)
py -3 backend\scripts\prepare_headed_crawl_worker_host.py --serve

# macOS / Linux (1-step setup + start local helper on http://127.0.0.1:47652)
python3 backend/scripts/prepare_headed_crawl_worker_host.py --serve
```

Once the helper is running, **Collection -> Crawl Runs** shows **Helper Connected** and unlocks the 1-2-3 recovery toolbar (supporting up to `1–10` isolated windows on distinct CDP ports when detail concurrency `> 1`):
1. Click **Open Verification Browser** to launch the dedicated profile directly on the blocked URL (automatically selects `Reuse Open Browser` in `Resume Strategy`).
2. Complete verification in the desktop browser window and optionally click **Verify Browser Ready** to confirm the live session.
3. Click **Resume with Strategy** (or **Close Browser Windows** first before switching to `Fresh Browser Profile`).

Notes:
- Default local helper URL is `http://127.0.0.1:47652` (overridable in the frontend via `VITE_MANUAL_ACTION_HELPER_URL`).
- Use a dedicated profile directory via `JOBSDB_HEADED_BROWSER_USER_DATA_DIR`.
- Install Playwright Chromium once if needed: `python3 -m playwright install chromium`.
- When Docker provides PostgreSQL, the helper maps `postgres-db:5432` to `127.0.0.1:5433` automatically.

## Runtime Security Note

Job Intelligence governance is a trusted-local, single-operator workstation with no login, Bearer token, or RBAC. Bind all services to `127.0.0.1` and never expose operator endpoints directly to an untrusted network.

## Local Development & Verification

### Frontend (`frontend/`)

```bash
cd frontend
npm install

# Regenerate typed OpenAPI schema from FastAPI /openapi.json
npm run generate:api

# Development server
npm run dev

# Verification gates
npm run typecheck   # tsc --noEmit
npm run lint        # eslint .
npm test            # vitest run
npm run build       # vite build
npm run e2e         # playwright test (behavioral 5-workspace E2E suite)
```

### Backend (`backend/`)

```bash
# Install dev dependencies (host, managed by uv + pyproject.toml)
cd backend && uv sync --all-groups

# Lint & test
cd backend && .venv/bin/python -m ruff check app tests
cd backend && .venv/bin/python -m pytest -q tests

# Or run tests inside Docker
docker compose run --rm backend-api python -m pytest -q tests
```

## Key API Endpoints

| Endpoint | Description |
|----------|-------------|
| `GET /api/stats/overview`, `GET /api/stats/skills` | Overview KPIs and governed skill demand rankings |
| `POST /api/jobs/search`, `POST /api/jobs/search/facets`, `POST /api/jobs/search/export` | Meilisearch job search (lexical/semantic/hybrid), facets, and CSV export |
| `POST /api/jobs/manual`, `PATCH /api/jobs/manual/{job_id}` | Manual Job intake & editing (`Idempotency-Key`) |
| `GET /api/companies`, `GET /api/companies/industries`, `PATCH /api/companies/{id}/classification` | Canonical Employers directory, 2-level bilingual industry catalog, and inline overrides |
| `GET /api/task-control-board`, `POST /api/automations`, `POST /api/dispatch-plans`, `GET/POST /api/dispatch-plans/multi-source/{backlog-summary,preview,dispatch}` | Scheduled automations, frozen single-Source dispatch plans, and fan-out Multi-Source Launch |
| `GET /api/crawl-jobs/tasks`, `POST /api/crawl-jobs/{id}/resume` | Crawl run history, Prefect 3 links, and manual-action recovery |
| `GET /api/{offertoday,linkedin}-keyword-packs`, `POST/PATCH/DELETE .../entries` | Inline & bulk CSV keyword pack management |
| `GET/PUT /api/settings/scraper-pacing`, `PUT /api/settings/scraper-pacing/browser-budget`, `POST /api/settings/scraper-pacing[/<source>]/{polite-preset,balanced-preset}`, `GET /api/settings/proxy-policy` | Global Browser Worker Budget, per-source pacing/concurrency/lightweight mode, 1-click Polite & Balanced presets & proxy routing status |
| `POST /api/ai/runs`, `POST /api/companies/enrichment-runs` | Job & Canonical Employer AI enrichment (interactive & 50% Batch API) |
| `GET /api/leads`, `POST /api/leads/{id}/promote`, `POST /api/leads/{id}/dismiss` | LinkedIn Hiring Posts Lead Inbox triage |
| `GET/PUT /api/settings/ai`, `GET /api/capabilities` | LLM providers, auto-promote policy, and runtime health capabilities |

## License

MIT
