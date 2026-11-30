# Scrapling Stealth Transport and Autonomous JobsDB Crawling

## Purpose

Eliminate Cloudflare TLS and CDP bot-detection failures on JobsDB listing and detail crawling by unifying `curl_cffi` browser impersonation and Patchright/Camoufox stealth challenge solving through Scrapling v0.4 inside autonomous crawler containers.

## ADDED Requirements

### Requirement: Browser-Impersonated HTTP Transport (`curl_cffi` / Scrapling Fetcher)
All public HTTP listing and detail fetches for JobsDB and CTGoodJobs MUST use `curl_cffi` (directly or via Scrapling `AsyncFetcher`) with realistic Chrome or Safari TLS JA3/JA4 and HTTP/2 impersonation profiles, replacing bare `httpx` clients and truncated User-Agents, and `anti_detection.py` MUST NOT emit `sec-ch-ua` headers for Safari or Firefox profiles.

#### Scenario: Fetching JobsDB listing pages without opening a browser
- **WHEN** `CategoryListScraper` requests `https://hk.jobsdb.com/api/jobsearch/v5/search` during a normal listing run
- **THEN** the request uses a browser-impersonated `curl_cffi` TLS/HTTP2 session with coherent modern headers (`User-Agent`, `Accept-Language`, and matching `Sec-CH-UA*` only for Chromium profiles)
- **AND** returns structured JSON without triggering TLS-fingerprint-based Cloudflare `403` blocks

### Requirement: Container-Native Stealth Challenge Solving and `cf_clearance` Cookie Bridge
When a listing or detail HTTP request encounters Cloudflare `waf_challenge` or `access_denied`, the crawler runtime MUST escalate to a Scrapling v0.4 `AsyncStealthySession` (`patchright` / `camoufox`) to harvest a `cf_clearance` cookie and matching User-Agent, then resume `curl_cffi` requests with that session bundle before escalating to manual action.

#### Scenario: Auto-recovering a JobsDB Cloudflare challenge inside Docker
- **WHEN** a JobsDB listing or detail fetch returns `cf-mitigated: challenge` or a Turnstile HTML interstitial inside the headless crawler container
- **THEN** the transport invokes `AsyncStealthySession` using the same sticky exit IP to solve the closed-shadow-root challenge without `Runtime.enable` leaks, extracts `cf_clearance` + `User-Agent`, and retries the failed page via `curl_cffi`
- **AND** only transitions the task to `manual_action_required` if automated stealth solving exhausts bounded retries or encounters an explicit hard `source_blocked` page

### Requirement: Granular Access-Block Classification and Demoted Host Helper Fallback
`backend/app/scraper/access_block.py` MUST distinguish `waf_challenge`, `ip_blocked` (`429` / rate-limit markers), `source_blocked` (`"sorry, you have been blocked"` / `"you are unable to access jobsdb.com"`), and `access_denied` (bare `403`), and `host_manual_action_helper.py` MUST remain an optional fallback rather than a prerequisite for ordinary JobsDB runs.

#### Scenario: Classifying a Cloudflare block page versus HTTP 429 rate limit
- **WHEN** a JobsDB response returns HTTP `403` containing `"You are unable to access jobsdb.com"`
- **THEN** `classify_public_access_evidence` classifies the event as `source_blocked` rather than `ip_blocked`
- **AND** normal headless JobsDB detail and listing runs proceed without requiring a running host desktop helper daemon
