# Prefect PostgreSQL-Backed Workflow Orchestration

## Purpose

Replace bespoke Redis Streams, transactional outbox polling, APScheduler cron loops, `psutil` OS subprocess supervision, and boot-time recovery code with PostgreSQL-backed Prefect flows executing one-way under authoritative domain `ScrapeSchedule` and frozen `CrawlDispatchPlan` records.

## ADDED Requirements

### Requirement: Authoritative Domain Schedules and Frozen Dispatch Plans Over Prefect
PostgreSQL domain tables (`ScrapeSchedule`, frozen `CrawlDispatchPlan`, and `CrawlJob`) MUST remain the sole business authority for schedule definitions, resolved `QueryTarget` snapshots, and audit history; FastAPI MUST compile and freeze plans in PostgreSQL before triggering or synchronizing Prefect deployments and flow runs one-way.

#### Scenario: Triggering a scheduled or manual crawl without bypassing frozen Dispatch Plans
- **WHEN** a schedule fires or an operator launches a crawl through FastAPI
- **THEN** FastAPI compiles and persists the immutable `CrawlDispatchPlan` and `CrawlJob` in PostgreSQL first, then dispatches the run one-way to Prefect referencing those authoritative IDs
- **AND** Prefect execution retries or pauses never mutate the frozen `QueryTarget` snapshot or create competing schedule definitions outside PostgreSQL

### Requirement: Prefect Flows for Crawl, Ingest, Search Sync, and Enrichment Pipelines
All background scraping, listing-to-detail pipelines, job ingestion, Meilisearch synchronization, and AI enrichment executions MUST run as Prefect `@flow` and `@task` definitions backed by the existing PostgreSQL database (`Prefect Server` bound to `127.0.0.1:4200`), enforcing per-source concurrency limits and retry policies natively.

#### Scenario: Running an end-to-end scheduled crawl and post-crawl enrichment
- **WHEN** a scheduled deployment executes a frozen `CrawlDispatchPlan` for `jobsdb` or `jobstreet_sg`
- **THEN** the Prefect flow executes listing collection -> detail fetching -> PostgreSQL upsert -> Meilisearch sync -> optional batch AI enrichment as traceable tasks with structured logs, retries, and run state visible in both the Prefect Web UI and FastAPI control endpoints

### Requirement: Durable Manual-Action Pause and Resume via Prefect
When a crawl task exhausts automated Scrapling stealth recovery and requires operator intervention, the Prefect flow MUST pause durably via `pause_flow_run` (consuming zero worker threads or OS subprocesses) and resume cleanly via `resume_flow_run` when triggered from the API.

#### Scenario: Pausing and resuming a blocked crawl flow
- **WHEN** a crawl encounters an unrecoverable `source_blocked` condition requiring operator intervention
- **THEN** the Prefect flow transitions to `Paused`, exposes the block metadata via API, and continues from the saved cursor when the operator triggers resume—without `CrawlJobExecutionLauncher` PID tracking or `StartupRecoveryService` boot sweeps

### Requirement: Retirement of Redis Streams, Outbox Polling, and APScheduler
Once all crawl, ingest, sync, and enrichment workflows operate on Prefect, `redis-mq`, `backend/app/messaging/` (`EventOutbox`, `OutboxPublisher`, `RedisStreamBus`), `StartupRecoveryService`, `APScheduler`, and `CrawlJobExecutionLauncher` subprocess spawning MUST be retired and removed from `docker-compose.yml` and `pyproject.toml`.

#### Scenario: Starting the full local stack after Prefect cutover
- **WHEN** `docker compose up -d` starts the platform
- **THEN** the stack runs cleanly without a `redis-mq` container or separate `scheduler-worker`/`ingest-worker`/`enrichment-worker`/`embedding-worker` containers
- **AND** all scheduling, queuing, retries, and crash recovery persist exclusively in PostgreSQL via Prefect
