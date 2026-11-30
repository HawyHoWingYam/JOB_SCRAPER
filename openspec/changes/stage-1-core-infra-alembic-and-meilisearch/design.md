# Design: Stage 1 — Core Infrastructure Consolidation, Alembic Migrations, Secrets Encryption & Meilisearch Bilingual Hybrid Search

## Context

`JOB_SCRAPER` is a single-operator local application that currently runs 12 services (~4.5 GB idle RAM, >8 GB image layers) where every Python container inherits the 2.2 GB Playwright image and `Dockerfile.ml` hits ~3.4 GB to run English-only `all-MiniLM-L6-v2`. Schema updates have no migration engine, API keys sit in plaintext PostgreSQL columns, and `hybrid_ranker.py` strips all CJK tokens while looping over 2,000 hydrated ORM rows in Python.

## Goals / Non-Goals

**Goals:**
- Introduce `uv` (`pyproject.toml` + `uv.lock`) and `Alembic` (`0001_initial`) as the permanent foundation for Stages 2–6.
- Encrypt DB-stored LLM API keys with Fernet (`APP_SECRET_KEY`).
- Collapse `retrieval-api`, `recommendation-api`, `db-bootstrap`, and `scrapyd` out of `docker-compose.yml` and shrink non-browser backend images from 2.2–3.4 GB down to ~200–350 MB.
- Replace broken English-only/Python-loop search with `meilisearch/meilisearch` (~60k★) supporting CJK + English Title/Company/Description search, sub-20ms facets, and multilingual hybrid vectors.
- Move 17,839 LOC of `offertoday/research/` out of `backend/app/` and split `backend/app/api/jobs.py`.

**Non-Goals:**
- Replacing Redis/Outbox/APScheduler with Prefect (deferred to Stage 4 to keep Stage 1 blast radius clean).
- Replacing scraping transport or adding new sources (Stages 2, 3, and 5).

## Decisions

1. **Alembic Baseline Strategy**:
   - Generate `0001_initial` directly from current `Base.metadata` (44 tables + `vector`/`pg_trgm` extensions + `employment_types` seed).
   - Provide a safe startup wrapper: if PostgreSQL already has the 44 legacy tables without `alembic_version`, require an explicit `alembic stamp 0001_initial` (or verify table match) before running `alembic upgrade head`, preventing destructive surprises.
2. **Fernet Secret Encryption**:
   - Implement a thin `SecretCipher` utility backed by `cryptography.fernet.Fernet` reading `APP_SECRET_KEY` from `.env`.
   - Prefix encrypted values with `enc:v1:` so read paths can distinguish encrypted values from legacy plaintext during migration and refuse silent plaintext writes once `APP_SECRET_KEY` is configured.
3. **Meilisearch Index Design, Technical Token Precision & Related Jobs Ownership (ADR-0006)**:
   - Single `jobs` index in Meilisearch (`127.0.0.1:7700`, ~150 MB RAM) with `searchableAttributes: ["title", "company_name", "governed_skills", "description"]` and `filterableAttributes: ["source_site", "country_code", "company_id", "governed_skill_codes", "source_classification_ids", "employment_type_codes", "salary_currency", "salary_min", "salary_max", "experience_min_years", "posted_date_ts", "is_ai_enriched"]`.
   - Configure `nonSeparatorTokens: ["+", "#", "."]` so technical keywords (`C++`, `C#`, `.NET`, `Node.js`) are tokenized intact without stripping symbols; configure `typoTolerance.minWordSizeForTypos: { oneTypo: 4, twoTypos: 8 }` so short tokens (`<= 3` chars: `Go`, `AI`, `QA`, `BI`, `UI`) never fuzzy-match unrelated words; preserve native `"..."` quoted exact-phrase queries.
   - Hybrid embedding mode supports two zero-PyTorch profiles configurable via `.env`:
     - *Cloud Profile (Recommended default when `GEMINI_API_KEY` is set)*: Meilisearch REST embedder targeting `gemini-embedding-001` (zero local RAM/CPU, best EN + Traditional Chinese + Cantonese quality, ~$3 per 100k JDs).
     - *Offline Local Profile*: `sentence-transformers` with `backend="onnx"` running `paraphrase-multilingual-MiniLM-L12-v2` (384d) or `intfloat/multilingual-e5-small` pushing vectors to Meilisearch `userProvided` embedder.
   - **Unified Vector Ownership (`Related Jobs`)**: `RelatedJobsService` (`GET /api/jobs/{job_id}/similar` and `GET /api/recommendations/jobs`) queries Meilisearch vector similarity (`similar` / vector search API) directly rather than maintaining a parallel PostgreSQL `job_embeddings` vector store, retiring `job_embeddings` reads/writes and dropping the redundant table via Alembic migration once Meilisearch vectors are populated.
   - Sync writes happen via a dedicated `MeilisearchSyncService` invoked on job ingest, manual save, AI enrichment commit, and deletion, backed by a full `scripts/reindex_meilisearch.py` recovery script.
4. **Target Stage 1 Container Topology**:

```text
  STAGE 1 CONSOLIDATED CONTAINERS (Pre-Stage-4 Prefect Migration)
  ===============================================================
  1. [postgres-db: pgvector/pgvector:pg15] (127.0.0.1:5433)
  2. [meilisearch: getmeili/meilisearch]   (127.0.0.1:7700, ~150MB)
  3. [redis-mq: redis:7-alpine]            (127.0.0.1:6379, retired in Stage 4)
  4. [backend-api: uv + python:3.12-slim]  (in-process search + recommendations + alembic)
  5. [workers: slim non-browser workers + isolated Playwright crawler image]
  6. [frontend-ui]
```

## Risks / Trade-offs

- **Risk**: PostgreSQL -> Meilisearch eventual consistency could briefly lag or drift if Meilisearch restarts during an ingest batch.
  - *Mitigation*: Sync tasks enqueue/retry asynchronously and `scripts/reindex_meilisearch.py` can reconcile the entire index in seconds; search responses always resolve authoritative detail reads from PostgreSQL by `job_id`.
- **Risk**: Losing `APP_SECRET_KEY` makes encrypted `app_runtime_settings` API keys unreadable.
  - *Mitigation*: Document `APP_SECRET_KEY` clearly in `.env.example` and handle `InvalidToken` gracefully in Settings UI (prompting operator to re-enter the affected key rather than crashing startup).
- **Risk**: Removing `backend/scrapy_project/` and `crawl_admin.py` removes legacy `/api/crawl-admin/*` routes.
  - *Mitigation*: Verified earlier that active crawl control uses `crawl_control.py` + `crawl_jobs.py` and `CrawlJobExecutionLauncher`, not Scrapyd; remove dead tests/references cleanly in the same PR.
