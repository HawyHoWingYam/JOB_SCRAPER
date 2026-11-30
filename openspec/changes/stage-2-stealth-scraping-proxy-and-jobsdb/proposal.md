# Proposal: Stage 2 — Scrapling Stealth Transport, Source-Aware Proxy Policy & Autonomous JobsDB Recovery

## Why

JobsDB listing and detail scraping are currently fragile and heavily reliant on manual desktop browser intervention:

1. **Guaranteed Cloudflare Detection on Listing & Detail**: `CategoryListScraper` (`backend/app/scraper/category_scraper.py`) sends raw Python `httpx` requests (OpenSSL JA3/JA4 TLS + HTTP/1.1) with a truncated User-Agent (`"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36"` missing browser version and `Sec-CH-UA`), causing immediate Cloudflare `403`, `"Sorry, you have been blocked"`, `"You are unable to access jobsdb.com"`, and HTML interstitials. Meanwhile, `anti_detection.py` uses outdated 2023 Chrome 119/120 UAs and erroneously injects Chromium `sec-ch-ua` headers onto Safari UAs. On the detail side, `browser_launch.py` launches stock unpatched `playwright==1.58.0`, leaking CDP `Runtime.enable` and failing closed-shadow-root Turnstile challenges.
2. **Unsustainable Host-Browser Workaround**: To bypass listing and detail blocks, the codebase grew a 1,335-LOC `host_manual_action_helper.py` + `jobsdb_browser_listing_scraper.py` raw DevTools WebSocket proxy requiring an operator to keep a headed Edge/Chrome window open on the host machine.
3. **Isolated Proxy Support**: `backend/app/scraper/proxy_rotation.py` (597 LOC) implements `StaticProxyProvider`, `ProxyPoolApiProvider`, quarantine, and health scoring—but is exclusively wired to CTGoodJobs, with zero support for sticky residential sessions (needed for JobsDB/JobStreet `cf_clearance` continuity) or rotating residential proxies (needed for LinkedIn Guest in Stage 5), and no guardrail preventing accidental IP rotation on authenticated OfferToday sessions.
4. **Runtime God Files**: `crawl_job_runtime.py` (2,217 LOC) and `crawl_task_snapshot_service.py` (1,518 LOC) concentrate state transitions, pacing, and metrics projection into monolithic modules.

## What Changes

- **Scrapling v0.4 Stealth Transport Stack**: Adopt **`D4Vinci/Scrapling` v0.4 (~105k★)** unifying **`lexiforest/curl_cffi`** (Chrome/Safari JA3/JA4 TLS + HTTP/2 impersonation) and **`Kaliiiiiiiiii-Vinyzu/patchright-python` / `daijro/camoufox`** (`AsyncStealthySession` / `StealthyFetcher` solving Cloudflare Turnstile inside Docker crawler containers).
- **Hybrid Cookie-Bridge for Autonomous JobsDB Scraping**: Use fast `curl_cffi` as the primary transport for JobsDB listing (`/api/jobsearch/v5/search`) and detail (`window.SEEK_REDUX_DATA` / GraphQL), escalating automatically to `AsyncStealthySession` on `waf_challenge` / `403` to mint `cf_clearance` cookies + matching UA + sticky proxy session and hand them back to `curl_cffi`. Preserve granular `access_block.py` classifications (`waf_challenge`, `ip_blocked`, `source_blocked`, `access_denied`), fix `anti_detection.py`, and demote `host_manual_action_helper.py` to an optional last-resort manual fallback.
- **Generalized Source-Aware Proxy Policy**: Refactor `proxy_rotation.py` into a multi-source proxy layer supporting Pay-as-you-go Residential Proxies with explicit per-source modes: `sticky_session` (10–30 min IP affinity for `jobsdb`/`jobstreet_sg`), `rotating_request` (for `ctgoodjobs`/`linkedin`), and `direct_or_static_only` (strictly blocking dynamic IP rotation on authenticated `offertoday` sessions).
- **God-File Modularization**: Decompose `crawl_job_runtime.py` and `crawl_task_snapshot_service.py` into focused runtime phase, recovery, and snapshot projection modules.

## Capabilities

### New Capabilities
- `scraping/scrapling-stealth-transport-and-jobsdb`: Governs TLS-impersonated `curl_cffi` HTTP fetching, Patchright/Camoufox stealth browser challenge solving via Scrapling v0.4, automated `cf_clearance` cookie handoff, clean browser header profiles, and autonomous container-native JobsDB listing and detail crawling.
- `scraping/source-aware-proxy-policy`: Governs per-source proxy routing modes (`sticky_session`, `rotating_request`, `direct_or_static_only`), health/quarantine tracking across HTTP and browser transports, and authenticated-session IP-rotation guardrails.

### Modified Capabilities
None (initial capability baseline).

## Impact

- **Affected Code**: `backend/pyproject.toml` (add `scrapling[fetchers]`, `curl-cffi`, `patchright`), `backend/Dockerfile.crawler`, `backend/app/scraper/category_scraper.py`, `backend/app/scraper/job_detail_scraper.py`, `backend/app/scraper/browser_launch.py`, `backend/app/scraper/jobsdb_browser_detail_scraper.py`, `backend/app/scraper/ctgoodjobs/html_fetcher.py`, `backend/app/scraper/access_block.py`, `backend/app/scraper/proxy_rotation.py`, `backend/app/utils/anti_detection.py`, `backend/app/host_manual_action_helper.py`, `backend/app/services/crawl_job_runtime.py`, `backend/app/services/crawl_task_snapshot_service.py`, `backend/app/config.py`, and `.env.example`.
- **Out of Scope**: Parameterizing JobStreet SG (Stage 3), Prefect migration (Stage 4), and LinkedIn scrapers (Stage 5).
