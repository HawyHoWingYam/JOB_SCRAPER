# Tasks

## 1. Scrapling v0.4, `curl_cffi` & Patchright/Camoufox Transport Foundation

- [ ] 1.1 Add `scrapling[fetchers]`, `curl-cffi`, and `patchright` to the `crawler` dependency group in `backend/pyproject.toml` and update `backend/Dockerfile.crawler` (including `scrapling install` / browser binaries isolated strictly to the crawler image)
- [x] 1.2 Fix `backend/app/utils/anti_detection.py` with modern coherent Chrome/Edge/Safari headers and eliminate invalid `sec-ch-ua` headers on Safari/Firefox UAs
- [ ] 1.3 Build a shared `StealthHttpTransport` (`backend/app/scraper/stealth_transport.py`) wrapping `curl_cffi` `AsyncSession(impersonate="chrome")` with automatic escalation to Scrapling `AsyncStealthySession` (`solve_cloudflare=True`) for `cf_clearance` cookie harvesting and UA pairing
- [ ] 1.4 Replace stock `playwright` imports in `backend/app/scraper/browser_launch.py` with `patchright` (`patchright.sync_api` / `patchright.async_api`) to close `Runtime.enable` and Turnstile closed-shadow-root leaks

## 2. Autonomous JobsDB Listing & Detail Cutover

- [ ] 2.1 Migrate `CategoryListScraper` (`backend/app/scraper/category_scraper.py`) from raw `httpx` + truncated UA onto `StealthHttpTransport`, preserving `ListingRequestBudget`, reverse pagination, disconnect retries, and `JobsDBListingPaginationInconsistentError`
- [ ] 2.2 Migrate JobsDB detail collection (`backend/app/scraper/job_detail_scraper.py` & `jobsdb_browser_detail_scraper.py`) to `StealthHttpTransport` (`curl_cffi` + `window.SEEK_REDUX_DATA` / GraphQL first, `AsyncStealthySession` cookie-bridge fallback), demoting `host_manual_action_helper.py` to an optional emergency recovery mode
- [x] 2.3 Verify `backend/app/scraper/access_block.py` and `manual_action.py` cover `waf_challenge`, `ip_blocked`, `source_blocked`, and `access_denied` cleanly with unit tests (`backend/tests/test_cross_source_ip_recovery.py`, `test_jobsdb_listing_pagination.py`)

## 3. Generalized Source-Aware Proxy Policy

- [x] 3.1 Refactor `backend/app/scraper/proxy_rotation.py` and `backend/app/config.py` / `.env.example` into a source-aware proxy policy supporting `sticky_session`, `rotating_request`, and `direct_or_static_only` modes across `jobsdb`, `ctgoodjobs`, `offertoday` (and future `jobstreet_sg`, `linkedin`)
- [ ] 3.2 Wire `StealthHttpTransport` and `backend/app/scraper/ctgoodjobs/html_fetcher.py` into the generalized proxy policy, binding `cf_clearance` cookie caches to sticky lease IDs and rejecting rotating pools on `offertoday`
- [x] 3.3 Add unit tests verifying sticky session IP affinity, cookie invalidation on lease rotation, 429/challenge quarantine, and OfferToday rotating-proxy rejection

## 4. Runtime God-File Modularization & Verification

- [x] 4.1 Split `backend/app/services/crawl_job_runtime.py` (2,217 LOC) and `backend/app/services/crawl_task_snapshot_service.py` (1,518 LOC) into focused cohesive modules without breaking public API schemas
- [ ] 4.2 Run full backend test suite (`pytest -q backend/tests`, `ruff check`) and execute a bounded live JobsDB listing + detail smoke test inside Docker confirming headless completion without host helper dependency
