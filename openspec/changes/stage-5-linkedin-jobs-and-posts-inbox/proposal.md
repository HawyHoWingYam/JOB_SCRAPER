# Proposal: Stage 5 — LinkedIn Jobs Collector & LinkedIn Hiring Posts Lead Inbox

## Why

LinkedIn holds two distinct, high-value job channels across Hong Kong and Singapore that are currently missing from the corpus:

1. **LinkedIn Jobs (Structured Job Postings)**: Structured vacancies searchable via public cookieless guest endpoints (`/jobs-guest/jobs/api/seeMoreJobPostings/search` and `/jobs-guest/jobs/api/jobPosting/{id}`), also supported by **`speedyapply/JobSpy` (~4.8k★)**. However, single-IP requests hit HTTP `429` after ~10–15 pages, datacenter IPs hit HTTP `999` or `/authwall` (`200 OK` login HTML), guest pagination hard-caps at `start=975` (1,000 jobs), and numeric 10-digit IDs would collide with legacy JobsDB IDs without prefixing.
2. **LinkedIn Hiring Posts (Unstructured Social Feed Posts)**: Hiring managers, founders, and recruiters frequently post roles directly in feed posts (`"We're hiring a Senior Python Engineer in HK — DM me or email..."`) that never appear on job boards. Native LinkedIn content search (`/search/results/content/`) requires logged-in Voyager GraphQL sessions with **extreme account-ban risk**; meanwhile `google_cse_id` in `backend/app/config.py` is dead config for an API **sunsetting on Jan 1, 2027**. Structurally, posts are `1:0` (60–80% `#OpenToWork` noise) or `1:N` (multiple roles per post, poster images, no canonical company ID), so dumping them directly into `jobs` would corrupt `Published Job Corpus` and fail `JobEnrichmentEvidence` (`source_attributes_missing`).

## What Changes

- **Surface A — Cookieless LinkedIn Jobs (`source_site = "linkedin"`)**:
  - Implement a cookieless LinkedIn Jobs collector (wrapping **`speedyapply/JobSpy` (~4.8k★)** / native guest HTML parser over Stage 2's `curl_cffi` + `rotating_request` residential proxy policy) with strict HTTP `429`, HTTP `999`, and `200 OK` `/authwall` detection + proxy quarantine—**zero LinkedIn account login and 0% account-ban risk**.
  - Seed LinkedIn's **35 native `f_F` Job Function codes** (`linkedin:it`, `linkedin:eng`, `linkedin:fin`, etc.) into `SourceClassification`, paired with OfferToday-style `Source Classification Keyword Pack` (supporting both inline UI edits and CSV import/export with mutation logging while keeping frozen `CrawlDispatchPlan`s immutable per `ADR-0011`), `geoId` (`Hong Kong` / `Singapore`), and `f_TPR` recency windows (`24h` / `7d`) to stay well under the 1,000-job pagination wall.
  - Enforce `linkedin:<id>` prefixing in `source_identity.py`, capture LinkedIn native employer `Source Industry Label` to feed `Canonical Employer` 2-level industry classification (`ADR-0012`), and project `Job function` (`is_primary=False`), `Employment type`, and `On-site/Remote/Hybrid` badges into `SourceJobAttributes`.
- **Surface B — LinkedIn Hiring Posts Lead Inbox (`social_hiring_posts`, `social_hiring_leads`, `social_post_job_evidence`)**:
  - Remove dead/sunsetting `google_api_key` / `google_cse_id` fields from `config.py` and `.env.example`.
  - Add pluggable cookieless discovery adapters: **`Serper.dev` / `Brave Search API`** (`site:linkedin.com/posts` recency queries + public `/posts/` JSON-LD fetch via residential proxy) and/or **cookieless Apify / Bright Data LinkedIn Posts Actors** (explicitly forbidding logged-in `li_at` Voyager GraphQL scraping).
  - Add Alembic tables `social_hiring_posts` (deduped by `urn:li:activity:<id>`), `social_hiring_leads` (`0..N` extracted candidate vacancies per post with status `pending_review | promoted | dismissed`), and `social_post_job_evidence` (`ADR-0009`, `ADR-0013`) processed by a Stage 4 Prefect + `PydanticAI` pipeline:
    1. Fast LLM intent gate filtering out `#OpenToWork` and non-hiring chatter;
    2. Outbound job-link detector routing embedded `jobsdb.com` / `jobstreet.com` / `linkedin.com/jobs/view/` URLs to structured scrapers;
    3. Multi-vacancy `PydanticAI` text + vision (poster OCR) extractor preserving structured **`Hiring Contact Evidence`** (`author_name`, `author_headline`, `author_profile_url`, `post_url`, `application_cta`), defaulting leads to `pending_review` in the `Hiring Leads` Inbox for 1-click promotion (plus an optional `auto_promote_high_confidence_leads` setting for `>= 0.90` direct-employer leads), and promoting strictly into dedicated 3rd **`Job Origin = "social_post"`** (`JobEnrichmentEvidence` `social_post` branch) where only operator-edited attributes lock as `Operator-Authored Job Facts`.

## Capabilities

### New Capabilities
- `sources/linkedin-jobs`: Governs cookieless LinkedIn Jobs collection over rotating residential proxies, 35 native `f_F` Job Function classifications + keyword/recency sweeps, `429`/`999`/`/authwall` quarantine, and `linkedin:<id>` identity isolation.
- `leads/linkedin-hiring-posts-inbox`: Governs cookieless LinkedIn hiring-post discovery (SERP / managed cookieless actors), activity URN deduplication, LLM intent filtering, outbound job-link routing, multi-vacancy text/vision extraction, and governed Lead Inbox promotion into `jobs`.

### Modified Capabilities
None (initial capability baseline).

## Impact

- **Affected Code & Infra**: `backend/alembic/versions/` (new tables `social_hiring_posts`, `social_hiring_leads`, `linkedin_keyword_entries`), `backend/pyproject.toml` (add `python-jobspy`), `backend/app/sources/linkedin/` (new), `backend/app/leads/` (new Lead Inbox models/services/API routes), `backend/app/workflows/linkedin_flows.py` (Prefect flows), `backend/app/config.py` & `.env.example` (remove dead `google_cse_id`, add `SERPER_API_KEY` / `BRAVE_SEARCH_API_KEY` / `APIFY_API_TOKEN`), and Stage 6 `AI & Leads` workspace integration.
- **Out of Scope**: Automated login or direct messaging on LinkedIn (`li_at` automation is permanently forbidden by design) and frontend UI redesign (Stage 6).
