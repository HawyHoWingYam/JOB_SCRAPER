# Dashboard Operational Statistics Contracts

## Scenario: Monitor retained corpus and governed Skill health

### 1. Scope / Trigger

Use this contract when changing Dashboard overview, AI telemetry, Skill stats,
chart drill-down, refresh isolation, or accessibility. The
Dashboard has no Job-category distribution or Job-classification readiness.

### 2. Signatures

```text
GET /api/stats/overview
GET /api/ai/overview
GET /api/stats/skills?limit=<1..100>&category=<optional>
```

```js
onSelectSkill(skill) -> #jobs?skill_ids=<stable-code>
onNavigateToJobs({sourceSite: "manual"}) -> #jobs?source_site=manual
```

```python
EnrichmentRunService.get_job_queue_counts() -> dict[str, int]
```

### 3. Contracts

- Overview counts the non-deleted retained corpus and separates AI-eligible,
  enriched, pending, ineligible, active-run, and failure signals.
- Skill denominators are successfully enriched Jobs, not all acquired Jobs.
- Skill rows use governed assignments only and preserve backend response order.
- Dashboard loads overview, AI overview, and Skills independently. Refresh
  aborts superseded requests, retains prior successful data on partial failure,
  and marks only the failed section stale.
- Skill drill-down serializes stable Skill codes through the shared Jobs route.
- Manual readiness uses AI overview's `manual_pending_jobs` and
  `needs_job_description`, not the stats backlog or `ineligible_jobs` as a proxy.
  The Manual pending subset has evidence, nonblank descriptions and pending
  freshness, excluding reserved Jobs. Needs-description counts retained Manual
  Jobs with evidence and trimmed blank descriptions; it does not exclude
  reservations or require a never-enriched timestamp. These populations are
  disjoint. Preview may further exclude pending candidates before a run.
- Render Manual readiness independently of stats overview success. Initial
  loading has a status; absent/null fields or failed initial reads are unavailable,
  never zero. Retain counts on refresh failure with the AI telemetry alert,
  last successful timestamp and an AI-only retry. Genuine zero is an actual
  successful response. AI telemetry feedback also governs run/failure signals.
- `Review Manual Jobs` explicitly opens all Manual Entry Jobs using the public
  source filter. Search has no missing-description filter; do not imply an exact
  repair cohort. The existing detail editor saves Description and the existing
  AI console starts enrichment explicitly. Dashboard reads/navigation/export and
  Manual save do not start AI enrichment.
- Queue counts are one SQL aggregate snapshot. Join Source projection and Manual
  evidence by their unique `job_id`; deduplicate reserved Job IDs before joining.
  Reservations belong to waiting/pending/running/stopping runs with pending/running
  items. Manual evidence with a missing/different enriched hash remains pending;
  blank descriptions remain in the missing-description count.
- Pure synchronous ORM route handlers use `def` so FastAPI runs them in its
  thread pool. Mixed async retrieval routes offload their lexical ORM branch with
  `run_in_threadpool`; asynchronous retrieval HTTP calls remain awaited.
- Dashboard reads follow [page loading](../frontend/page-loading.md): a 15-second
  request deadline includes the response body, and stale responses cannot commit.
- Validate database semantics against `JOB_INTELLIGENCE_TEST_DATABASE_URL`,
  requiring a parsed database name ending in `_test` before connecting. Do not
  tune global PostgreSQL JIT or change the application schema to repair this query.

### 4. Validation & Error Matrix

| Condition | Required result |
|---|---|
| Skill limit outside API bound | `422` |
| No enriched Jobs | Return truthful zero/N/A denominators |
| Initial section request fails | Section unavailable alert and retry |
| Refresh fails after prior success | Retain data, mark stale, show last timestamp |
| Request is superseded/unmounted | Abort; ignore late result |
| Request exceeds the deadline, including JSON body read | End loading, show section error, enable retry |
| Slow corpus read is still running | Unrelated `/health` request can complete |
| One Job has multiple active reservations | Exclude it from pending once; count corpus once |
| Unknown frontend bucket | Append without remapping or crashing |

### 5. Good / Base / Bad Cases

- **Good:** Python counts distinct enriched Jobs and drills into
  `#jobs?skill_ids=python`.
- **Base:** Skills fail to refresh while overview remains current and old Skill
  data is visibly stale.
- **Bad:** include Candidate Mentions in the governed Skill leaderboard.
- **Bad:** restore a removed Job-category chart or classification target.

### 6. Tests Required

- Backend stats tests cover enriched denominators, distinct Job counts,
  deterministic ordering, and bounds.
- Skill chart tests cover loading/empty/error/stale states, accessible action
  names, dynamic buckets, and governed rows.
- Dashboard tests assert exactly three independent endpoints, unified Refresh,
  stale retention, request cleanup, and Skill drill-down.
- Route tests cover stable Skill codes.
- Route tests also cover normalized supported source codes and combined Skills.
- Dashboard tests cover readiness when stats fails, real zero vs unavailable,
  stale retention/timestamp/AI-only retry, hung telemetry and late replacement.
- `test_ai_origin_filter_options.py` verifies both public overviews against real
  PostgreSQL before/after full Manual PATCH: Source pending1, Manual pending1,
  blank Manual1 => total3/pending2/Manualpending1/missing1; repaired description
  gives pending3/Manualpending2/missing0 with no AI timestamp.
- `manualAIWorkflow.spec.js` extends the existing guarded real PG/Redis/worker
  canary with Dashboard -> all Manual Jobs -> reload/CSV -> keyboard edit ->
  refreshed counts -> explicit AI run -> current public saved detail, at
  1366px/760px. Source controls must be excluded; input/event counts and run POSTs
  prove the read workflow and save do not automatically enrich. Only external
  extraction is controlled; the public routes and EnrichmentWorker are real.
- `test_enrichment_queue_snapshot.py` uses real PostgreSQL and asserts literal
  counts for retained/deleted/evidence freshness/duplicate reservations, empty
  zero counts, and exactly one SQL statement.
- `test_api_responsiveness.py` blocks service work and asserts that `/health`
  completes before stats, AI, lexical search, facets, or Company reads finish.
- `loadingWorkflow.spec.js` verifies timeout recovery, independent section data,
  and Skill drill-down through the real browser with isolated API fixtures.

### 7. Wrong vs Correct

#### Wrong

```js
fetch('/stats/categories/dashboard')
```

#### Correct

```js
apiFetchJson(apiPath('/stats/skills?limit=30'), { signal })
```

Operational classification health is Company/Skill oriented; Job categories
remain Source-owned evidence outside the Dashboard.
