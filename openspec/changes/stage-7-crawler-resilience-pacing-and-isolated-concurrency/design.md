# Design: Stage 7 — Live Crawler Resilience, Separate Phase Pacing & Isolated Multi-Worker Concurrency

## Context

Stages 2–6 established multi-source collection (`jobsdb`, `jobstreet_sg`, `ctgoodjobs`, `offertoday`, `linkedin`), Prefect 3 orchestration, Meilisearch sync, and the 5-workspace React frontend. Real-world collection runs revealed:

1. Site behavior drift (JobsDB Apollo GraphQL `jobSearchV7` + passive `precursor/main.js` scripts + `404` expired job pages) and runtime bugs (`after_commit` session reuse in `meilisearch_service.py`, Prefect `NO_CACHE`, macOS `psutil` process inspection).
2. A severe throughput mismatch when Listing and Detail shared a single pacing configuration (`15–25s` needed for JobsDB Listing slowed 3,000-job Detail batches to >25 hours).
3. Serial single-worker execution across all five crawlers, combined with an explicit operator requirement that concurrent workers MUST NOT share browser contexts, cookies, storage, cache, or sessions, and MUST allow concurrency up to `10`.

## Goals / Non-Goals

**Goals:**
- Record and verify all live resilience fixes and the completed `0007_listing_detail_pacing` phase-pacing separation across all five sources and the `Collection -> Pacing & Proxy` workspace.
- Design a strictly isolated multi-worker execution model (`1..10` configurable per source and per phase) where every concurrent worker owns a dedicated browser instance + temporary profile directory (or dedicated HTTP client + cookie jar) with zero shared state.
- Ensure coordinated braking (`manual_action_required`, cancellation), per-worker DB session isolation, and deterministic temp-profile cleanup so higher concurrency cannot corrupt job rows or leak disk/browser processes.

**Non-Goals:**
- Bypassing or auto-solving Cloudflare Turnstile/CAPTCHAs.
- Sharing one `BrowserContext` across multiple tabs when isolated workers are requested.
- Distributed multi-machine browser farms (stays trusted-local host + Docker).

## Decisions

### 1. Phase-Separated Pacing Model (Completed — Migration `0007_listing_detail_pacing`)

```text
  +-------------------------------------------------------------------+
  | scraper_pacing_settings (per source_site)                         |
  +---------------------------------+---------------------------------+
  | Detail Pacing (existing cols)   | Listing Pacing (added cols)     |
  | - interval_min_seconds (0.1-60) | - listing_interval_min (0.1-120)|
  | - interval_max_seconds (0.1-60) | - listing_interval_max (0.1-120)|
  | - burst_size (1-1000)           | - listing_burst_size (1-1000)   |
  | - burst_pause_seconds (0-3600)  | - listing_burst_pause (0-3600)  |
  +----------------+----------------+----------------+----------------+
                   |                                 |
                   v                                 v
        Frozen onto DispatchPlan          Resolved live at listing start
         (detail_pacing payload)           (resolve(src, phase="listing"))
```

- Backward compatibility: existing Detail column names and `POLITE_PACING_BY_SOURCE` values remain unchanged; detail-only `PUT` payloads preserve existing `listing_*` columns; Alembic `0007_listing_detail_pacing` copies each existing source's customized pacing into `listing_*` on upgrade so no source unexpectedly speeds up.

### 2. Isolated Multi-Worker Concurrency Architecture (Finalized via `/grill-with-docs`, ADR-0015)

```text
                       [Crawl Run (concurrency = N, 1..10)]
                                        |
              +-------------------------+-------------------------+
              |                         |                         |
       stagger 0s                stagger 1.5-3s            stagger (N-1)*1.5-3s
              v                         v                         v
  +-----------------------+ +-----------------------+ +-----------------------+
  | Isolated Worker #1    | | Isolated Worker #2    | | Isolated Worker #N    |
  | - own Chromium proc   | | - own Chromium proc   | | - own Chromium proc   |
  | - tasks/<id>-w1 dir   | | - tasks/<id>-w2 dir   | | - tasks/<id>-wN dir   |
  | - own CDP port (host) | | - own CDP port (host) | | - own CDP port (host) |
  | - own cookies/cache   | | - own cookies/cache   | | - own cookies/cache   |
  | - own pacer & proxy   | | - own pacer & proxy   | | - own pacer & proxy   |
  | - own DB session/item | | - own DB session/item | | - own DB session/item |
  +-----------+-----------+ +-----------+-----------+ +-----------+-----------+
              |                         |                         |
              +-------------------------+-------------------------+
                                        |
                                        v
                     [Shared Work Queue + Shared StopEvent]
                     - Any worker hits cancel or WAF block ->
                       signals StopEvent -> siblings finish saving
                       any already-fetched page, revert unfetched
                       in-flight rows to pending, and halt cleanly.
```

- **Finalized design decisions from `/grill-with-docs` (Rounds 1 & 2)**:
  1. **Domain & ADR**: Canonical term **Isolated Crawl Worker** added to `CONTEXT.md`; architecture rationale recorded in `docs/adr/0015-use-isolated-browser-workers-instead-of-shared-tabs.md`.
  2. **Listing Concurrency (`1..10`, default `1`)**: Parallelizes strictly at the **Query Target** level (multiple classifications / keywords). Single-target runs execute sequentially to preserve cursor/early-stop semantics and avoid search-page `429` bursts.
  3. **Detail Concurrency (`1..10`, default `1`)**: Pulls staged backlog targets from a shared `asyncio.Queue` across `N` strictly isolated workers (separate Chromium processes + `tasks/<crawl_job_id>-w<n>` temp profile directories for browser sources; separate `httpx.AsyncClient` cookie jars + proxy leases for LinkedIn).
  4. **Independent Per-Worker Pacing + Automatic Stagger**: Each worker runs its own interval/burst pacing loop independently with an automatic `1.5–3s` startup stagger per worker (no extra UI stagger field).
  5. **Immediate Stop-All Brake with Graceful Save**: When any worker raises `ManualActionRequiredError` or cancellation is requested, a shared `stop_event` immediately prevents sibling workers from starting new fetches; any sibling that already downloaded valid HTML/JSON finishes parsing and saving that single item, while any unfetched or mid-navigation items revert to `pending`.
  6. **Host Helper Multi-Window Pool for `Reuse Open Browser`**: `host_manual_action_helper.py` supports launching up to `N` completely isolated desktop browser windows (`...-w1..wN` on distinct CDP ports), reporting readiness (`ready_count / requested_count`), re-attaching gracefully to all available live windows (`1..N`) on resume, keeping windows open on mid-run `manual_action_required` pauses for fast verification/re-attach, and closing all `N` windows together via `Close Browser Windows`.
  7. **Freeze & Preset Policy**: `detail_concurrency` freezes onto `DispatchPlan` alongside `detail_pacing`; `listing_concurrency` resolves live at listing start; both `Reset` and `Apply Polite Preset` restore `listing_concurrency = 1` and `detail_concurrency = 1`.
  8. **Resource & Docker Hardening**: UI allows saving `1..10` directly with a non-blocking inline warning whenever concurrency `> 4` (~`N * 300 MB` RAM + direct-IP rate-limit caution). `browser_launch.py` passes `--disable-dev-shm-usage` for container Chromium and `docker-compose.yml` configures `shm_size: 2gb` on `prefect-worker-crawler`.
  9. **Scope**: All 5 active sources (`jobsdb`, `jobstreet_sg`, `ctgoodjobs`, `offertoday`, `linkedin`).

## Migration, Rollback & Compatibility Boundaries

- **Completed Migration (`0007_listing_detail_pacing`)**:
  - Upgrade adds 4 nullable-safe columns with defaults (`3.0 / 6.0 / 15 / 30.0`), copies existing detail values into `listing_*`, and adds PostgreSQL check constraints (`0.1..120s`, ordering, burst bounds).
  - Downgrade drops the 5 listing check constraints and 4 `listing_*` columns without touching Detail pacing data.
  - Note: `db-migrate` container uses baked image unless rebuilt; running `alembic upgrade head` inside the bind-mounted `backend-api` container applies live workspace migrations cleanly.
- **Planned Migration (`0008_isolated_worker_concurrency`)**:
  - Upgrade adds `listing_concurrency INTEGER NOT NULL DEFAULT 1` and `detail_concurrency INTEGER NOT NULL DEFAULT 1` with `CHECK (.. >= 1 AND .. <= 10)`.
  - Default `1` guarantees 100% identical serial behavior for existing deployments, tests, and automations until an operator explicitly raises concurrency.
  - Downgrade drops the 2 check constraints and 2 columns cleanly.

## Risks / Trade-offs

- **Risk**: Running up to `10` fully isolated Chromium processes locally can consume 2.5–4 GB RAM and spike CPU on laptops or Docker containers with limited `/dev/shm`.
  - *Mitigation*: Default concurrency to `1`, surface clear resource/rate-limit guidance in the UI, ensure `delete_owned_profile` cleans every temporary profile on normal exit, cancellation, and error, and finalize exact guardrails in `/grill-with-docs`.
- **Risk**: Under direct (non-proxied) networking, isolated browsers eliminate cookie/session correlation but still share one outbound public IP.
  - *Mitigation*: Document this explicitly in UI copy and specs; bind each isolated worker to its own proxy lease whenever `SourceProxyRuntime` is enabled.
- **Risk**: Concurrent SQLAlchemy writes sharing one `Session` cause `InvalidRequestError` or transaction corruption.
  - *Mitigation*: Enforce strictly per-item short-lived `SessionLocal()` sessions across all concurrent detail and listing workers (eliminating the shared loop session in `jobsdb_standalone_crawl.py`).
