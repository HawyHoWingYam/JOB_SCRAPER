# Settings profile probe database dispatch

## 1. Scope / Trigger

Apply when changing async POST /api/settings/ai/test or probe_profile_configuration.
Its provider awaits remain async, but draft preparation, metadata SQL and rollback
are synchronous. Offload complete phases without overlapping request Session use.

## 2. Signatures

```text
await _run_probe_db_step(operation, *args) -> operation result
_prepare_profile_probe(scope, payload, service) -> (draft_values, effective, fingerprint)
_record_passed_profile_probe(service, db, scope, result) -> None
_record_failed_profile_probe(service, db, request, safe_error) -> fingerprint | None
await probe_profile_configuration(scope, profile_payload, service) -> dict
POST /api/settings/ai/test {scope, profile}
```

The existing injected request-local Session, public payload and dependency
cleanup stay in place. No new global Session/executor/background persistence.
`_run_probe_db_step` remains the private alias for shared
`app.utils.async_work.run_sync_step`, also used by Company generation.

## 3. Contracts

- Dispatch preparation, draft client construction, complete passed/failed result
  persistence and validation rollback through _run_probe_db_step. Each step is
  awaited before the next uses this Session. Different requests own independent
  Sessions; provider/search awaits never concurrently use the request Session.
- The seam keeps a referenced task for framework run_in_threadpool and awaits
  asyncio.shield. Cancellation drains that worker, even after repeated cancel or
  worker exception, before rethrowing cancellation. Consume the drained error;
  do not convert a canceled request into failure metadata or close its Session
  while the worker is still using it. Ordinary errors/results remain unchanged.
- Started sync SQL cannot be killed by cancellation. During preparation, finish
  then cancel before provider start. During started metadata persistence, commit
  may finish before cancel propagates. Never replay a phase or claim rollback
  merely because the caller's deadline/cancellation fired. No unlimited latency
  guarantee: thread capacity and database waits remain finite resources.
- Keep profile validation before reset-finally, client construction inside that
  finally, and existing reset_client dispatch. Preserve model/search response
  fields, fingerprint fallback, safe error owner, HTTP422/validation behavior,
  metadata commit/rollback and independent Jobs/Companies readiness.
- Test records history without saving draft configuration. A successful changed
  draft moves the success fingerprint away from the saved config; a subsequent
  failed draft keeps that last successful fingerprint. Thus requires_test may
  remain true after failure. Ordinary Company model success/search failure does
  not block model readiness. See frontend Settings profile readiness.
- No schema/security/provider/retry/timeout policy changes. Model/SDK transports
  retain their own loop/thread ownership; this seam is local to request DB work.

## 4. Validation & Error Matrix

| Condition | Result |
| --- | --- |
| Actual probe SELECT or passed/failed UPDATE held, either scope | Ping/saved GET progress before release/expiry, SQL thread differs from loop |
| Validation rollback held | Async ping available, original422 and complete row unchanged |
| Successful changed draft Test | Draft fields preserved, saved config unchanged, owning metadata passed |
| Failed draft Test | Original422, failed metadata persisted, other profile unaffected |
| Cancel during preparation | Worker completes before Session close; no provider/result metadata |
| Cancel during pass/fail persistence | Worker completes before Session close; already-started metadata may persist |
| Repeated cancel plus worker error | Drain/consume worker outcome, propagate CancelledError |
| Ordinary worker result/error | Return result or same exception, no wrapping |

## 5. Good / Base / Bad Cases

Good: real SQL UPDATE is held while ping and saved config reads finish, then the
explicit Test records its ordinary result and follow-up GET retains unsaved drafts.
Base: ordinary Test uses the same validation/provider/search/fingerprint behavior.
Bad: await a worker with request Session then let cancellation trigger dependency
close while its thread still flushes/commits, or share one Session across requests.

## 6. Tests Required

test_settings_request_responsiveness.py covers six actual PG preparation/pass/
fail cases across both scopes, held validation rollback, and three request cancel
cases with exact worker-step-completed -> dependency-close ordering. Provider
thread remains the loop; only external output/owned DB wiring are controlled.
The rollback case raises the existing typed validation error at its validation
boundary after real SELECT, then holds real rollback. It does not assert that
ordinary malformed-profile input naturally reaches that typed exception branch.
test_settings_probe_worker_ownership.py covers repeated cancellation with success/
error and ordinary results/errors. Existing Settings lifecycle, current-runtime,
Gemini/Zhipu SDK, cache/reset and Company/run tests remain required neighbors.

settingsProbeResponsiveness.spec.js performs six actual SQL holds per case at six
layouts on dev/production: explicit Test, async ping/separate saved GET, disabled
duplicate Test/Refresh, drafts retained, actual passed/failed metadata/follow-up
GET, explicit retest/Save/reload and profile restoration. UI Refresh remains
disabled during Test by its existing authority; do not enable overlapping actions.
Run adjacent SDK/runtime/Settings flows. Controlled external output is distinct
from live provider availability/whole-product AT/OS zoom.

## 7. Wrong vs Correct

```python
# Wrong: cancellation may close the Session while the thread still uses it.
await run_in_threadpool(record_result_and_commit, service)

# Correct: request-local DB seam drains its worker before cancellation teardown.
await _run_probe_db_step(_record_passed_profile_probe, service, db, scope, result)
```

Primary references: [Python3.12 cancellation/shield](https://docs.python.org/3.12/library/asyncio-task.html#shielding-from-cancellation),
[SQLAlchemy Session ownership](https://docs.sqlalchemy.org/en/20/orm/session_basics.html#is-the-session-thread-safe-is-asyncsession-safe-to-share-in-concurrent-tasks).
Application tests provide the actual ownership/response evidence.
