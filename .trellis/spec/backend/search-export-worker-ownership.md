# Search and Export Worker Ownership

## 1. Scope / Trigger

Async public lexical and internal retrieval handlers own synchronous SQLAlchemy
Sessions. Complete service reads must finish before cancellation allows dependency
teardown. Internal preparation, model lookup/encode, SQL, ORM projection and CSV
construction must leave the API loop available.

## 2. Signatures

```python
async def run_sync_step(operation, *args, **kwargs): ...
async def search_jobs_post(request: JobSearchRequestSchema, db: Session): ...
async def export_jobs_search_scope(request: JobSearchRequestSchema, db: Session): ...
async def search_jobs_internal(request: JobSearchRequestSchema, db: Session): ...
async def export_jobs_internal(request: JobSearchRequestSchema, db: Session): ...
```

Public endpoints are POST /api/jobs/search and /api/jobs/search/export. Retrieval
endpoints are POST /api/internal/jobs/search and /api/internal/jobs/search/export.
Focused ASGI fixtures may mount the internal router without the /api prefix.

## 3. Contracts

- Reuse app.utils.async_work.run_sync_step; do not duplicate executor or drain
  loops. Its referenced worker is shielded and drained through repeated asyncio
  cancellation and ordinary worker failure before propagating CancelledError.
- Public lexical paths dispatch existing complete service/export operations.
  Public semantic/hybrid gateway awaits HTTP unchanged; its request Session does
  not execute those ranked reads. Preserve original422 ValueError translation.
- Internal handlers dispatch complete synchronous helpers, including expression
  validation and layer summaries. Query model initialization/encode, database
  reads and ORM-to-schema projection share that worker's sequential Session
  ownership. A SQL listener releasing alone does not prove complete-phase exit.
- Response DTO/CSV construction finishes in the worker. Framework HTTP response
  validation/JSON encoding remains unchanged and must not access lazy ORM state.
- Preserve scope, contextual facets, deterministic ordering, totals, page bounds,
  empty-query lexical fallback,1000 ranked results/2000 hybrid candidates, CSV
  filename/columns/normalized Description/bytes,10000-row cap and actual count.
- CSV materialization prepares `Job.source_site` through the shared export-only
  query transform before lexical or ranked rows load. Source URL resolution
  executes no per-Job deferred source read. Keep this option inside the existing
  complete synchronous worker, without changing global deferral, Session owners,
  query predicates or the serializer.
- A canceled owner publishes no late result, including a late projection error.
  Started synchronous SQL may finish; cancellation does not terminate SQL. A
  browser disconnect does not universally cancel the ASGI handler. Worker pool,
  model and database capacity remain finite without a universal latency claim.
- Request Sessions stay request-scoped; never cache them in the shared model
  provider or execute parallel operations on one Session. No new executor,
  provider retry, query, schema, security or deployment policy is introduced.

## 4. Validation & Error Matrix

| Condition | Required result |
| --- | --- |
| Internal lexical/fallback SQL held | API loop ping and independent read finish before release/expiry |
| Nonempty semantic/hybrid model or vector SQL held | Same availability; model and SQL thread differ from loop |
| Repeat cancellation during SQL | Request remains pending; Session closes after complete worker |
| SQL finished but projection held | Same complete-phase ownership |
| Canceled projection later raises | Retrieve worker exception; cancellation propagates; no late response |
| Public lexical ValueError or export cap failure | Existing422 detail and no new retries |
| Native route/search supersedes old read/export | Old rows/hash/download never replace current result |
| Current CSV download/reload | Exact applied scope, count and filename; reload restores result |

## 5. Good / Base / Bad Cases

Good: held actual PostgreSQL SQL leaves ping and independent Jobs GET responsive;
new UI scope commits while an obsolete worker completes without publishing.
Base: prior lexical/ranked/facet/export behavior and gateway errors remain.
Bad: offload only initial SQL, abandon projection on cancel, close a Session
while its worker remains active, or treat all client disconnects as SQL aborts.

## 6. Tests Required

- test_search_export_worker_ownership.py:8 actual SQL availability cases,12
  repeated-cancel complete-phase cases across four handlers,8 nonempty ranked
  internal cases holding controlled384-dimension model encode or actual pgvector
  SQL. Assert thread identity, pending/close ownership and full-row digest equality.
  Controlled model vectors prove dispatch, not production model relevance.
- Retain retrieval_service ranked bounds, job_export_transport bytes/count/error,
  job_search_facets, posted_date_search, salary_search_ranges, stable list paging,
  pagination_offset_validation and settings_probe_worker_ownership regressions.
- test_csv_source_identity_reads.py: actual public/internal lexical, empty-ranked
  fallback, nonempty semantic/hybrid and empty CSV; exact bytes, source/canonical/
  Manual URL rules, all-page counts, bounded SELECTs and ordinary model deferral.
- searchExportWorkerOwnership.spec.js: actual guarded PostgreSQL public/internal
  SQL holds at1366/760/320px with100/200% root text on dev/production. Assert ping,
  independent GET, retained pending rows, route supersession, silent old export,
  actual current CSV quoted multiline Company data, count, reload and44-table
  read-only digests. Drain tracked route callbacks before asserting old delivery
  ended; record held request identity so a newer same-path read cannot fake exit.
- Retain jobExportWorkflow.spec.js intercepted timeout/retry/mode/draft cases.
  These are separate from actual database evidence. No blanket AT/OS zoom claim.
- Disposable runners require fresh UUID *_test names before connect/mutation,
  zero connections before exact DROP and owned process/config/port cleanup.

## 7. Wrong vs Correct

```python
# Wrong: owner cancellation can abandon its still-running database worker.
return await run_in_threadpool(RetrievalService(db).search, request)

# Correct: retain the Session owner through the complete worker phase.
return await run_sync_step(RetrievalService(db).search, request)
```
