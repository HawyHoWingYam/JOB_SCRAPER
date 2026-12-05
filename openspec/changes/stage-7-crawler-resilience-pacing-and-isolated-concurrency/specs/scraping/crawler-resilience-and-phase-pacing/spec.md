# Crawler Resilience and Separate Listing/Detail Pacing

## Purpose

Ensure live crawlers across JobsDB, JobStreet SG, CTgoodjobs, OfferToday, and LinkedIn survive real-world site drift, resume accurately, fast-skip permanently unavailable detail pages, sync cleanly to Meilisearch, and enforce independent per-source Listing and Detail pacing.

## ADDED Requirements

### Requirement: JobsDB Browser Listing Extraction, Checkpointing & Accurate Progress
When JobsDB runs listing in `reuse_open_browser` mode, `CategoryListScraper` and `jobsdb_standalone_crawl.py` MUST extract listings directly from rendered JobsDB search pages (Apollo GraphQL `jobSearchV7` cache and `<article data-job-id>` DOM fallback) rather than calling deprecated `/api/jobsearch/v5/search`, MUST skip `devtools://` CDP targets, MUST ignore passive Cloudflare `precursor/` script markers when real job cards are present, MUST resume forward from the next incomplete page after previously recorded `crawl.page_processed` events, and MUST project live and completed `listing_pages_requested` / `pages_processed` metrics accurately.

#### Scenario: Resuming an interrupted JobsDB browser listing run
- **WHEN** a JobsDB listing run paused on page 12 after recording `crawl.page_processed` for pages 1 through 11 and the operator resumes the run
- **THEN** `CategoryListScraper` starts from page 12 instead of resetting to page 1
- **AND** reuses the already-loaded JobsDB search tab when the target URL matches, projecting accurate `Pages Requested` counts in `Crawl Runs`

### Requirement: Fast-Skip Permanently Unavailable JobsDB Detail Pages
`JobsDBBrowserDetailScraper` and `jobsdb_standalone_crawl.py` MUST classify HTTP `404`/`410` responses and explicit JobsDB `"We couldn't find that page"` / expired-job screens as `SeekDetailTerminalUnavailableError` and persist the listing as `terminal_unavailable`, immediately advancing to the next job without pausing the run for manual action.

#### Scenario: Skipping a 404 JobsDB job detail page during a batch run
- **WHEN** `JobsDBBrowserDetailScraper` navigates to a staged JobsDB job URL that returns HTTP `404` or renders `"We couldn't find that page"`
- **THEN** the worker marks the listing `detail_status = "terminal_unavailable"`, increments the `terminal_unavailable` counter, and proceeds directly to the next queued job

### Requirement: LinkedIn, Meilisearch & macOS Host Helper Runtime Resilience
LinkedIn Prefect 3 tasks MUST disable argument hashing on non-serializable `sessionmaker` inputs (`cache_policy=NO_CACHE`), parse English relative dates in `data_mapper.py`, apply polite backoff on direct-IP `429` responses, and report live listing progress metrics; `meilisearch_service._on_after_commit` MUST open a fresh short-lived `Session(bind=bind)` instead of querying the committed session; and `host_manual_action_helper._list_browser_processes` MUST tolerate unreadable OS process command lines on macOS with a POSIX `ps` fallback.

#### Scenario: Syncing newly ingested LinkedIn jobs to Meilisearch after commit
- **WHEN** a LinkedIn crawl commits a new job and its canonical employer in PostgreSQL
- **THEN** `_on_after_commit` opens a fresh short-lived session bound to the same engine and syncs the job document to Meilisearch without raising SQLAlchemy `'committed' state` errors

### Requirement: Independent Per-Source Listing and Detail Pacing
The system MUST persist, expose, and enforce separate Listing pacing (`listing_interval_min_seconds` in `[0.1, 120]`, `listing_interval_max_seconds` in `[0.1, 120]`, `listing_burst_size` in `[1, 1000]`, `listing_burst_pause_seconds` in `[0, 3600]`) and Detail pacing (`interval_min_seconds` in `[0.1, 60]`, `interval_max_seconds` in `[0.1, 60]`, `burst_size` in `[1, 1000]`, `burst_pause_seconds` in `[0, 3600]`) for all five active sources (`jobsdb`, `jobstreet_sg`, `ctgoodjobs`, `offertoday`, `linkedin`), preserving backward compatibility for detail-only `PUT` payloads and providing distinct Polite Listing and Polite Detail presets in both API and the `Collection -> Pacing & Proxy` UI.

#### Scenario: Tuning JobsDB Detail pacing faster while keeping slow JobsDB Listing pacing
- **WHEN** an operator configures JobsDB Listing Pacing to `15–25s / burst 5 / pause 60s` and JobsDB Detail Pacing to `3–5s / burst 10 / pause 30s` and saves in `Collection -> Pacing & Proxy`
- **THEN** subsequent JobsDB listing runs resolve `phase="listing"` and wait `15–25s` (with `60s` pause every 5 pages)
- **AND** newly dispatched JobsDB detail runs freeze `phase="detail"` and wait `3–5s` (with `30s` pause every 10 details) without altering the listing pacing
