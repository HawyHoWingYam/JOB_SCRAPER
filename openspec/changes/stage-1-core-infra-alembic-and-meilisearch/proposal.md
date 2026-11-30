# Proposal: Stage 1 — Core Infrastructure Consolidation, Alembic Migrations, Secrets Encryption & Meilisearch Bilingual Hybrid Search

## Why

The backend currently carries severe single-operator over-engineering, zero schema migration tooling, plaintext DB API keys, and broken Chinese/English search:

1. **No Formal DB Migrations & Split Dependencies**: 44 SQLAlchemy tables rely on `scripts/bootstrap_db.py` (which refuses to start if an existing database differs at all) plus 5 manual `scripts/upgrade_*.py` scripts, blocking upcoming schema evolution in Stages 3 and 5. Five fragmented `requirements*.txt` files carry drifted, 2023-era pins (`sqlalchemy==2.0.23`, `uvicorn==0.24.0`, `ruff==0.1.8`).
2. **Plaintext API Keys at Rest**: `app_runtime_settings` stores 8 LLM provider API key columns in plaintext `Text` columns, creating credential exposure risk in PostgreSQL dumps and backups.
3. **12-Service Distributed Monolith & 3.4 GB Images**: Every backend Dockerfile (`Dockerfile.dev`, `Dockerfile.worker`, `Dockerfile.ml`) inherits the 2.2 GB `mcr.microsoft.com/playwright/python:v1.58.0-noble` image even when no browser is used; `Dockerfile.ml` layers CPU PyTorch on top (~3.4 GB) just to run English-only `all-MiniLM-L6-v2`; `recommendation-api` runs in a separate 2.2 GB container over an internal HTTP hop despite doing zero ML (pure SQLAlchemy + Python dot product); `scrapyd` and `backend/scrapy_project/` remain as a vestigial parallel engine; and `backend/app/sources/offertoday/research/` embeds 17,839 LOC of research scripts inside production `backend/app/`.
4. **Broken Bilingual (Traditional/Simplified Chinese + English) Search**: `all-MiniLM-L6-v2` is English-only; `hybrid_ranker.py` hydrates up to 2,000 full ORM rows into Python RAM and strips 100% of Chinese characters via `re.split(r"[^a-z0-9]+", ...)`; `job_search_query.py` wraps columns in 35 nested SQL `REPLACE()` calls; and `SearchBar` only searches `Job.description`, missing Job Titles and Company Names.

## What Changes

- **Modern Python Tooling & Alembic Migrations**: Adopt **`astral-sh/uv` (~92.7k★)** with a unified `backend/pyproject.toml` + `uv.lock`, and **`sqlalchemy/alembic`** stamped at `0001_initial` for all 44 tables, retiring `db-bootstrap` (`bootstrap_db.py`) and manual `scripts/upgrade_*.py`.
- **Encrypted Secrets at Rest**: Encrypt all API key fields in `app_runtime_settings` using **`cryptography.fernet`** keyed by `APP_SECRET_KEY`, with automatic one-time migration of existing plaintext values while preserving masked API previews.
- **Modular Monolith & Container Slimming**: Switch non-browser backend containers to `ghcr.io/astral-sh/uv:python3.12-bookworm-slim` (~200 MB); mount `retrieval_router` and `recommendations_router` directly in-process inside `backend-api` (deleting `retrieval-api` and `recommendation-api` containers); remove unused `scrapyd`, `backend/scrapy_project/`, `scrapyd_client.py`, and `crawl_admin.py`; extract `backend/app/sources/offertoday/research/` (17,839 LOC) into top-level `research/offertoday/`; and decompose the 1,121-LOC `backend/app/api/jobs.py` God file.
- **Meilisearch Bilingual Hybrid Search & Related Jobs (ADR-0006)**: Deploy **`meilisearch/meilisearch` (~60k★)** (`127.0.0.1:7700`) indexing Title, Company Name, Description, Governed Skills, Location, Country, Salary, Employment Type, Source, and Posted Date with native CJK tokenization, technical symbol preservation (`nonSeparatorTokens: ["+", "#", "."]` for `C++`, `C#`, `.NET`, `Node.js`), typo tolerance disabled on short tokens (`<= 3` chars such as `Go`, `AI`, `QA`), quoted `"..."` exact phrases, sub-20ms facets, AND unified vector ownership for both hybrid semantic search and `Related Jobs` similarity (`GET /api/jobs/{job_id}/similar`, `GET /api/recommendations/jobs`) powered by Gemini Embedding API or local **`UKPLab/sentence-transformers` (~17k★, `backend="onnx"` multilingual model)**—retiring `Dockerfile.ml`, PyTorch, `all-MiniLM-L6-v2`, PostgreSQL `job_embeddings`, Python-loop `hybrid_ranker.py`, and 35-layer `REPLACE()` SQL.

## Capabilities

### New Capabilities
- `platform/schema-migrations-and-modular-monolith`: Governs Alembic versioned schema migrations, unified `uv` dependency builds, Fernet encryption-at-rest for stored LLM API keys, slim non-browser Docker images, in-process modular API routing, Scrapyd retirement, and separation of research code from `backend/app/`.
- `search/meilisearch-bilingual-hybrid-search`: Governs Meilisearch-backed Traditional/Simplified Chinese and English full-text, facet, and hybrid vector search across Job Title, Company Name, and Description with idempotent PostgreSQL synchronization and zero PyTorch runtime dependency.

### Modified Capabilities
None (initial capability baseline).

## Impact

- **Affected Code & Infra**: `docker-compose.yml`, `backend/pyproject.toml` & `uv.lock` (new), `backend/alembic/` (new), `backend/Dockerfile.{api,worker,crawler}`, `backend/app/main.py`, `backend/app/api/jobs.py` (modularized), `backend/app/services/ai_runtime_settings_service.py`, `backend/app/search/*`, `backend/scripts/reindex_meilisearch.py` (new), removal of `backend/scrapy_project/`, `backend/app/api/crawl_admin.py`, `backend/app/services/scrapyd_client.py`, `backend/app/retrieval_main.py`, `backend/app/recommendation_main.py`, and relocation of `backend/app/sources/offertoday/research/` to `research/offertoday/`.
- **Out of Scope**: Replacing `httpx`/Playwright scrapers (Stage 2), adding JobStreet SG (Stage 3), replacing `llm_client.py` / Redis / APScheduler (Stage 4), LinkedIn (Stage 5), and frontend redesign (Stage 6).
