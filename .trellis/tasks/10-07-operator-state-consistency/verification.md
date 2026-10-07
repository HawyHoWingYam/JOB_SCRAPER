# Verification

Baseline: `331140b4`.

| Gate | Final result |
| --- | --- |
| Backend full suite | 640 passed, 6 skipped; 26.61s |
| Frontend full suite | 272 passed in 36 files |
| Frontend eslint / production build | Passed; build 1.60s |
| Changed Python Ruff / whitespace check | Passed |
| Company real API/PostgreSQL browser canary | 1 passed; 5.4s |
| Crawl browser workflows | 7 passed; 17.5s |

## Demonstrated regressions and coverage

- Company Pending list failed for spaces, tabs/newlines, NBSP, Unicode spaces,
  and BOM before the shared predicate; NULL/empty baseline already passed.
- Company details failed for three whitespace cases before using the same
  usable-description check for fallback text.
- Company HTTP/PG tests exercise list/detail, frozen Generate and Regenerate
  items, real background execution, saved descriptions/timestamps, no-target
  results, deleted exclusion, legacy batch skip, and failed-output preservation.
  Only external LLM/profile readiness boundaries are replaced.
- Independent standards review found default Python split/strip widening the
  whitespace set. HTTP tests reproduced two failures (U+0085/U+001C), then passed
  with shared-set output folding and blank checks after Markdown removal.
- Crawl shrink test failed to reach Page 2 of 2 before recovery was added.
  Component tests cover zero totals, canonical hash/history, late old response,
  synchronous scope invalidation before effect cleanup, leaving the page, and
  retained latest task/audit navigation. The synchronous-abort test failed
  before invalidation was added.
- Independent spec review identified the pre-effect scope race above. A narrow
  follow-up review also suggested synchronously updating retained route context.
  That additional hardening is implemented and covered in component/browser
  same-turn navigation tests. Removing those ref writes in a differential
  experiment also passed, so that timing concern is not claimed as a reproduced
  bug. The final implementation explicitly preserves the invariant.

## Isolation and runtime

- Destructive fixtures parse URLs and require `_test` before opening an engine
  or issuing DDL. Existing Company persistence tests now use PostgreSQL and no
  SQLite UUID compiler shim. The test safety inventory includes both suites.
- Company browser API refuses non-`_test`/nonempty databases. It runs production
  routes, sessions, and background services with a deterministic LLM; no external
  provider/search requests. Crawl browser fixtures intercept all API requests.
- Stopped the temporary API and dropped only the three databases created by this
  task. No shared application schema or stored description rewrite was needed.
- Restarted local backend-api to load final code. Read-only live HTTP returned
  Pending=777, Ready=3460, All=4237, with an exact complete partition.
- Screenshots: `/tmp/job-scraper-company-description-workflow.png` and
  `/tmp/job-scraper-crawl-pagination-{1366,760}.png`.

Final shared-app read-only desktop/narrow navigation: 2 passed, 12.9s. Backend
reports healthy after refresh; PostgreSQL/Redis and other application services
remain running. Total browser evidence is 8 isolated flows plus 2 live reads.
