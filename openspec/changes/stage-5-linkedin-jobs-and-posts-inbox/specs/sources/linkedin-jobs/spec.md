# Cookieless LinkedIn Jobs Collection

## Purpose

Collect structured LinkedIn job listings and details across Hong Kong and Singapore with zero LinkedIn account-ban risk by pairing cookieless guest endpoints / JobSpy with rotating residential proxies, native `f_F` Job Function classifications, and strict authwall detection.

## ADDED Requirements

### Requirement: Cookieless LinkedIn Jobs Ingestion Over Rotating Residential Proxies
LinkedIn Jobs listing and detail collection MUST operate exclusively via unauthenticated public endpoints (`/jobs-guest/jobs/api/seeMoreJobPostings/search` and `/jobs-guest/jobs/api/jobPosting/{id}`, optionally wrapped via `speedyapply/JobSpy`) routed through Stage 2's `curl_cffi` transport and `rotating_request` residential proxy policy with jittered pacing, and MUST NOT require or accept personal LinkedIn `li_at` session cookies.

#### Scenario: Collecting LinkedIn Jobs in Hong Kong and Singapore without an account
- **WHEN** a Prefect crawl runs for `source_site = "linkedin"` targeting `geoId` Hong Kong or Singapore with `f_F = "it"` and `f_TPR = "r604800"`
- **THEN** the collector fetches 25-card guest HTML batches and individual `/jobs-guest/jobs/api/jobPosting/{id}` details using rotating residential proxies
- **AND** persists normalized jobs with `job_id = "linkedin:<numeric_id>"` and `company_id = "linkedin:<company_slug>"` (or deterministic unlinked fallback) without colliding with JobsDB numeric IDs

### Requirement: Authwall, HTTP 999, and HTTP 429 Quarantine Detection
The LinkedIn Jobs parser MUST inspect every HTTP `200`, `429`, and `999` response for expected guest card/detail DOM markers (`base-search-card`, `urn:li:jobPosting:`, `show-more-less-html__markup`) and MUST classify `/authwall` / `/login` HTML redirects or HTTP `999`/`429` responses as access blocks that quarantine the offending proxy lease rather than recording a falsely exhausted empty page.

#### Scenario: Handling a 200 OK `/authwall` redirect on a degraded proxy IP
- **WHEN** a guest search or detail request returns HTTP `200` containing LinkedIn's `/authwall` login wall HTML instead of job markup
- **THEN** the collector detects the missing guest DOM markers, quarantines the proxy lease in `proxy_rotation.py`, and retries the page on a fresh residential IP without terminating the query target as empty

### Requirement: Native 35 `f_F` Job Function Classifications and Keyword/Recency Partitioning
`source_classifications` MUST register LinkedIn's 35 native `f_F` Job Function codes (`linkedin:it`, `linkedin:eng`, `linkedin:fin`, etc.) paired with inline/CSV mutation-logged keyword packs (`ADR-0011`) and `f_TPR` recency windows, projecting LinkedIn `Job function` values with `is_primary=False` and retaining employer `Source Industry Labels` for `Canonical Employer` mapping.

#### Scenario: Partitioning high-volume LinkedIn queries and retaining employer industry labels
- **WHEN** an operator schedules a LinkedIn crawl for `linkedin:it` with approved keywords and `f_TPR=r86400`
- **THEN** each compiled `QueryTarget` retains `linkedin:it`, caps requests safely below `start=975`, stops degraded duplicate cohorts via the `Stalled Query Target` rule, attaches `JobSourceClassificationPath(is_primary=False)`, and retains LinkedIn employer `Source Industry Labels` as provenance for `Canonical Employer` 2-level industry assignment
