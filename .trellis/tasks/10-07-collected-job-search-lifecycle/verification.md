# Verification

## Regression evidence

- Before repository integration, all three Source direct-creation cases failed
  because no durable description reconstruction event existed.
- Before repair integration, real JobsDB repaired Description committed while the
  previous `JobEmbedding` remained present.
- New lifecycle suite passed 27 cases before the final real-ingest integration
  case was added. Final focused lifecycle/Source/DB-isolation suite: 68 passed in
  17.80s. Real ingest retains metadata and both events encode the current text once.

## Quality gate

- Backend complete suite: 676 passed, 6 skipped in 67.78s; final added ingest case
  and formatting validated in the 68-case focused rerun. Six external-integration
  skips remain environment dependent.
- Frontend complete suite: 284 passed across 36 files in 12.87s.
- Changed Python Ruff, frontend ESLint, production build and `git diff --check`
  passed. No new type checker configuration applies to this Python/JavaScript task.
- PostgreSQL state is isolated in owned `collected_lifecycle_test`; real Redis
  streams use UUID prefixes. The shared `jobsdb` is never reset or dropped.

## Browser / real model

- `VITE_PROXY_TARGET=http://127.0.0.1:8013 npx playwright test
  e2e/collectedJobWorkflow.spec.js`: 1 passed in 6.8s.
- Isolated canary runs production repository, JobsDB repair, outbox publisher,
  embedding worker, detail/search/export APIs and cached all-MiniLM-L6-v2 model.
  It requires an empty `collected_browser_test` and uses owned Redis prefixes.
- Assertions cover initial vector, repaired current vector/detail/Source URL,
  semantic + hybrid UI results and downloaded CSV, then blank Description absent
  from semantic results and exported CSV. No browser console errors occurred.
- Root inspected `/tmp/job-scraper-collected-ranked-results.png`; cleared state
  is captured in `/tmp/job-scraper-collected-workflow.png`.
- Initial canary startup failed due to cache copy placement; the test-owned browser
  database was recreated after the cache was copied correctly. A first browser
  assertion used a cleared draft; it was corrected to apply the intended Source
  and text query for every mode. Final run uses real routes without interception.

## Independent review / local rollout

- Independent Standards review: no actionable violations.
- Independent Spec review: the unused generic `JobRepository.update_job` could
  bypass projection ownership. Root reproduced DB access before rejection, retired
  that entry point, preserved explicit legacy-attribute errors, and added regression.
- Post-review complete backend suite: 677 passed, 6 skipped in 45.10s. Ruff and
  diff whitespace checks passed after the fix. No unresolved review findings.
- Rebuilt/recreated ingest and embedding worker images and restarted backend API.
  SHA-256 checks prove running repository/projection/event files match workspace.
  Backend/frontend and dependent API health checks are healthy; model loaded from
  retained cache. Production desktop/narrow navigation: 2 passed in 14.0s.
- Compose `start` unexpectedly restarted bootstrap; it rejected the non-empty
  shared database before DDL. Corrected rollout with `up -d --no-deps` and verified
  services. No shared schema reset/drop or bootstrap DDL occurred.
- Canary shutdown completed gracefully (including owned Redis cleanup), container
  removed, both owned test databases dropped after asserting zero sessions, and
  temporary cache copy removed. No remaining task-owned running resources.
