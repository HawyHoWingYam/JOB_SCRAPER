# Design: Stage 5 — LinkedIn Jobs Collector & LinkedIn Hiring Posts Lead Inbox

## Context

LinkedIn splits hiring signals across two incompatible surfaces: structured `/jobs-guest/` listings and unstructured social feed `/posts/`. Stages 1–4 provide all foundational pieces needed to support both safely: Alembic migrations, Meilisearch bilingual search, `curl_cffi` + rotating residential proxies, widened multi-source constraints + `source_identity.py` prefixing, `LiteLLM` + `PydanticAI` structured extraction, and `Prefect` scheduled flows.

## Goals / Non-Goals

**Goals:**
- Ingest LinkedIn Jobs (HK & SG) with 0% account-ban risk via cookieless guest endpoints / `speedyapply/JobSpy` (~4.8k★) over rotating residential proxies.
- Capture hidden hiring opportunities from LinkedIn feed posts without polluting `jobs` or risking personal accounts.
- Maintain strict adherence to `CONTEXT.md` invariants (`SourceClassification` purity and `Job Origin` isolation).

**Non-Goals:**
- Automated login (`li_at`), browser cookie hijacking, Voyager GraphQL feed scraping, or automated outreach/applying on LinkedIn.
- Using deprecated Google Custom Search JSON API.

## Decisions

1. **Architecture Separation Between Surface A and Surface B**:

```text
  SURFACE A: LINKEDIN JOBS (Structured)        SURFACE B: LINKEDIN POSTS (Unstructured)
  =====================================        ========================================
  [Guest API / JobSpy + curl_cffi +            [Serper/Brave SERP or Apify Cookieless
   Rotating Residential Proxy]                  LinkedIn Posts Actor]
               |                                             |
               v (35 f_F codes + Keyword Pack)               v (dedup urn:li:activity)
  [CrawlJobListing -> Detail Parser]           [social_hiring_posts]
               |                                             |
               v (linkedin:<id>)                             +-> Fast Intent Gate (drop #OpenToWork)
  [jobs + companies + SourceJobAttributes]                   +-> Outbound Job URL -> Surface A/SEEK
               |                                             v
               +---> [Meilisearch Sync]        [PydanticAI Multi-Role Text + Vision Extractor]
                                                             |
                                                             v
                                               [social_hiring_leads (Lead Inbox)]
                                                             | (1-click Promote or opt-in >=0.90 direct)
                                                             v
                                               [Job Origin="social_post" + social_post_job_evidence -> jobs]
```

2. **Hybrid `JobSpy` + Native Guest Strategy for LinkedIn Jobs**:
   - Wrap `speedyapply/JobSpy` (`site_name=["linkedin"]`, `linkedin_fetch_description=True`) or call `/jobs-guest/` directly via Stage 2's `curl_cffi` + `ProxySelectionPolicy` so every request honors this repo's `ListingRequestBudget`, `f_F` taxonomy snapshots, `429`/`999`/`/authwall` quarantine hooks, `country_code` (`HK` / `SG`), and employer `Source Industry Label` capture feeding `Canonical Employer` 2-level industry classification (`ADR-0012`).
   - Using `JobSpy` also creates a clean extension seam if the operator later enables `indeed` or `glassdoor` for HK/SG.
3. **Dedicated 3rd `Job Origin = "social_post"`, `Hiring Contact Evidence` & Inbox-First Policy (`ADR-0009`, `ADR-0013`)**:
   - Promoted leads NEVER route through `ManualJobIntake` (`manual`); instead they create a `Job` under dedicated `Job Origin = "social_post"` backed by `social_post_job_evidence` (extending `JobEnrichmentEvidence` with a `social_post` branch).
   - Only fields explicitly modified by the operator during Lead Inbox review are stamped as `Operator-Authored Job Facts`; untouched AI-extracted fields remain eligible for downstream `AIEnrichmentService` skill and attribute projection.
   - `social_hiring_posts` and `social_post_job_evidence` preserve structured `Hiring Contact Evidence` (`author_name`, `author_headline`, `author_profile_url`, `post_url`, `application_cta`), surfaced on promoted job details in `Jobs`.
   - All extracted leads default to `pending_review` in the `Hiring Leads` Inbox; an optional runtime setting (`auto_promote_high_confidence_leads`, default `false`) auto-promotes leads ONLY when `confidence >= 0.90` AND the matched `Canonical Employer` has `employer_kind == "direct"`.

## Risks / Trade-offs

- **Risk**: LinkedIn frequently obfuscates CSS class names on `/jobs-guest/` HTML cards.
  - *Mitigation*: Isolate DOM selectors in `backend/app/sources/linkedin/parsers.py` with golden HTML fixture tests and optional `Scrapling` adaptive selector fallback + `JobSpy` upstream updates.
- **Risk**: SERP discovery (`site:linkedin.com/posts`) has 4–48h indexing lag and misses members-only posts.
  - *Mitigation*: Support a pluggable `PostDiscoveryProvider` interface so the operator can start cheaply with `Serper.dev` / `Brave Search API` and flip an env var to a cookieless Apify / Bright Data Actor whenever lower latency or fuller coverage is desired.
