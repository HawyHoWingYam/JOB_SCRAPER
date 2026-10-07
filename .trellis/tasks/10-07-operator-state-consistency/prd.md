# Operator State Consistency

## Goal

Keep Company description status and processing eligibility consistent, and
recover Crawl Tasks pagination when the live result population shrinks.
The user authorizes autonomous implementation, testing, and local delivery.

## Confirmed defects

- `backend/app/api/companies.py:297` and
  `backend/app/services/company_enrichment_run_service.py:31-45` disagree with
  the frontend's trim definition of a usable Company AI description.
  Whitespace-only values appear Ready or fall between Generate and Regenerate.
- `frontend/src/components/scraper/CrawlTasksPage.jsx:493-525` accepts an
  out-of-range page response; the API intentionally echoes the requested page.

## Requirements and acceptance

1. NULL, empty text, and text containing only ECMAScript trim whitespace
   (including tabs, line breaks, NBSP, Unicode spaces, and BOM) are Pending.
   Any retained non-whitespace character makes a description Ready. Zero-width
   space remains content, matching the existing UI.
2. Company list Pending/Ready partitions and ordering, Generate Missing and
   Regenerate Existing selection, and execution skip decisions use that same
   contract. Preserve stored descriptions and existing run limits, ordering,
   frozen cohorts, explicit web search, and confirmation semantics.
3. A current Crawl Tasks list response whose requested page exceeds the latest
   final page causes a refetch of that final page, with a minimum page of 1.
   Update the hash without adding a broken page to navigation history. Preserve
   selected task, detail/events view, filters, and valid off-page details.
4. Ignore superseded/aborted list responses; avoid overlapping polling. Show
   actual empty results only after the canonical page settles.
5. Verify Company HTTP list/run/item/generation round trips using guarded real
   PostgreSQL and a deterministic LLM boundary, with no paid provider requests.
   Verify pagination in component and desktop/narrow browser flows, including
   shrinking/zero totals, stale hash pages, detail continuity and route races.
6. Run applicable regressions, lint/build, independent review, update specs,
   commit and archive the deliverable. Keep the broader exploration goal active.

## Scope boundaries

No schema change, database reset, Company deletion policy change, external
provider/profile change, or security work. No automatic command retries.
