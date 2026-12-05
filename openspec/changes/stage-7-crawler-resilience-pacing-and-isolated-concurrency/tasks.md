# Tasks

## 1. Live Crawler Resilience, Resume Checkpointing & Runtime Fixes (Completed)

- [x] 1.1 Upgrade JobsDB `Reuse Open Browser` listing in `backend/app/sources/seek/parsers.py`, `backend/app/scraper/category_scraper.py`, and `backend/scripts/jobsdb_standalone_crawl.py` to direct browser-page navigation + Apollo `jobSearchV7`/DOM `<article data-job-id>` extraction, `devtools://` tab skipping, passive `precursor/` false-positive stripping, forward `start_page` resume checkpointing, and live `pages_processed`/`listing_pages_requested` projection (`backend/app/services/crawl_snapshots/snapshot_metrics.py`, `snapshot_presenter.py`)
- [x] 1.2 Fast-skip JobsDB `404`/`410`/expired job detail pages as `terminal_unavailable` via `SeekDetailTerminalUnavailableError` in `backend/app/scraper/jobsdb_browser_detail_scraper.py` and `backend/scripts/jobsdb_standalone_crawl.py`
- [x] 1.3 Fix LinkedIn Prefect 3 `HashError` (`cache_policy=NO_CACHE` in `backend/app/workflows/linkedin_flows.py` & `crawl_flows.py`), English relative dates in `backend/app/utils/data_mapper.py`, polite direct-IP `429` backoff in `backend/app/sources/linkedin/request.py`, live progress metrics, and SQLAlchemy `after_commit` fresh-session Meilisearch sync (`backend/app/search/meilisearch_service.py`, `backend/app/services/canonical_employer_service.py`)
- [x] 1.4 Fix macOS `Close Browser Windows` crash in `backend/app/host_manual_action_helper.py` and restore `frontend/src/lib/utils.ts` + `!frontend/src/lib/` in `.gitignore`

## 2. Separate Per-Source Listing & Detail Pacing (Completed)

- [x] 2.1 Add `listing_interval_min_seconds`, `listing_interval_max_seconds`, `listing_burst_size`, and `listing_burst_pause_seconds` to `backend/app/models/scraper_pacing_settings.py` and apply Alembic migration `backend/alembic/versions/0007_listing_detail_pacing.py` (`docker exec backend-api alembic upgrade head`)
- [x] 2.2 Update `backend/app/schemas/scraper_pacing.py`, `backend/app/services/scraper_pacing_settings_service.py`, and `backend/app/api/settings.py` with independent `ListingPacingConfig`, `POLITE_LISTING_PACING_BY_SOURCE`, `resolve(..., phase="listing" | "detail")`, and backward-compatible detail-only `PUT` updates
- [x] 2.3 Wire `phase="listing"` vs `phase="detail"` pacing across all five crawlers (`backend/scripts/jobsdb_standalone_crawl.py`, `backend/app/workflows/linkedin_flows.py`, `backend/app/services/detail_pacing.py`, `backend/app/scraper/ctgoodjobs_browser_page_scraper.py`, `backend/scripts/ctgoodjobs_standalone_crawl.py`, `backend/app/sources/offertoday/listing/models.py`, `condition_executor.py`, `backend/scripts/offertoday_standalone_crawl.py`)
- [x] 2.4 Regenerate `frontend/src/api/generated/openapi.json` & `schema.d.ts`, split `frontend/src/workspaces/collection/PacingProxyPanel.tsx` & `types.ts` into Listing Pacing and Detail Pacing, update `CollectionWorkspace.test.tsx`, and verify (`npm run typecheck && npm run lint && npm test` — 11 files / 91 tests passed; backend compile + service/crawler assertions passed)

## 3. `/grill-with-docs` Architecture & Domain Alignment (Completed)

- [x] 3.1 Complete `/grill-with-docs` rounds with the operator to settle every branch of the isolated concurrency design tree (Listing Query-Target-only concurrency, independent per-worker pacing + `1.5–3s` stagger, immediate Stop-All with graceful save, multi-window Host Helper pool for `reuse_open_browser`, `1..10` non-blocking inline UI warning, freeze/preset semantics)
- [x] 3.2 Update `CONTEXT.md` inline with **Isolated Crawl Worker**, record `docs/adr/0015-use-isolated-browser-workers-instead-of-shared-tabs.md`, and finalize `proposal.md`, `design.md`, and `specs/scraping/isolated-worker-concurrency/spec.md`

## 4. Isolated Multi-Worker Concurrency Schema, Service, Dispatch & Docker Hardening (Completed)

- [x] 4.1 Add `listing_concurrency` (`1..10`, default `1`) and `detail_concurrency` (`1..10`, default `1`) to `backend/app/models/scraper_pacing_settings.py`, create and apply Alembic migration `backend/alembic/versions/0008_worker_concurrency.py`, and update `backend/app/schemas/scraper_pacing.py`, `scraper_pacing_settings_service.py` (`Reset` & `Polite Preset` -> `1`), and `api/settings.py`
- [x] 4.2 Freeze `detail_concurrency` onto `DispatchPlan` / `DetailRuntimePlan` (`backend/app/crawl_control/dispatch_plan_service.py`, `detail_runtime.py`, `crawl_job_dispatch_service.py`), harden `backend/app/scraper/browser_launch.py` with `--disable-dev-shm-usage`, and add `shm_size: 2gb` to `prefect-worker-crawler` in `docker-compose.yml`

## 5. Multi-Window Host Helper & Isolated Worker Executors (Completed)

- [x] 5.1 Upgrade `backend/app/host_manual_action_helper.py` and `backend/app/scraper/isolated_worker_pool.py` so `open-browser`, `reuse-status`, and `close-profile-windows` support a `worker_count` (`1..10`) pool of isolated desktop windows (`base` + `...-w2..wN` on distinct CDP ports) while remaining 100% backward compatible for `worker_count=1`
- [x] 5.2 Implement isolated browser worker pool (independent Chromium processes + `...-w<n>` profiles + `1.5–3s` stagger + independent per-worker pacing + per-item DB sessions + Stop-All with graceful save + unfetched running-row revert + multi-window `reuse_open_browser` attachment) for JobsDB / JobStreet SG (`backend/scripts/jobsdb_standalone_crawl.py`, `backend/app/scraper/isolated_worker_pool.py`)
- [x] 5.3 Implement isolated browser worker pools for CTgoodjobs (`backend/scripts/ctgoodjobs_standalone_crawl.py`) and OfferToday (`backend/scripts/offertoday_standalone_crawl.py`)
- [x] 5.4 Implement isolated HTTP client worker pool (separate `httpx.AsyncClient` cookie jars + proxy leases + independent interruptible pacers + `1.5–3s` stagger + Stop-All with graceful save) for LinkedIn (`backend/app/workflows/linkedin_flows.py`, `crawl_flows.py`)

## 6. Frontend Controls & End-to-End Verification (Completed)

- [x] 6.1 Regenerate OpenAPI types (`frontend/src/api/generated/openapi.json` & `schema.d.ts`), add Listing & Detail `Concurrency` (`1..10`) inputs with inline non-blocking warning when `> 4` in `frontend/src/workspaces/collection/PacingProxyPanel.tsx` & `types.ts`, wire multi-window Host Helper controls (`Open Verification Browser` / `Verify Browser Ready` / `Close Browser Windows` passing concurrency count) in `CrawlRunsPanel.tsx` & `useCollectionQueries.ts`, and update `CollectionWorkspace.test.tsx`
- [x] 6.2 Verify end-to-end: `docker exec backend-api alembic upgrade head` (`0008_worker_concurrency`), `docker compose --profile crawler up -d --no-deps --force-recreate prefect-worker-crawler` (`2.0G /dev/shm` live) + `backend-api` healthy, backend concurrency & regression pytest suite (`backend/tests/test_isolated_worker_concurrency.py` + 15 existing suites), live API round-trip check, and frontend suite (`npm run typecheck && npm run lint && npm test` — 11 files / 93 tests passed)
