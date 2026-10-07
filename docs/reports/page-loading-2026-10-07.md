# Page loading diagnosis and verification — 2026-10-07

The reported multi-page loading stalls were reproduced, repaired, and verified
against the local PostgreSQL/API/frontend stack. No Trellis task was created.

## Confirmed causes and changes

1. Synchronous SQLAlchemy work ran directly inside async API handlers. Under
   concurrent page reads, even `/health` waited behind corpus queries. Pure
   synchronous handlers now use FastAPI's thread pool; mixed retrieval handlers
   offload only lexical database work and retain awaited async retrieval calls.
2. Queue statistics issued six queries with repeated correlated evidence checks.
   A representative old pending-count plan spent about 430 ms of its 453 ms in
   PostgreSQL JIT. Counts now use one aggregate snapshot, unique evidence joins,
   and distinct reservations. The measured new plan executed in about 20 ms and
   did not require JIT. Retained, deleted, Manual evidence freshness, missing
   descriptions, and reservation rules are preserved.
3. Several page reads lacked deadlines. AI timeout display used a promise race
   without cancelling fetch. Dashboard, Jobs/search facets, Job Details, AI,
   Companies, Manual Job lookups, and initial Settings reads now use the shared
   JSON client. Its default 15-second deadline includes JSON body consumption;
   AI console/capabilities use 8 seconds and Related Jobs uses 10 seconds.
4. Superseded/unmounted responses could overwrite current data. Request signals
   and current-request identity/version guards protect state, including React
   StrictMode and Company run-ID changes. Caller cancellation remains separate
   from a useful timeout error; cancelled body reads cannot become null success.
5. Scheduler and Crawl list/detail cancellation polls stacked one-second reads
   while earlier reads were still pending. Each stream now skips occupied ticks,
   cancels its current read on cleanup, and resumes after settlement. Board
   actions queue one refresh behind an existing read.
6. Manual Job forms fetched every retained Job's classification paths just to
   obtain Employment Type options. `GET /api/jobs/filters` now accepts optional
   `include_source_classifications=false`; the form uses it. Default callers
   preserve the full response. The light response has the same observed
   Employment Types/location metadata and empty classifications, with no Source
   path query. Invalid boolean values return 422.

## Measurements

The same six reads were requested concurrently, twice before and twice after
reloading the local API. All returned HTTP 200. These are local latency snapshots,
not throughput or percentile benchmarks; cache and competing load affect them.

| Endpoint | Before (ms) | After (ms) |
|---|---:|---:|
| `/api/stats/overview` | 1,650–1,781 | 49–83 |
| `/api/ai/overview` | 5,061–5,929 | 52–81 |
| `/api/stats/skills?limit=30` | 5,061–8,197 | 188–256 |
| `POST /api/jobs/search` (lexical) | 3,666–8,206 | 135–232 |
| `POST /api/jobs/search/facets` | 3,664–5,929 | 430–519 |
| `/api/companies?status=all&page=1&page_size=25` | 5,092–8,430 | 27–54 |

Health probes under that concurrent load changed from a median of 2,795 ms and
maximum of 5,927 ms to a median of 20 ms and maximum of 190 ms. Sample counts were
4 and 7 respectively; no statistical percentile claim is made.

Before and after overview values were identical:

```json
{
  "total_jobs": 22772,
  "enriched_jobs": 21715,
  "eligible_enriched_jobs": 21715,
  "ai_eligible_jobs": 22772,
  "ineligible_jobs": 0,
  "pending_enrichment": 1057
}
```

A separate two-read comparison of filter metadata measured 1,512–1,695 ms for
the full response and 21–22 ms for the Manual form response. Both returned the
same observed Employment Types; the full response contained 88 classifications.

## Verification

- Backend: **616 passed, zero skipped**, including dedicated real-PostgreSQL
  queue counts/evidence freshness, Source attribute filter parity, schema
  bootstrap rollback, concurrent dispatch/recovery locking, and two complete
  sandbox retention cutover cycles with a private disposable Redis container.
- Frontend: **36 files / 263 tests passed**. Timeout/body cancellation, stale
  StrictMode reads, Company query/run races, slow cancelling polls, queued Board
  refresh, and retained Manual Job drafts have regression coverage.
- Isolated Playwright: **20 passed**, including AI preview/create/inspect/stop/
  scoped retry, Scheduler review/dispatch, Crawl cancellation acknowledgement/
  audit retry, Settings save/test/return, and loading recovery at desktop/narrow
  widths. API writes in these scenarios are handled by test fixtures.
- Local API/navigation Playwright: **7 passed**, including two full page-read
  journeys at 1366/760 px through Dashboard, Job Browser/Details, Companies,
  Scheduler, Crawl Tasks, AI, Add Job lookups, and Settings. Other usability
  cases isolate failure and Keyword CSV command responses with fixtures.
- ESLint, production build, and `git diff --check` passed. No temporary debug
  instrumentation remains. A direct `localhost:3000` Dashboard check also
  completed with no section alerts or browser console errors.

The final backend suite was rerun after an API reload interrupted one earlier
container-bound test run. Both the final completed suite and browser acceptance
used the final code. Production corpus data and application schema were not
changed; global PostgreSQL JIT and security configuration were not changed.
Live checks use reads; they do not prove availability of an external LLM or job
site. Provider/command behavior is covered with isolated fixtures and database
tests instead.

## Reproduction seams

```bash
cd frontend
npm test
npm run lint
npm run build
npx playwright test --config=playwright.scheduler.config.js
# Requires the local API on port 8000; performs live reads plus isolated QA cases.
npx playwright test --config=playwright.config.js liveLoading.spec.js usability.spec.js
```

Run backend `pytest -q -rs tests` with explicit test resources. All PostgreSQL
URLs must target parsed database names ending in `_test`:

- `JOB_INTELLIGENCE_TEST_DATABASE_URL`
- `SCHEMA_BOOTSTRAP_POSTGRES_TEST_URL`
- `CRAWL_CONTROL_POSTGRES_TEST_URL` (separate database with `pg_trgm`/`vector`)
- `SANDBOX_CUTOVER_TEST_DATABASE_URL`
- `SANDBOX_CUTOVER_TEST_REDIS_URL` (private disposable instance, nonzero DB)

The queue regression requires one SQL statement and literal expected counts.
The responsiveness regression holds database/service work pending and requires
an unrelated `/health` response to complete before that work settles. The browser
timeout cases advance the clock with an actually hanging intercepted request,
then assert an error, released loading, retained independent data, and recovery.

See `.trellis/spec/frontend/page-loading.md` for the request lifecycle contract
and `.trellis/spec/backend/dashboard-operational-stats.md` for database/API rules.
