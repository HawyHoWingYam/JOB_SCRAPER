---
status: accepted
---

# Use Isolated Crawl Workers Instead of Shared Browser Contexts

Concurrent crawl execution (configurable `1..10` per source and per phase) uses strictly isolated worker runtimes—each browser worker launches its own independent browser process and temporary profile directory (`tasks/<crawl_job_id>-w<n>`), and each HTTP worker owns a dedicated client and cookie jar—rather than sharing one `BrowserContext` across multiple tabs. We made this decision to eliminate cross-worker session, cookie, storage, and fingerprint correlation (and to allow each worker to bind an independent proxy lease when proxies are enabled), accepting higher local memory usage (~250–400 MB per Chromium worker) in exchange for strict session isolation.

## Considered Options

- **Shared `BrowserContext` with N concurrent tabs**: Lower RAM footprint (~1 browser process) and automatic sharing of a single `cf_clearance` cookie, but every concurrent request shares identical cookies, `localStorage`, TLS session, and session tokens, increasing session-level rate-limit and bot-correlation risk.
- **Strictly isolated browser/HTTP workers (chosen)**: Zero shared state across workers, clean per-worker temporary profile lifecycle via `fresh_profile_path` / `delete_owned_profile`, and direct 1:1 pairing with independent proxy leases.

## Consequences

- Crawler Docker containers require sufficient shared memory (`--disable-dev-shm-usage` and enlarged `shm_size`) so up to `10` concurrent Chromium processes do not crash on Docker's default 64 MB `/dev/shm`.
- Every worker must use short-lived per-item database sessions rather than sharing one SQLAlchemy `Session` across a batch loop, and must reliably delete its temporary profile directory on completion, cancellation, or anti-bot halt (except host-managed manual-verification profiles held open for `reuse_open_browser` re-attachment until explicitly closed or completed).
- For `reuse_open_browser` recovery on desktop hosts (e.g., macOS/Windows running `host_manual_action_helper.py`), the Host Helper must support launching, tracking, readiness-checking, and closing up to `N` isolated host browser windows on distinct CDP ports (`tasks/<crawl_job_id>-w1..wN`) so JobsDB and other browser sources can realize full `1..10` isolated concurrency even when container-headless runs require desktop browser recovery.
- Under direct (non-proxied) networking, isolated workers still share the host's single outbound public IP, so IP-level rate limits still apply even though session-level correlation is eliminated.
