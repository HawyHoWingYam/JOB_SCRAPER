# Tasks

## 1. LiteLLM + PydanticAI Gateway & Batch API

- [ ] 1.1 Add `litellm` and `pydantic-ai` to `backend/pyproject.toml`, remove legacy `zhipuai`, and build a slim `backend/app/ai/gateway.py` resolving Fernet-decrypted provider credentials into `PydanticAI` / `LiteLLM` models
- [ ] 1.2 Refactor `backend/app/ai/job_insight_extractor.py`, `company_enrichment_service.py` (targeting global `Canonical Employer` once across Sources to populate `ai_description`, `employer_kind` `direct | agency`, and immediate 2-level `Company Industry` while preserving operator overrides per ADR-0008/ADR-0012), and `backend/app/api/settings.py` probes to use typed Pydantic v2 models with `PydanticAI` automatic validation retries, retiring the bulk of 1,593-LOC `backend/app/ai/llm_client.py`
- [ ] 1.3 Implement `BatchEnrichmentAdapter` supporting Gemini Batch API and Anthropic Message Batches (with System Prompt Caching for governed skill/classification taxonomies) and expose `execution_mode` (`interactive` | `batch`) on `EnrichmentRun` (with Alembic migration for `provider_batch_id` / `execution_mode`)
- [ ] 1.4 Add unit and mocked integration tests covering provider switching, validation-retry recovery, `Canonical Employer` industry/agency classification + override preservation, and Batch API submission/settlement

## 2. Prefect Server, Work Pools & Flow Migration (ADR-0010)

- [ ] 2.1 Add `prefect` to `backend/pyproject.toml`, configure a dedicated `prefect` database inside existing `postgres-db`, and add `prefect-server` (`127.0.0.1:4200`) + `prefect-worker` (`default` slim pool + `crawler` Scrapling pool) to `docker-compose.yml`
- [ ] 2.2 Implement Prefect `@flow` / `@task` pipelines under `backend/app/workflows/` executing one-way from authoritative PostgreSQL `ScrapeSchedule` and frozen `CrawlDispatchPlan` records for: (a) crawl listing -> detail -> ingest -> Meilisearch sync (with per-source concurrency limits and `pause_flow_run`/`resume_flow_run` for manual-action recovery), (b) interactive & batch AI job/`Canonical Employer` enrichment, and (c) one-way deployment synchronization from `ScrapeSchedule`
- [ ] 2.3 Modularize `backend/app/sources/offertoday/listing_runner.py` (2,200 LOC) into composable Prefect tasks
- [ ] 2.4 Wire FastAPI endpoints (`crawl_control.py`, `crawl_jobs.py`, `ai.py`, `companies.py`) to compile/freeze domain `CrawlDispatchPlan` records in PostgreSQL first and trigger, inspect, cancel, and resume Prefect flow runs one-way while preserving API contracts for frontend consumers

## 3. Retire Redis Streams, Outbox, APScheduler & Legacy Supervisors

- [ ] 3.1 Verify zero remaining consumers of `RedisStreamBus`, `EventOutbox`, `APScheduler`, `StartupRecoveryService`, and `CrawlJobExecutionLauncher`
- [ ] 3.2 Remove `redis-mq`, `scheduler-worker`, `ingest-worker`, `enrichment-worker`, and `embedding-worker` from `docker-compose.yml`; delete `backend/app/messaging/`, `backend/app/services/startup_recovery_service.py`, `backend/app/services/crawl_job_execution_launcher.py`, and remove `redis`, `apscheduler`, and `psutil` from `backend/pyproject.toml`
- [ ] 3.3 Run end-to-end Prefect + LiteLLM/PydanticAI verification (`pytest`, `ruff`, `docker compose up -d`, test scheduled flow run, pause/resume flow, and batch AI enrichment)
