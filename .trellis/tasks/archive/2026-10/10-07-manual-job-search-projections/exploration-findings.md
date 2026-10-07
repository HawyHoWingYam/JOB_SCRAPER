# Deferred exploration findings

These findings remain candidates for subsequent autonomous work; they are not
requirements of the completed Manual Job lifecycle change.

## Crawl Tasks pagination after a shrinking result set

`frontend/src/components/scraper/CrawlTasksPage.jsx:493-525` accepts the fetched
page and total without clamping an out-of-range current page. When live task
counts shrink, the page can display an empty page and “Page 3 of 2”. Investigate
a route-aware clamp/refetch that preserves selected task details and filters.

## Whitespace-only Company AI descriptions

`backend/app/api/companies.py:297` considers only NULL and an empty string
missing. `backend/app/services/company_enrichment_run_service.py:31-45` uses
that same predicate for generate_missing, while regenerate_existing requires
a trimmed nonempty description. A whitespace-only description therefore falls
between both processing modes and disagrees with the frontend display. Align
the persisted eligibility and list status predicates with the display contract,
using real PostgreSQL and API-level assertions.

## Company soft deletion and child Job visibility

The database scout raised a possible visibility mismatch for Jobs whose Company
is soft-deleted. Existing product semantics are not sufficiently established
to treat this as a confirmed bug. Read the deletion and restore contracts before
changing queries or cascading visibility.
