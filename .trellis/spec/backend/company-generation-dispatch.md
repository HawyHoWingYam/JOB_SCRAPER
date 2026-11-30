# Company generation database dispatch

## 1. Scope / Trigger

Company generation and run SQL must leave the API loop available for refresh and
unrelated requests. Provider awaits and SQL own different execution phases.

## 2. Signatures

```text
await app.utils.async_work.run_sync_step(operation, *args, **kwargs) -> result
await app.utils.async_work.await_owned(referenced_task_or_future) -> result
await CompanyEnrichmentRunService.execute_run(run_id, enrichment_service=None)
await CompanyEnrichmentService.enrich_company_id(company_id, force=False, web_search_enabled=False)
POST /api/companies/{company_id}/enrich-description?force=false
POST /api/companies/enrich-descriptions {company_ids:[UUID,...]}
```

Paths/payloads/bounds/schema stay unchanged. Tests parse
JOB_INTELLIGENCE_TEST_DATABASE_URL and require `_test` before connection.

## 3. Contracts

- Complete preparation/prompt/publication/batch projection/run transitions execute
  in framework threads via run_sync_step. ORM reads, autoflush and expired fields
  stay inside these phases. Provider awaits stay on the caller loop.
- Run preparation atomically claims then snapshots item IDs, Companies, names,
  mode/search intent/concurrency. Workers must never read expired ORM run/item
  attributes after other transitions commit and expire the identity map.
- An invocation-local asyncio lock serializes every operation on its run Session.
  Default item generation owns independent Sessions and overlaps provider awaits
  up to current concurrency. Injected legacy services receiving the run Session
  own that lock across their entire call; their internals remain their responsibility.
- Referenced framework workers drain complete phases on repeated cancellation
  before propagation/teardown. A released SQL listener alone does not establish
  phase completion: refresh/projection may still execute afterward.
- Fatal transition errors and cancellation cancel/drain all siblings before
  rollback/close. gather's first exception does not drain siblings. Cancellation
  propagates without recording a canceled item as successful; interrupted runs
  remain covered by existing startup recovery.
- SessionLocal construction performs no SQL and stays within its synchronous
  owner lifetime. Dispatching a resource-producing constructor can lose its
  returned Session on cancellation before finally is installed. Close/rollback/
  commit/background failure marking are owned sync phases.
- Direct readiness/selection and batch requested-order checks run off-loop. Batch
  staging commits once; provider failure rolls back staged/autoflushed changes.
  Preserve skip/force/deleted exclusion/normalization/atomic timestamp and retry.
- Started SQL may commit during cancellation; sync SQL cannot be killed by a
  task cancel. Pool/DB capacity remains finite, without universal latency promises.
  No new executor/schema/security/provider/retry/readiness policy. SDK-specific
  per-client concurrency still applies.
- Settings `_run_probe_db_step` remains an alias for the shared primitive. Its
  existing probe/reset behavior and ownership regressions remain required.

## 4. Validation & Error Matrix

| Condition | Result |
| --- | --- |
| Held claim/prompt/publish/start/finish/final SQL | Off-loop SQL; ping/all-company list before release/expiry |
| Parallel default providers | Both start; run Session SQL is sequential |
| Repeated cancellation during held phase | Complete phase before Session close; propagate cancellation |
| Cancel during generation | No successful item transition; started publication may persist |
| Fatal transition with sibling pending | Cancel/drain sibling before failure marking/close |
| Failed batch after prior staged/autoflushed result | No description/timestamp changes persist |
| Legacy missing/deleted ID or not-ready profile | Original404/409 and no generation |
| Failed Regenerate and explicit retry | Saved description retained on provider failure; frozen cohort/intent preserved |

## 5. Good / Base / Bad Cases

Good: held publication leaves real UI Refresh/ping/Company reads usable, then
release publishes its saved description and terminal state. Base: existing
Generate/Regenerate/search/retry/readiness semantics remain. Bad: dispatch shared
Session operations concurrently, read expired run.mode on-loop, or abandon siblings.

## 6. Tests Required

test_company_generation_dispatch.py covers six real-PG run holds, six repeated
cancel/complete-close cases, provider overlap and sequential run SQL, sibling
drain on cancel/fatal transition, six legacy HTTP holds and batch rollback. Retain
Company lifecycle/startup and Settings worker/cache/runtime/provider regressions.
External provider outputs are controlled, not live usage evidence.

companyGenerationDispatch.spec.js holds six SQL phases per native case on dev/
production at1366/760/320px and100/200% root text. Assert real ping/list/Refresh,
one explicit command per hold, pending progress, saved detail/focus return, failed
replacement, explicit retry and reload. Original Company description/capability
retry/partial-outcome consumers use their default fixture. This is bounded
Chromium/application evidence, not blanket AT/OS zoom/WCAG conformance.

## 7. Wrong vs Correct

```python
# Wrong: parallel workers overlap one Session.
await asyncio.gather(*(run_in_threadpool(update_item, db, item) for item in items))

# Correct: one owner; cancellation drains while that owner retains the lock.
async with session_lock:
    await run_sync_step(update_item, item_id)
```

Primary references: [Python3.12 cancellation/shield](https://docs.python.org/3.12/library/asyncio-task.html#shielding-from-cancellation)
and [SQLAlchemy Session ownership](https://docs.sqlalchemy.org/en/20/orm/session_basics.html#is-the-session-thread-safe-is-asyncsession-safe-to-share-in-concurrent-tasks).
