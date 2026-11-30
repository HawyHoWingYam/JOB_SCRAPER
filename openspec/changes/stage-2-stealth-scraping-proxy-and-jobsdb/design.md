# Design: Stage 2 — Scrapling Stealth Transport, Source-Aware Proxy Policy & Autonomous JobsDB Recovery

## Context

In the current codebase, `CategoryListScraper` (`httpx`) and `JobsDBBrowserDetailScraper` (vanilla `playwright==1.58.0`) routinely fail Cloudflare's TLS JA3/JA4, HTTP/2, and CDP `Runtime.enable` checks. Meanwhile, `proxy_rotation.py` is hardcoded exclusively for CTGoodJobs, and `crawl_job_runtime.py` (2,217 LOC) + `crawl_task_snapshot_service.py` (1,518 LOC) are difficult to evolve safely.

## Goals / Non-Goals

**Goals:**
- Make JobsDB listing and detail scraping succeed autonomously inside Docker (`backend/Dockerfile.crawler`) using `D4Vinci/Scrapling` v0.4 (`curl_cffi` + `patchright`/`camoufox` `StealthySession`).
- Establish the reusable hybrid **HTTP-first -> Stealth Cookie Bridge -> Sticky Proxy** pattern needed by both Stage 3 (JobStreet SG) and Stage 5 (LinkedIn Guest).
- Generalize `proxy_rotation.py` into a source-aware policy preventing mismatched proxy usage (no rotating IPs inside `cf_clearance` sessions or authenticated OfferToday crawls; no datacenter IPs on Cloudflare/LinkedIn).
- Modularize `crawl_job_runtime.py` and `crawl_task_snapshot_service.py`.

**Non-Goals:**
- Adding JobStreet SG or LinkedIn source adapters (Stages 3 and 5).
- Migrating task execution from local subprocesses to Prefect (Stage 4).

## Decisions

1. **Two-Tier Hybrid Transport Architecture**:

```text
  [Crawler Request (Listing or Detail)]
                |
                v
  +-----------------------------------------+
  | Tier 1: curl_cffi / Scrapling Fetcher   | <-- Chrome JA3/JA4 + H2 + Sticky IP
  | (Fast HTTP: ~50x lower RAM than Chrome) |     + cached cf_clearance cookie
  +--------------------+--------------------+
                       |
        +--------------+--------------+
        | 200 OK JSON/HTML            | 403 / cf-mitigated / interstitial
        v                             v
  [Parse & Emit]          +-----------------------------------------+
                          | Tier 2: Scrapling AsyncStealthySession  |
                          | (Patchright / Camoufox + SAME Sticky IP)|
                          +--------------------+--------------------+
                                               |
                               +---------------+---------------+
                               | Solved                        | Exhausted / Hard Block
                               v                               v
                   [Harvest cf_clearance + UA]      [ManualActionRequiredError
                    --> Retry Tier 1 curl_cffi]      (optional host fallback)]
```

2. **Source-Aware Proxy Matrix**:
   - `jobsdb` & `jobstreet_sg`: Default `direct` for light crawls; opt-in `sticky_session` residential proxy (10–30 min TTL via residential gateway session ID syntax) when running large detail batches.
   - `ctgoodjobs` & `linkedin`: `rotating_request` residential proxy (pay-as-you-go ~\$3–\$8/GB; supports static gateway URL with per-request rotation or pool API).
   - `offertoday`: `direct_or_static_only` (rejects rotating pools at config validation time).
3. **Retaining Clean Parts of Uncommitted Worktree**:
   - Keep the improved 4-way classification in `access_block.py` (`waf_challenge`, `ip_blocked`, `source_blocked`, `access_denied`) and `manual_action.py`, plus `JobsDBListingPaginationInconsistentError` and retryable disconnect fixes in `category_scraper.py`.
   - Keep `host_manual_action_helper.py` strictly optional/secondary rather than expanding it further.
4. **Runtime Refactoring Boundaries**:
   - Split `crawl_job_runtime.py` into `listing_executor.py`, `detail_executor.py`, `progress_reporter.py`, and `cancellation_guard.py`.
   - Split `crawl_task_snapshot_service.py` into `snapshot_metrics.py` and `snapshot_presenter.py`.

## Risks / Trade-offs

- **Risk**: Cloudflare periodically updates Turnstile heuristics, occasionally breaking headless Camoufox/Patchright until upstream Scrapling/Patchright releases a patch.
  - *Mitigation*: Pin `scrapling` / `patchright` cleanly in `uv.lock` for quick bumps and retain `manual_action_required` pause semantics (later wired to Prefect `pause_flow_run` in Stage 4) as a clean safety valve.
- **Risk**: Rotating a residential proxy mid-session breaks `cf_clearance` IP binding.
  - *Mitigation*: Pair `SessionBundle(cookies, user_agent, proxy_lease_id)` tightly so any lease rotation invalidates and re-mints cookies atomically.
