# Isolated Multi-Worker Crawler Concurrency

## Purpose

Enable operator-configurable multi-worker concurrency (1 to 10) independently for Listing and Detail phases across all five job sources using strictly Isolated Crawl Workers with zero shared browser context, profile, cookie, storage, cache, or HTTP session state, including multi-window Host Helper support for desktop verification recovery.

## ADDED Requirements

### Requirement: Independent Per-Phase Concurrency Configuration, Freeze & Preset Behavior (Max 10)
`scraper_pacing_settings`, its REST API, OpenAPI TypeScript schema, and the `Collection -> Pacing & Proxy` UI MUST expose independent `listing_concurrency` (integer `1..10`, default `1`) and `detail_concurrency` (integer `1..10`, default `1`) controls per active source (`jobsdb`, `jobstreet_sg`, `ctgoodjobs`, `offertoday`, `linkedin`), rejecting out-of-range or non-integer values with HTTP `422` and inline UI validation errors; `detail_concurrency` MUST be frozen onto `DispatchPlan` alongside `detail_pacing`, `listing_concurrency` MUST be resolved live at listing phase start, both `Reset` and `Apply Polite Preset` MUST restore both concurrency values to `1`, and the UI MUST show a non-blocking inline resource and direct-IP rate-limit warning whenever a concurrency input exceeds `4`.

#### Scenario: Configuring different Listing and Detail concurrency with inline high-concurrency warning
- **WHEN** an operator sets JobsDB `listing_concurrency = 1` and `detail_concurrency = 6` in `Collection -> Pacing & Proxy`
- **THEN** the card displays a non-blocking inline warning estimating local RAM usage and direct-IP rate-limit risk, allows saving immediately, persists both values in `scraper_pacing_settings`, and freezes `detail_concurrency = 6` onto subsequent Detail `DispatchPlan` snapshots
- **AND** attempting to save `detail_concurrency = 11` or `0` is rejected without mutating stored settings

### Requirement: Strictly Isolated Crawl Workers Across All Five Sources
When a crawl run executes with effective concurrency `N > 1`, each **Isolated Crawl Worker** (`1..N`) MUST operate in a completely isolated runtime with zero shared `BrowserContext`, browser profile directory, cookies, `localStorage`, `sessionStorage`, IndexedDB, HTTP cache, or `httpx.AsyncClient` connection pool: browser-based scrapers (`jobsdb`, `jobstreet_sg`, `ctgoodjobs`, `offertoday`) MUST launch a dedicated browser process bound to a distinct temporary profile directory (`tasks/<crawl_job_id>-w<worker_idx>`) with `--disable-dev-shm-usage` and delete every owned fresh profile directory on exit; HTTP-based scrapers (`linkedin`) MUST allocate an independent `httpx.AsyncClient` and proxy lease per worker; each worker MUST run its own independent pacing loop with an automatic `1.5–3s` startup stagger per worker and MUST open short-lived per-item database sessions; and Listing concurrency MUST parallelize strictly at the **Query Target** level (keeping single-target runs sequential).

#### Scenario: Running JobsDB Detail with 4 isolated browser workers
- **WHEN** a JobsDB detail run executes with `detail_concurrency = 4` across 500 staged listings
- **THEN** the executor launches 4 independent Chromium processes staggered by `1.5–3s` each, backed by distinct profile directories (`...-w1` through `...-w4`) with zero shared cookies or storage
- **AND** each worker runs independent `detail_pacing` intervals, persists each completed detail via its own short-lived database session, and cleans up its fresh profile directory upon exit

#### Scenario: Running a single-category Listing crawl with Listing Concurrency set to 4
- **WHEN** an operator launches a JobsDB listing run containing only one Query Target (`jobsdb:6281`) while `listing_concurrency = 4`
- **THEN** the listing phase executes sequentially with 1 worker for `jobsdb:6281` to preserve pagination order and avoid search-page `429` bursts
- **AND** when a listing run contains 4 distinct Query Targets, it distributes those targets across 4 Isolated Crawl Workers

### Requirement: Immediate Stop-All Brake with Graceful Save & Multi-Window Host Helper Recovery
When any Isolated Crawl Worker raises `ManualActionRequiredError` or operator cancellation is triggered, the executor MUST immediately signal a shared `stop_event` preventing sibling workers from starting new outbound fetches, MUST allow any sibling worker that has already fetched valid response content to finish parsing and persisting that single item before halting, and MUST revert all unfetched or mid-navigation sibling items back to `pending`; for `reuse_open_browser` recovery, `host_manual_action_helper.py` and the `Collection -> Crawl Runs` recovery UI MUST support launching up to `N` isolated desktop browser windows (`...-w1..wN` on distinct CDP ports), checking readiness across the window pool, attaching gracefully to all currently live windows (`1..N`) on resume, keeping host windows open during mid-run pauses for fast re-attachment, and closing all worker windows together via `Close Browser Windows`.

#### Scenario: Stopping sibling workers safely when one isolated JobsDB worker hits Cloudflare
- **WHEN** a JobsDB detail run is executing across 3 isolated host browser windows (`...-w1`, `...-w2`, `...-w3`) via `reuse_open_browser` and worker #2 encounters a Cloudflare challenge while worker #1 has just fetched a valid job page and worker #3 is waiting to navigate
- **THEN** worker #2 signals the shared `stop_event`, worker #1 finishes saving its already-fetched job and halts without claiming another item, worker #3 aborts before fetching and returns its item to `pending`
- **AND** the crawl job pauses cleanly in `manual_action_required` with all 3 host windows kept open so the operator can clear any challenge and click `Resume with Strategy` to re-attach immediately
