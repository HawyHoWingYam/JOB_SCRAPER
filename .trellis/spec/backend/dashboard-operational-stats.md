# Dashboard Operational Statistics Contracts

## Scenario: Monitor retained corpus and governed Skill health

### Recorded enrichment and pending population

`get_job_queue_counts` counts `eligible_enriched_jobs` from actionable Jobs with
an `ai_enriched_at` timestamp independently of current evidence hashes. Pending
includes actionable Jobs with no timestamp or mismatched/missing enriched
evidence hashes, and excludes active run reservations. Recorded and pending
therefore overlap; their sum is not an eligible denominator. Preserve
`ai_eligible_jobs` as the authoritative denominator. The Dashboard labels saved
output as recorded enrichment and explains initial processing versus refresh.

`get_overview.failed_jobs` counts the latest run item per retained Job only when
that item failed and the Job has no recorded enrichment timestamp. The separate
`failed_items` count includes historical failed attempts. A cancelled run can
contain failed Jobs while `last_completed_run` remains null; these states are
compatible. Never replace them with fabricated completed history.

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
- One Skills response reads `processed_total`, `matched_job_total` and ranked rows
  in one SQL statement snapshot. A concurrent committed deletion, enrichment
  reset, assignment removal or taxonomy update may appear on the next request;
  it must not mix pre-update ranked rows with post-update totals.
- `processed_total` counts all retained enriched Jobs. `matched_job_total` counts
  distinct retained enriched Jobs with an active assignable Skill and its two
  active parent nodes. Preserve the existing parent-code topology; this read
  change does not add new `level` validation or alter taxonomy writes.
  Category and limit affect only ranked rows;
  corpus-wide coverage remains unchanged even for an unmatched category.
- Resolve governed Skill labels in a small metadata CTE and materialize only
  Job/Skill identities in the shared assignment population. Aggregate counts by
  Skill code before rejoining labels. Left-join ranked rows to one-row totals,
  preserving real denominators when no ranking rows exist. Preserve count-desc,
  code-asc order, integer percentages and the `Other` null presentation bucket.
- The governed relation has exactly one row per `(job_id, code)`: assignment
  primary key `(job_id, skill_code)`, Job primary key and each composite
  `(taxonomy, code)` metadata/parent join prevent fanout. Per-Skill ranking uses
  `COUNT(governed.job_id)`; cross-Skill `matched_job_total` retains
  `COUNT(DISTINCT governed.job_id)`. Do not replace the coverage DISTINCT or
  introduce a one-to-many metadata join without revisiting both counts.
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
| Enriched Jobs have no valid governed Skills | Keep enriched denominator; zero coverage and empty rows |
| Category has no ranked rows | Empty rows with unchanged corpus-wide totals |
| Another transaction commits during a Skills read | Entire response uses one statement snapshot; next request sees the change |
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
- `test_dashboard_skills_snapshot.py` runs against guarded real PostgreSQL:
  multi-assignment distinct counts, category/limit-independent totals, inactive
  Skill/parent and nonassignable exclusions, empty corpus/empty ranking, public
  HTTP schema/bounds and exactly one SELECT. Under read-committed isolation, an
  independent writer commits after the first executed SELECT; assert a coherent
  old response and a later response reflecting deletion/enrichment reset/
  assignment removal/parent deactivation. Keep captured pre-fix failures.
- Measure actual old/new SQL and EXPLAIN ANALYZE BUFFERS on identical owned
  populations before claiming query gains. Label projection per assignment can
  make a shared CTE slower; inspect empty-category and many-assignment cases too.
- Assignment uniqueness regression attempts a second source assignment for the
  same Job/Skill in a savepoint and asserts actual PostgreSQL23505, preserved
  multi-Skill coverage and one remaining cross-Skill DISTINCT in the single SQL
  read. Mention count/provenance must not weight Job prevalence. Child244's
  frozen/experimental/current comparison covers5000/20000Jobs,60Skills and1/8/24
  assignment densities; retain unmatched category/adverse samples. Native
  `dashboardCountWorkflow.spec.js` uses actual public reads for dev/build six
  width/text combinations, stable-code browse/detail/full CSV/Back and independent
  Skills recovery. Dashboard counts enriched matches; Browser scope can include
  retained unenriched assignments. A drill-down does not promise count equality.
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
  Its Company stub must block the route's current public service seam,
  `get_current_run_with_company_identity`, so an obsolete method replacement
  cannot bypass the controlled read or query a fake database.
  It also covers synchronous Skill search/categories; their actual PG held-SQL
  thread/payload/digest regression follows [List Read Validation](./list-read-validation.md).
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

#### Wrong: three separate Skills population reads

```python
rows = leaderboard.all()
processed_total = enriched_count.scalar()
matched_job_total = governed_count.scalar()
```

These reads can observe different committed states at read-committed isolation.

#### Correct: totals survive an empty ranking in one SQL snapshot

```python
rows = db.execute(
    select(totals, ranked)
    .select_from(totals.outerjoin(ranked, true()))
    .order_by(ranked.c.count.desc(), ranked.c.code.asc())
).all()
```
