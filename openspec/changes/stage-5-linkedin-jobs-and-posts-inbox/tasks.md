# Tasks

## 1. LinkedIn Jobs Collector (`source_site = "linkedin"`)

- [x] 1.1 Add `python-jobspy` (`speedyapply/JobSpy`) to `backend/pyproject.toml` and register `linkedin` in the centralized source registry (`source_sites.py`, `crawl_modes.py`, `scraper_pacing_settings_service.py`, `job_urls.py`, `source_identity.py` `linkedin:<id>` prefix)
- [x] 1.2 Seed LinkedIn's 35 native `f_F` Job Function codes (`linkedin:it`, `linkedin:eng`, etc.) into `SourceClassification` and implement `backend/app/sources/linkedin/` (request builder with `geoId` HK/SG + `f_F` + `f_TPR` + inline/CSV mutation-logged keyword sweeps per ADR-0011, guest HTML / `JobSpy` parser, `SourceJobAttributes` mapping with `is_primary=False`, and employer `Source Industry Label` capture feeding `Canonical Employer` 2-level industry assignment per ADR-0012)
- [ ] 1.3 Wire `linkedin` to Stage 2's `curl_cffi` + `rotating_request` residential proxy policy with strict HTTP `429`, HTTP `999`, and `200 OK` `/authwall` DOM-marker detection and proxy lease quarantine
- [x] 1.4 Add Prefect crawl flows (`backend/app/workflows/linkedin_flows.py`) and golden-fixture unit tests covering pagination cap (`start=975`), `/authwall` quarantine, `linkedin:<id>` uniqueness, `Source Industry Label` retention, and HK/SG country tagging

## 2. LinkedIn Hiring Posts Lead Inbox (`social_hiring_posts`, `social_hiring_leads` & `social_post_job_evidence`)

- [x] 2.1 Remove dead/sunsetting `google_api_key` and `google_cse_id` fields from `backend/app/config.py`, `docker-compose.yml`, and `.env.example`; add `SERPER_API_KEY`, `BRAVE_SEARCH_API_KEY`, and `APIFY_API_TOKEN` config fields
- [x] 2.2 Create Alembic migration adding `social_hiring_posts` (unique `activity_urn` + `Hiring Contact Evidence` fields: `author_name`, `author_headline`, `author_profile_url`, `post_url`), `social_hiring_leads` (`post_id`, `status`, `confidence`, `application_cta`, extracted role fields, `promoted_job_id`), `social_post_job_evidence` (`ADR-0009`), and runtime setting `auto_promote_high_confidence_leads` (default `false`)
- [x] 2.3 Implement pluggable cookieless `PostDiscoveryProvider` (`SerperBraveSerpProvider` + public `/posts/` JSON-LD fetcher over residential proxy, and `ApifyCookielessPostsProvider`)
- [x] 2.4 Implement the 3-stage `Prefect` + `PydanticAI` lead triage pipeline: (a) fast intent gate discarding `#OpenToWork` noise, (b) outbound JobsDB/JobStreet/LinkedIn job URL router, and (c) multi-vacancy text + poster-image OCR extractor writing `pending_review` rows with structured `Hiring Contact Evidence` (and honoring opt-in `auto_promote_high_confidence_leads` strictly when `confidence >= 0.90` and `Canonical Employer` `employer_kind == "direct"`)
- [x] 2.5 Extend `JobEnrichmentEvidence` with a `social_post` branch reading `social_post_job_evidence`; expose Lead Inbox REST APIs (`GET /api/leads`, `POST /api/leads/{id}/promote` creating `Job Origin = "social_post"` locking ONLY operator-edited fields as `Operator-Authored Job Facts` while keeping untouched AI fields enrichable and syncing Meilisearch, `POST /api/leads/{id}/dismiss`); add end-to-end tests covering noise rejection, multi-role extraction, `Hiring Contact Evidence`, selective fact locking, and opt-in auto-promotion

## Status Note on Task 1.3

- `backend/app/sources/linkedin/request.py` fully implements `rotating_request` proxy routing (`SourceProxyRuntime`), strict HTTP `429` / `999` / `403` and `200 OK` `/authwall` DOM-marker detection (`classify_linkedin_guest_response`), and immediate strike-1 lease quarantine (verified by `backend/tests/test_stage5_linkedin_jobs.py`), using standard `httpx.AsyncClient` rather than `curl_cffi` TLS fingerprint impersonation (see Stage 2 compliance boundary note).

