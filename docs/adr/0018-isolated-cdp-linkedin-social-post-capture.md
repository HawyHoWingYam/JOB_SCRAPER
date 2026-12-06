# Use an isolated operator-managed CDP browser profile for LinkedIn Social Hiring Posts capture

Status: accepted

Extending ADR 0009, ADR 0013, and ADR 0015, LinkedIn social hiring posts—including real-time LinkedIn Content Search results and personalized Home Feed posts from recruiters and hiring managers—may be captured via the operator's local headed browser over Chrome DevTools Protocol (CDP) using a dedicated, strictly isolated profile (`linkedin-social-browser-profile`) managed through `host_manual_action_helper` and `LiveBrowserRegistry`, while retaining cookieless SERP/Apify discovery (`serper`, `brave`, `apify`) as optional providers.

## Context

Cookieless public search engines (`Serper`, `Brave`, `Apify`) only surface a delayed subset of indexed public `linkedin.com/posts/...` pages and frequently fall back to truncated search snippets when direct unauthenticated LinkedIn fetches encounter HTTP 999 or `/authwall`. Meanwhile, high-value hiring posts from recruiters and hiring managers (carrying direct WhatsApp, DM, or referral calls to action) often appear first or exclusively inside an authenticated LinkedIn Home Feed or LinkedIn Content Search.

At the same time, sharing the existing LinkedIn Jobs guest fallback browser profile (`linkedin-browser-profile`) with an authenticated LinkedIn session would expose the operator's account to high-volume LinkedIn Jobs pagination and break guest HTML assumptions. Furthermore, `backend-api` and `prefect-worker-default` intentionally omit Playwright, whereas `prefect-worker-crawler` (`crawler` work pool) bundles Playwright and `host.docker.internal` routing.

## Decision

1. **Strict Profile Isolation**: Authenticated LinkedIn social post capture MUST use a dedicated `linkedin-social-browser-profile` directory that is never shared with `linkedin-browser-profile` (LinkedIn Jobs) or any default OS Chrome/Edge profile.
2. **Playwright-Free Status Probing**: `backend-api` and `host_manual_action_helper` inspect session readiness over plain CDP HTTP (`/json/version` and `/json/list`), classifying tabs into `browser_closed`, `logged_out`, `checkpoint_required`, `logged_in_ready`, and `open_unverified` without importing Playwright into `backend-api`.
3. **Crawler Work Pool & Single-Tab Fail-Closed Execution**: CDP capture executes exclusively on the `crawler` Prefect work pool (`linkedin-social-capture-flow/linkedin-social-capture`) under a per-profile serialized lock reusing one tab. Any detection of `/login`, `/uas/login`, `/authwall`, `/checkpoint/`, HTTP 429/999, or restriction banners aborts immediately (`paused_auth_required` or `rate_limited`) without retries, credential automation, Voyager API calls, or challenge bypasses.
4. **Conservative Pacing & Optional Low-Frequency Scheduling**: Watchlists, safety pacing limits, and daily run budgets are persisted in `social_capture_configs` and enforced per run in `social_capture_runs`. Scheduling is disabled by default; when enabled, scheduled runs skip cleanly (`skipped_browser_unavailable`) if the local browser is closed.
5. **Preserve Hiring Contact Evidence Alongside Outbound Job Links**: Posts containing official JobsDB, JobStreet SG, or LinkedIn Jobs URLs remain eligible for Lead Inbox extraction so poster/CTA metadata is preserved; `GET /api/leads` cross-references `(source_site, source_job_id)` against the Published Job Corpus and surfaces an `Already in Jobs` indicator on each lead card.

## Consequences

- Operators must open and sign in manually via the `AI & Leads` browser strip before running CDP capture (using a dedicated/secondary account or manual low-frequency cadence is recommended).
- Existing cookieless providers (`serper`, `brave`, `apify`) remain non-breaking and gain native `date_posted` freshness filters (`tbs=qdr:*` / `freshness=p*`).
- `prefect-worker-crawler` (or the host `serve_prefect_flows.py` runner) must be running for Prefect-dispatched CDP capture runs.
