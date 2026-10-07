# Verification

Baseline: `7b75d8e3`. Root implementation; no backend production/schema change.

## Regression and complete gates

- Red: stored absent JobsDB remained in preview scope but had no Selected filters
  region or removal action. Initial public component regression failed before
  implementation; it passed after the summary/exact-removal change.
- Six added component regressions cover absent supported Origin, unknown Origin
  rejected by API, mixed current/missing IDs and search, Manual-only hidden
  classification controls, exact removal/dates/limit/payload preservation,
  metadata loading/failure/retry, and clearing a prior all-pending acknowledgement.
- Independent Spec review also found cross-Origin retained IDs used scoped label
  lookup. A new Manual-only/known JobsDB-label regression failed first; complete
  hierarchy label lookup fixes it while selectors retain cascade filtering.
- Initial focused console: **30 passed**, 8.42s. Final full frontend:
  **308 passed**, **37 files**, 20.85s. Final ESLint, production build (7.32s) and
  whitespace checks passed. Independent focused fix review confirms resolution.
  Logs: `/tmp/ai-filter-focused.log`, `/tmp/ai-filter-frontend-full.log`,
  `/tmp/ai-filter-lint.log`, `/tmp/ai-filter-build.log`.
  Final logs: `/tmp/ai-filter-frontend-final.log`, `/tmp/ai-filter-lint-final.log`,
  `/tmp/ai-filter-build-final.log`; red fix log `/tmp/ai-filter-label-red.log`.
- Relevant real PostgreSQL public HTTP/queue regressions: **20 passed**, 23.60s,
  using `test_ai_origin_filter_options.py` and `test_enrichment_queue_snapshot.py`.
  Log: `/tmp/ai-filter-backend-http.log`. The unchanged full backend was already
  verified 727 passed/6 skipped in the immediately preceding Origin task.

## Real worker/browser

`aiFilterSelectionWorkflow.spec.js`: **1 passed**, 14.9s. Reuses the existing Source
AI canary with guarded owned PostgreSQL, UUID Redis, actual enrichment/embedding
workers and cached real model. Only external extraction is controlled.

- Persisted missing qualified classification/subclassification keeps preview0.
  Both are visible/removable, with wrapping checked at1366px and760px.
- Removing a parent condition retains the explicit child and preview0. Removing
  that child makes the original JobsDB scope preview1 and launchable.
- Submitted wire retains exactly JobsDB, empty classification arrays, limit17
  and false acknowledgement. Run membership is the single seeded Job.
- Actual worker completes one extraction, publishes current Summary/Skills/
  Related Jobs snapshot and exactly one success event.
- After completion options are empty. Reload retains visible/removable JobsDB,
  missing-choice feedback and scoped preview0; no global acknowledgement appears.
- Removing the final Origin clears scope, requires unchecked acknowledgement,
  disables launch and emits no unsolicited unscoped preview after the debounce.
- No browser page errors. Root inspected screenshots; a separate read-only live
  narrow capture scrolls the summary into view for direct layout inspection.

Screenshots: `/tmp/job-scraper-ai-filter-retained-1366.png`,
`/tmp/job-scraper-ai-filter-retained-760.png`,
`/tmp/job-scraper-ai-filter-completed-760.png`,
`/tmp/job-scraper-ai-filter-live-summary-760.png`.

## Reviews, rollout and cleanup

- Standards review: no findings. Spec review: one complete-hierarchy label issue,
  reproduced and fixed by root; fresh focused reviewer confirms resolution with
  no selector/payload/Manual hiding regression. See `reviews.md`.
- Restarted source-mounted frontend only. JSX/CSS SHA-256 hashes match root;
  frontend and API are healthy. See `runtime-verification.json`.
- Final read-only live desktop/narrow navigation: **2 passed**, 15.8s.
  Log: `/tmp/ai-filter-live-browser.log`. An additional real live narrow browser
  read confirms Manual-only retained cross-Origin IDs use current full labels,
  classification controls remain hidden and scoped preview stays0. Root inspected
  `/tmp/job-scraper-ai-filter-live-known-labels-760.png` after final label fix.
  The earlier canary worker flow preceded this label-only correction; final
  frontend gates and this real HTTP/UI check validate the corrected projection.
- Gracefully drained/stopped/removed `ai-filter-selection-canary`; exact UUID
  Redis prefix has zero keys. Dropped only `ai_filter_selection_lifecycle_test`
  and `ai_filter_selection_browser_test` after zero active connections and
  parsed-name guards. Shared jobsdb OID16384 preserved. Removed only
  `/tmp/ai-filter-selection-model-cache`. See `cleanup-verification.json`.
- No backend production/schema/security change, paid AI or Source crawl. Commit
  references are retained in archived task metadata and the developer journal.
  The standing autonomous exploratory goal remains active.
