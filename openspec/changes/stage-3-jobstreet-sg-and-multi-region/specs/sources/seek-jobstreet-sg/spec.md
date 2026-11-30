# Shared SEEK Platform Adapter and JobStreet Singapore Source

## Purpose

Enable full listing and detail job collection from JobStreet Singapore (`sg.jobstreet.com`) by parameterizing SEEK APAC's unified v5 search API and Redux detail parser into a shared adapter reused across JobsDB HK and JobStreet SG.

## ADDED Requirements

### Requirement: Parameterized SEEK APAC Site Configuration (`jobsdb` and `jobstreet_sg`)
The SEEK scraping and parsing modules MUST be parameterized by an immutable `SeekSiteConfig` (`source_site`, `base_url`, `site_key`, `locale`, `accept_language`, `adapter_key`, `profile_dir`) supporting both `jobsdb` (`https://hk.jobsdb.com`, `HK-Main`, `en-HK`) and `jobstreet_sg` (`https://sg.jobstreet.com`, `SG-Main`, `en-SG`) without duplicating listing pagination, Redux JSON extraction, or attribute projection code.

#### Scenario: Building and parsing a JobStreet Singapore listing and detail request
- **WHEN** the SEEK adapter executes a listing query and detail fetch for `jobstreet_sg` classification `6281`
- **THEN** it requests `https://sg.jobstreet.com/api/jobsearch/v5/search` with `siteKey=SG-Main`, `sourcesystem=houston`, and `locale=en-SG`
- **AND** parses detail HTML from `https://sg.jobstreet.com/job/{id}` via `window.SEEK_REDUX_DATA`, emitting `Provenance(source_site="jobstreet_sg")` and `jobstreet_sg:<classification_id>` paths

### Requirement: Isolated Profiles and JobStreet Cloudflare Block Markers
`jobstreet_sg` MUST use its own isolated browser/session profile directory separate from `jobsdb`, MUST register `"you are unable to access jobstreet.com"` under `source_blocked` in `access_block.py`, and MUST integrate with Stage 2's `StealthHttpTransport` and `sticky_session` proxy policy.

#### Scenario: Concurrent JobsDB HK and JobStreet SG runs
- **WHEN** a `jobsdb` crawl and a `jobstreet_sg` crawl execute concurrently or recover from a Cloudflare challenge
- **THEN** they use separate profile directories and separate `cf_clearance` session bundles without profile lock contention or origin mismatch errors
- **AND** a Cloudflare block page mentioning `jobstreet.com` classifies accurately as `source_blocked`
