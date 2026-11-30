# Schema Migrations, Secrets Encryption, and Modular Monolith

## Purpose

Replace ad-hoc database bootstrap scripts, plaintext secret storage, oversized Playwright-based containers, and vestigial microservices with Alembic migrations, Fernet-encrypted credentials, uv-built slim containers, and a clean modular monolith backend.

## ADDED Requirements

### Requirement: Alembic Versioned Schema Migrations
All PostgreSQL schema changes across the application's tables MUST be managed exclusively through `sqlalchemy/alembic` migrations anchored at a baseline `0001_initial` revision, replacing `scripts/bootstrap_db.py` and ad-hoc `scripts/upgrade_*.py` scripts.

#### Scenario: Bootstrapping an empty database and upgrading an existing sandbox
- **WHEN** `alembic upgrade head` runs against a fresh PostgreSQL database
- **THEN** all required extensions (`pg_trgm`, `vector`) and all 44 application tables, indexes, and constraints are created identically to `Base.metadata`
- **AND** an existing database stamped with `alembic stamp 0001_initial` accepts subsequent migrations cleanly without failing on existing tables

### Requirement: Encryption at Rest for Persisted LLM API Keys
All LLM provider API key columns in `app_runtime_settings` (`anthropic_api_key`, `gemini_api_key`, `custom_api_key`, `zhipu_api_key`, and `company_*` equivalents) MUST be encrypted at rest using `cryptography.fernet` keyed by `APP_SECRET_KEY`, while API read endpoints MUST continue returning only `has_api_key` flags and masked previews.

#### Scenario: Saving and reading an API key in runtime settings
- **WHEN** an operator saves a provider API key through `PUT /api/settings/ai`
- **THEN** the raw value stored in PostgreSQL is a Fernet ciphertext token rather than plaintext
- **AND** `GET /api/settings/ai` returns only `has_api_key: true` and a masked preview, while runtime LLM clients decrypt the key transparently using `APP_SECRET_KEY`

#### Scenario: Upgrading legacy plaintext API keys
- **WHEN** the Alembic or startup key-encryption migration encounters non-Fernet plaintext values in `app_runtime_settings`
- **THEN** it encrypts those values in place idempotently without losing configured credentials

### Requirement: Unified `uv` Packaging and Slim Non-Browser Containers
Backend Python dependencies MUST be declared in a single `backend/pyproject.toml` locked by `astral-sh/uv` (`uv.lock`) with optional dependency groups (`dev`, `crawler`, `onnx`), and non-browser services (`backend-api`, non-browser workers) MUST build from `python:3.12-slim` without Playwright or PyTorch binaries.

#### Scenario: Building `backend-api` image with `uv`
- **WHEN** `docker compose build backend-api` runs
- **THEN** the resulting image does not contain Playwright browsers or PyTorch packages and stays under 400 MB
- **AND** only the dedicated crawler runtime installs browser dependencies

### Requirement: In-Process Modular Monolith and Retirement of Vestigial Services
`backend-api` MUST serve retrieval and related-job recommendation endpoints in-process without separate `retrieval-api` or `recommendation-api` containers; unused `scrapyd`, `backend/scrapy_project/`, `scrapyd_client.py`, and `crawl_admin.py` MUST be removed; `backend/app/sources/offertoday/research/` MUST be relocated outside `backend/app/`; and `backend/app/api/jobs.py` MUST be decomposed into focused sub-modules.

#### Scenario: Requesting similar jobs and checking active Compose services
- **WHEN** a client requests `GET /api/jobs/{job_id}/similar` or `GET /api/recommendations/jobs`
- **THEN** `backend-api` executes `RelatedJobsService` directly in-process without an internal HTTP proxy hop
- **AND** `docker-compose.yml` no longer defines `retrieval-api`, `recommendation-api`, `db-bootstrap`, or `scrapyd`
