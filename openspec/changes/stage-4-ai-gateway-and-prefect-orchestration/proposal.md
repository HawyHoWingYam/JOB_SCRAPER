# Proposal: Stage 4 — LiteLLM + PydanticAI Gateway (with 50% Batch API) & Prefect Workflow Orchestration

## Why

Two massive custom subsystems currently dominate backend maintenance cost (~11,000+ LOC combined) and inflate operational complexity and LLM spend:

1. **Custom LLM Plumbing & Missed 50% Batch Savings (~3,339 LOC)**: `backend/app/ai/llm_client.py` (1,593 LOC) and `backend/app/services/enrichment_run_service.py` (1,746 LOC) manually wrap 4 vendor SDKs (`anthropic`, `google-genai`, `zhipuai`, custom OpenAI/Anthropic relays), substring-match transient errors, strip/repair JSON output, and execute post-crawl enrichment via live synchronous loops—missing **50% cost discounts** from Gemini Batch API / Anthropic Message Batches and repeated taxonomy **System Prompt Caching**.
2. **Bespoke Distributed Workflow & Messaging Engine (~7,700+ LOC)**: The backend currently maintains a hand-rolled distributed orchestrator gluing PostgreSQL `EventOutbox`, `OutboxPublisher`, `RedisStreamBus` (`XREADGROUP`/`XAUTOCLAIM`), `redis-mq`, `APScheduler` + DB heartbeats, `StartupRecoveryService` (452 LOC), and `CrawlJobExecutionLauncher` (843 LOC spawning raw OS subprocesses watched via `psutil` PIDs), alongside a 2,200-LOC `offertoday/listing_runner.py`.

## What Changes

- **High-Star AI Gateway, Typed Extraction & Canonical Employer Enrichment (`ADR-0008`, `ADR-0012`)**: Replace custom provider SDK wrappers and JSON repair code in `llm_client.py` and extractors with **`BerriAI/litellm` (~64.1k★)** + **`pydantic/pydantic-ai` (~21.4k★)** (dropping legacy `zhipuai` SDK in favor of Zhipu's OpenAI-compatible endpoint via LiteLLM), and upgrade `CompanyEnrichmentService` to enrich once per global `Canonical Employer`—generating `ai_description`, `employer_kind` (`direct | agency`), and immediate 2-level `Company Industry` classification from `Source Industry Labels` + employer evidence while honoring operator overrides.
- **Asynchronous Batch Enrichment (50% Token Savings)**: Add a `batch` execution mode for post-crawl bulk job enrichment using **Gemini Batch API** and **Anthropic Message Batches** (combined with Anthropic/Gemini System Prompt Caching on governed skill taxonomies), while retaining low-latency interactive calls for single-job and employer enrichment.
- **Prefect Execution Runtime Under Authoritative Domain Plans (`ADR-0010`)**: Adopt **`PrefectHQ/prefect` (~28.8k★)** (lightweight Prefect Server + Web UI sharing existing `postgres-db` + unified Prefect Worker) as the durable execution, retry, concurrency, and `pause_flow_run`/`resume_flow_run` runtime triggered one-way by FastAPI, while keeping PostgreSQL `ScrapeSchedule`, frozen `CrawlDispatchPlan`, and `CrawlJob` tables as the sole business authority. Retire `redis-mq`, `EventOutbox`, `OutboxPublisher`, `RedisStreamBus`, `StartupRecoveryService`, `APScheduler`, and `psutil` OS subprocess babysitting, and modularize `offertoday/listing_runner.py`.

## Capabilities

### New Capabilities
- `ai/litellm-pydantic-ai-and-batch`: Governs unified multi-provider LLM routing via LiteLLM, Pydantic v2 typed structured extraction and automatic validation retry via PydanticAI, provider Batch API execution for 50% cheaper bulk enrichment, and prompt-cached taxonomy context.
- `orchestration/prefect-workflows`: Governs PostgreSQL-backed Prefect `@flow`/`@task` execution, schedules, concurrency limits, durable pause/resume, built-in Web UI observability, and retirement of `redis-mq`, `EventOutbox`, `APScheduler`, and custom subprocess supervisors.

### Modified Capabilities
None (initial capability baseline).

## Impact

- **Affected Code & Infra**: `docker-compose.yml` (add `prefect-server` + `prefect-worker` on `127.0.0.1:4200`, remove `redis-mq`, `scheduler-worker`, `ingest-worker`, `enrichment-worker`, `embedding-worker`), `backend/pyproject.toml` (add `litellm`, `pydantic-ai`, `prefect`; remove `zhipuai`, `redis`, `apscheduler`, `psutil`), `backend/app/ai/*`, `backend/app/services/enrichment_run_service.py`, `backend/app/services/company_enrichment_service.py`, `backend/app/workflows/` (new Prefect flows), `backend/app/sources/offertoday/listing_runner.py` (modularized), and removal of `backend/app/messaging/*`, `backend/app/services/startup_recovery_service.py`, and `backend/app/services/crawl_job_execution_launcher.py`.
- **Out of Scope**: LinkedIn collectors & Lead Inbox (Stage 5, which directly builds on Stage 4's `PydanticAI` extractors and `Prefect` flows) and Frontend UI redesign (Stage 6).
