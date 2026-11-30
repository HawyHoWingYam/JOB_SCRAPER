# Design: Stage 4 — LiteLLM + PydanticAI Gateway (with 50% Batch API) & Prefect Workflow Orchestration

## Context

Stages 1–3 cleaned up infrastructure, added Alembic + Meilisearch, fixed JobsDB stealth scraping, and added JobStreet SG. However, the runtime still relies on ~3,339 LOC of hand-written LLM provider wrappers/retries (`llm_client.py` + `enrichment_run_service.py`) and ~7,700 LOC of custom distributed orchestration (`redis-mq` + `EventOutbox` + `RedisStreamBus` + `APScheduler` + `StartupRecoveryService` + `psutil` subprocess launcher). Stage 5 (LinkedIn Jobs + unstructured Hiring Posts extraction) will depend heavily on structured LLM extraction and reliable scheduled flows—making Stage 4 the ideal point to modernize both layers.

## Goals / Non-Goals

**Goals:**
- Cut custom AI plumbing by ~80% via `BerriAI/litellm` (~64.1k★) + `pydantic/pydantic-ai` (~21.4k★) and unlock 50% cheaper bulk enrichment via Gemini/Anthropic Batch APIs + Prompt Caching.
- Replace `redis-mq`, `APScheduler`, `EventOutbox`, `RedisStreamBus`, `StartupRecoveryService`, and `psutil` subprocess launching with `PrefectHQ/prefect` (~28.8k★) sharing `postgres-db`.
- Modularize the 2,200-LOC `backend/app/sources/offertoday/listing_runner.py` into clean Prefect tasks.

**Non-Goals:**
- Changing the semantic business contracts of `AIEnrichmentService` (e.g., governed skill matching, `Operator-Authored Job Fact` preservation on manual jobs, or `ManualJob` evidence hashes).

## Decisions

1. **LiteLLM + PydanticAI Layer Architecture & Canonical Employer Enrichment (`ADR-0008`, `ADR-0012`)**:
   - Define strict Pydantic v2 output models (`JobInsightOutput`, `CanonicalEmployerProfileOutput` containing `ai_description`, `employer_kind: Literal["direct", "agency"]`, and 2-level `Company Industry` code, plus Stage 5's `HiringPostIntentOutput` / `HiringPostVacanciesOutput`).
   - Run `CompanyEnrichmentService` at the global `Canonical Employer` level once across all grouped Source `Company` rows, using retained `Source Industry Labels` (e.g., CTGoodJobs, LinkedIn) plus employer-level evidence to populate 2-level `Company Industry` immediately (zero blocking review queue) while never overwriting operator-authored industry or `employer_kind` overrides.
   - Route all provider calls through `PydanticAI` configured with LiteLLM / official provider adapters, reading Fernet-decrypted keys from `AppRuntimeSettings` (Stage 1).
   - Drop `zhipuai` SDK; call Zhipu GLM via LiteLLM's OpenAI-compatible `openai/glm-4-flash` / `zhipu/...` routing.
   - Implement a `BatchEnrichmentAdapter` supporting Gemini Batch API and Anthropic Message Batches (JSONL upload -> Prefect scheduled/polled completion task -> Pydantic validation + PostgreSQL commit + Meilisearch sync).
2. **Authoritative Domain Plans Over One-Way Prefect Execution (`ADR-0010`)**:
   - PostgreSQL `ScrapeSchedule`, frozen `CrawlDispatchPlan`, and `CrawlJob` tables remain the single business source of truth for schedules, frozen resolved `QueryTarget` snapshots (`ADR-0004` / `ADR-0011`), and audit history.
   - FastAPI compiles and freezes each `CrawlDispatchPlan` in PostgreSQL first and pushes deployment schedules / flow-run triggers one-way to Prefect; Prefect owns durable execution, retries, concurrency limits, `pause_flow_run`/`resume_flow_run`, and observability UI—never mutating domain schedule or dispatch definitions back.

```text
  STAGE 4 TARGET ARCHITECTURE (Authoritative Domain DB -> One-Way Prefect)
  ========================================================================
  1. [postgres-db]     (127.0.0.1:5433) <-- Authoritative ScrapeSchedule /
                                            CrawlDispatchPlan / CrawlJob + Prefect DB
  2. [meilisearch]     (127.0.0.1:7700) <-- CJK + EN full-text & hybrid vector
  3. [backend-api]     (127.0.0.1:8000) <-- FastAPI + Meilisearch + Recommendations
                                            compiles frozen plans -> triggers Prefect one-way
  4. [prefect-server]  (127.0.0.1:4200) <-- Execution runtime, concurrency, Web UI
  5. [prefect-worker]  (work pools: `default` slim Python + `crawler` Scrapling)
  6. [frontend-ui]
```

3. **Zero-Big-Bang Cutover Order**:
   - Migrate flows one vertical slice at a time behind FastAPI endpoints: (a) Meilisearch sync + AI enrichment flows -> (b) Scheduled crawl & listing/detail flows -> (c) Retire `redis-mq`, `EventOutbox`, `StartupRecoveryService`, and `APScheduler` once zero callers remain.

## Risks / Trade-offs

- **Risk**: Prefect adds a lightweight server container (~200–350 MB RAM) and its own PostgreSQL schema (`prefect` DB inside `postgres-db`).
  - *Mitigation*: Offset completely by deleting `redis-mq`, `scheduler-worker`, `ingest-worker`, `enrichment-worker`, and `embedding-worker` (net reduction in containers, RAM, and ~5,000 LOC of custom recovery code), while gaining a 28.8k★ community-maintained Web UI for logs/retries/schedules.
- **Risk**: Provider Batch APIs have asynchronous completion latency (typically 5–60 minutes, up to 24h SLA).
  - *Mitigation*: Keep `interactive` mode as the default for manual 1-click/small runs (`<=20` jobs) and use `batch` mode for automated post-crawl bulk runs (`>20` jobs) or explicit operator selection.
