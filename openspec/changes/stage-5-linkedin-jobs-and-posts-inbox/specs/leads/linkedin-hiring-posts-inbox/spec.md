# LinkedIn Hiring Posts Lead Inbox

## Purpose

Discover, deduplicate, filter, and extract unstructured LinkedIn hiring feed posts into an isolated Lead Inbox with structured Hiring Contact Evidence, promoting vetted leads under a dedicated `social_post` Job Origin (`social_post_job_evidence`) while keeping noisy social chatter cleanly separated from the Published Job Corpus.

## ADDED Requirements

### Requirement: Cookieless Post Discovery Without Sunsetting Google CSE or Logged-In Voyager
LinkedIn hiring post discovery MUST use pluggable cookieless providers (`Serper.dev` / `Brave Search API` with public `/posts/` JSON-LD hydration over residential proxies, or cookieless Apify / Bright Data Actors), MUST remove dead `google_cse_id` / `google_api_key` config, and MUST forbid automated logged-in Voyager GraphQL scraping.

#### Scenario: Discovering recent Hong Kong and Singapore hiring posts safely
- **WHEN** the scheduled Prefect hiring-posts discovery flow executes configured watchlists (e.g., `"hiring" AND ("Hong Kong" OR "Singapore") AND "Python"`)
- **THEN** discovered post URLs are normalized and deduplicated by `urn:li:activity:<id>` into `social_hiring_posts` with zero LinkedIn account login and zero Google CSE calls

### Requirement: Fast Intent Filtering and Outbound Job URL Routing
Every newly ingested `social_hiring_posts` record MUST pass through a fast `PydanticAI` intent classifier that discards `#OpenToWork` candidate posts and non-hiring chatter, and an outbound URL detector that routes embedded `jobsdb.com`, `jobstreet.com`, or `linkedin.com/jobs/view/` links to structured detail ingestion.

#### Scenario: Discarding candidate chatter and routing embedded job URLs
- **WHEN** a post says `"#OpenToWork looking for backend roles"` while another shares a direct `hk.jobsdb.com/job/12345` link
- **THEN** the `#OpenToWork` post is marked `dismissed_non_hiring` with zero leads created
- **AND** the embedded JobsDB URL is queued for structured detail ingestion rather than duplicated as an unstructured lead

### Requirement: Multi-Vacancy Extraction and Structured Hiring Contact Evidence
Retained hiring posts MUST be processed by a `PydanticAI` text and optional poster-image OCR extractor emitting `0..N` `pending_review` rows in `social_hiring_leads` with structured `Hiring Contact Evidence` (`author_name`, `author_headline`, `author_profile_url`, `post_url`, `application_cta`) without inserting directly into `jobs`.

#### Scenario: Extracting multiple vacancies with poster contact evidence
- **WHEN** a hiring manager posts 3 open Hong Kong roles with an attached JD image and `"DM me or email cv@acme.hk"`
- **THEN** the extractor persists 3 distinct `pending_review` rows in `social_hiring_leads` retaining `author_name`, `author_headline`, `author_profile_url`, `post_url`, and `application_cta` without inserting directly into `jobs`

### Requirement: Dedicated `social_post` Job Origin and Selective Fact Locking
Promoted leads MUST enter `jobs` under dedicated third `Job Origin = "social_post"` backed by `social_post_job_evidence` (extending `JobEnrichmentEvidence`) rather than `ManualJobIntake`; ONLY operator-edited fields MUST lock as `Operator-Authored Job Facts` while untouched AI fields remain enrichable and `Hiring Contact Evidence` stays visible.

#### Scenario: Promoting a lead after editing only the job title
- **WHEN** an operator edits the extracted title on a `pending_review` lead and invokes `POST /api/leads/{id}/promote`
- **THEN** the system creates a `Job` with `Job Origin = "social_post"` and `social_post_job_evidence`, locks only the operator-edited title as authoritative, keeps untouched AI-extracted description/salary/skills eligible for normal AI enrichment, preserves `Hiring Contact Evidence`, and indexes the job in Meilisearch

### Requirement: Inbox-First Triage with Optional High-Confidence Direct-Employer Auto-Promote
Extracted leads MUST default to `pending_review` in the `Hiring Leads` Inbox for 1-click promote/dismiss via REST API, while an optional runtime setting (`auto_promote_high_confidence_leads`, default `false`) MAY auto-promote leads only when `confidence >= 0.90` and the matched `Canonical Employer` has `employer_kind = "direct"`.

#### Scenario: Respecting default inbox review versus opt-in high-confidence auto-promotion
- **WHEN** a `0.94`-confidence lead from a `direct` employer and a `0.95`-confidence lead from an `agency` arrive with `auto_promote_high_confidence_leads = true`
- **THEN** only the `direct`-employer lead auto-promotes to `Job Origin = "social_post"` while the `agency` lead remains `pending_review` in the `Hiring Leads` Inbox
- **AND** when `auto_promote_high_confidence_leads = false` (default), both leads wait in `pending_review` for 1-click operator review
