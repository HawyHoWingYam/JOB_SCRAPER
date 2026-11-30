# Tasks

## 1. Unified `uv` Packaging & Alembic Schema Migrations

- [ ] 1.1 Create `backend/pyproject.toml` and generate `backend/uv.lock` using `astral-sh/uv`, unifying `requirements*.txt` with dependency groups (`dev`, `crawler`, `onnx`) and upgrading stale pins (`sqlalchemy`, `uvicorn`, `pydantic-settings`, `ruff`, `pytest`)
- [ ] 1.2 Initialize `backend/alembic/` (`alembic.ini`, `env.py`) bound to `app.database.Base.metadata` and create baseline migration `0001_initial` covering all 44 tables, PostgreSQL extensions, and `employment_types` seed
- [ ] 1.3 Add `alembic` startup entrypoint / runbook for stamping existing databases (`alembic stamp 0001_initial`) and retire `db-bootstrap` (`scripts/bootstrap_db.py`) and the 5 manual `scripts/upgrade_*.py` scripts

## 2. Fernet Encryption at Rest for LLM API Keys

- [ ] 2.1 Add `APP_SECRET_KEY` setting to `backend/app/config.py` and `.env.example`, and implement `SecretCipher` (`cryptography.fernet`) with `enc:v1:` prefixing and graceful `InvalidToken` handling
- [ ] 2.2 Wire encryption/decryption into `backend/app/services/ai_runtime_settings_service.py` for all 8 API key fields while preserving masked previews on `GET /api/settings/ai`
- [ ] 2.3 Add an Alembic data migration (`0002_encrypt_runtime_api_keys`) and unit tests verifying ciphertext persistence and legacy plaintext upgrade

## 3. Modular Monolith, Container Slimming & Codebase De-Bloating

- [ ] 3.1 Replace Playwright-based `backend/Dockerfile.dev` and `backend/Dockerfile.worker` with `ghcr.io/astral-sh/uv:python3.12-bookworm-slim`; create a dedicated `backend/Dockerfile.crawler` strictly for browser-based crawls; delete `backend/Dockerfile.ml`
- [ ] 3.2 Mount `retrieval_router` and `recommendations_router` directly inside `backend/app/main.py` (backed by Meilisearch vector similarity per ADR-0006) and remove `retrieval-api`, `recommendation-api`, `app/retrieval_main.py`, and `app/recommendation_main.py`
- [ ] 3.3 Remove unused `scrapyd` service from `docker-compose.yml` along with `backend/scrapy_project/`, `backend/app/services/scrapyd_client.py`, and `backend/app/api/crawl_admin.py` (plus corresponding Alembic cleanup decision for legacy `crawl_runs` if unused)
- [ ] 3.4 Move `backend/app/sources/offertoday/research/` (17,839 LOC) out of `backend/app/` to top-level `research/offertoday/` and split `backend/app/api/jobs.py` (1,121 LOC) into focused search, detail, manual, and export route modules

## 4. Meilisearch Bilingual Hybrid Search & Related Jobs (ADR-0006)

- [ ] 4.1 Add `meilisearch` (`getmeili/meilisearch`, `127.0.0.1:7700:7700`) to `docker-compose.yml` and add `MEILISEARCH_URL` / `MEILISEARCH_MASTER_KEY` / `EMBEDDING_BACKEND` (`gemini` | `onnx`) config fields to `backend/app/config.py` and `.env.example`
- [ ] 4.2 Implement `MeilisearchSyncService` and index settings (`title`, `company_name`, `description`, `governed_skills`, CJK tokenization, `nonSeparatorTokens: ["+", "#", "."]`, `minWordSizeForTypos` disabling typos on `<= 3`-char tokens, `"..."` exact phrases, filterable facets, and hybrid embedder configuration using Gemini Embedding API or `sentence-transformers` `backend="onnx"` multilingual model)
- [ ] 4.3 Replace `backend/app/search/hybrid_ranker.py` (2,000-row Python cosine loop), `backend/app/api/job_search_query.py` (35 nested SQL `REPLACE()`), and PostgreSQL `job_embeddings`-backed `RelatedJobsService` queries with Meilisearch lexical/semantic/hybrid search and `similar` vector retrieval; add an Alembic migration retiring `job_embeddings` once Meilisearch vectors are active; preserve CSV export parity
- [ ] 4.4 Implement `backend/scripts/reindex_meilisearch.py` and add bilingual (Traditional Chinese + English), technical-symbol (`C++`, `C#`, `.NET`, `Node.js`), short-token (`Go`, `AI`, `QA`), quoted exact-phrase, facet, and `Related Jobs` similarity integration tests
- [ ] 4.5 Verify full build & test suite (`docker compose build`, `alembic upgrade head`, `pytest`, `ruff`) and confirm non-browser image size <400 MB
