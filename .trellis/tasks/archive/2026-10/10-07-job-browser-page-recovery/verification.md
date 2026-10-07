# Verification

Baseline `c16a9612`. Root owns implementation/final checks; independent scouts
are read-only. Linked issue #98 remains open until explicit user manual-QA verdict.

## Causal regression and component boundaries

The first focused component test used the actual shared JSON client with a
controlled fetch boundary. Before the production change, the empty page was
committed and only two search calls occurred; the test failed because the third,
corrective read never started (1 failed/30 skipped, 2.15s). Minimal request-owner
recovery then passed the same regression (1 passed/30 skipped, 1.09s).

Existing `JobBrowser.test.jsx` now passes **41 tests in 3.77s**. Eleven new cases
cover deferred empty-page correction, all three applied retrieval modes and
scope/CSV preservation, repeated page 4 → 3 → 2 descent, genuine zero with no
additional read, unavailable/changed-result errors retaining rows, late success
and rejection on a real supported route change, unmount and shared deadline.
Unapplied mode/text drafts and independent facets are retained; loading/export
remain owned until final settlement. Search buttons are disabled during loading;
cancellation assertions use reachable route replacement and unmount instead of
pretending a disabled button starts another search.

## Actual PostgreSQL/public HTTP

Existing guarded `test_manual_job_search_lifecycle.py`: **21 passed in 7.47s**,
with `JOB_INTELLIGENCE_TEST_DATABASE_URL` pointing only to owned
`job_page_lifecycle_test` and actual Redis behind UUID-prefixed test keys.
The added public HTTP test observes three Jobs on page 2/size 2, soft-deletes two,
verifies the same old page is empty with total 1/page count 1, reads the survivor
on page 1 and checks actual CSV, then soft-deletes it and verifies true zero.
The older lower-query out-of-range test uses SQLite; it is not substituted for
this actual PostgreSQL/public endpoint boundary. Production queries are unchanged.

## Actual database/API/browser

Extended the existing collected harness; no duplicate server. It uses an empty
guarded `job_page_browser_test`, production intake/source projection, public
search/facets/export, real Redis worker and offline existing MiniLM model copy.
Test-only cohort controls simulate removals through soft deletion in that owned
DB. The browser delays delivery of a real corrective response via `route.fetch`,
without fabricating rows/totals. Existing ranked repair/model/CSV flow also runs.

`VITE_PROXY_TARGET=http://127.0.0.1:8011 npm exec -- playwright test
e2e/collectedJobWorkflow.spec.js`: **3 passed in 12.2s**. At 1366px and 760px:
49 → 25 results recover page 3 → 2, 25 → 1 recovers page 2 → 1, page loading
and export stay truthful, drafts/facets are unchanged, CSV contains exactly the
25 survivors and excludes removed Jobs, and zero shows the real empty state.
Existing collected repair, semantic/hybrid ranking and CSV remain correct.
Browser page errors: none. Screenshots:
`/tmp/job-scraper-page-recovered-1366.png`,
`/tmp/job-scraper-page-recovered-760.png`.

## Quality gates and independent review

Frontend full suite: **330 passed across 37 files in 10.87s**.
Frontend lint, production build (**3.18s**), backend Ruff for both changed test
files, and `git diff --check` pass. This frontend is JavaScript; no separate
TypeScript compiler gate applies. Official full backend command is `pytest tests
-q`; it runs against the owned lifecycle DB and actual UUID-scoped Redis.
Full backend: **760 passed, 6 skipped in 87.12s**, using the guarded owned DB
and actual Redis. Existing warnings are deprecation notices; no new warning
suppression was introduced. Independent Standards/Spec reviews both completed
with **0 findings**; see their separate task reports.

## Runtime loading and cleanup

Only frontend was restarted. Host/container JobBrowser SHA-256 matches, Vite
serves the recovery code, frontend and API health are healthy. All eleven other
Compose runtime owners retain container ID/image/start time, including backend,
model services, PostgreSQL/Redis and bootstrap. See runtime-verification.json.
Post-rollout `liveLoading.spec.js` directly targets the loaded frontend at
`http://127.0.0.1:3000`: **2 passed in 16.7s** (1366px/760px), actual read-only
Dashboard/Browser/details/Companies/Scheduler/Crawl/AI/Add Job/Settings navigation,
no browser errors. Root also inspected the narrow recovery screenshot. Shared jobsdb OID
before setup: **16384**. Owned canary outbox is drained (0 unpublished); its
UUID lifecycle/projection groups have pending 0/lag 0. Exact canary prefix:
`manual-browser-test:0d7b63df-8e1d-48fb-b007-99c5d3dc14bf:`.
Canary exited gracefully with **exit 0**, after 0 unpublished outbox rows and
0 pending/lag in its worker groups. Both owned databases had **0 connections**
before guarded DROP and are absent. Canary container and exact owned cache copy
are removed; its UUID Redis keys and lifecycle-test keys are **0**. No wildcard
Redis deletion occurred; shared jobsdb remains OID **16384**. See
cleanup-verification.json. The original model services/caches were retained.

## Limits and ongoing goal

Offset pagination is not a frozen snapshot. Strict page descent terminates
correction; inconsistent nonzero empty reads produce a reviewable error instead
of claiming no results. Real browser shrink tests use lexical public search;
component tests cover generic semantic/hybrid consumption and the existing
browser verifies actual ranked repair/CSV. No schema/migration/security change.
This child delivery does not complete the parent UI/UX program or broad goal.

Local work commit: `ee3474f4`. Only this child is archived; parent program
and ten unrelated tasks remain active. Session **85** records final evidence
and the unfinished parent/broad goal in the developer journal.
