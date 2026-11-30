# Enrichment worker blocking I/O ownership

## 1. Scope and signatures

Apply to `workers/run_enrichment_worker.py`. `run_once() -> int`, asynchronous
lifecycle/progress handlers and async `main()` retain their public behavior.
Synchronous startup recovery, constructor and maintenance remain callable by
synchronous owners. Private `_handle_ingested_message(message)` and
`_handle_progress_event(message)` own complete synchronous event transactions.

## 2. Contracts

- Async main awaits `run_sync_step(run_worker_startup_recovery)` and worker
  construction, including Redis group setup. Synchronous APIs stay synchronous.
- Dispatch each complete `consume_group` call, every ACK and maintenance through
  shared `run_sync_step`. Preserve lifecycle-before-progress order, count10,
  block100ms, stale reclaim60000ms, topic/group/consumer and processed counts.
- Ingestion/progress helpers construct, use, commit/publish, roll back on error
  and close their Session inside one dispatched phase. Await phase completion
  before separately dispatching ACK. No simultaneous use of a shared Session.
  Existing run-request SQL/sibling ownership follows AI enrichment run contracts.
- Event errors roll back/close and propagate without ACK. Maintenance retains
  its rollback/log/swallow/finally-close policy. Preserve durable outbox behavior,
  duplicate/late ingestion, readiness, waiting promotion and scheduling semantics.
- Repeated cancellation drains the current operation before the async owner
  returns and prevents another success continuation. A cancelled consume may
  already have claimed messages: leave them pending for existing stale reclaim.
  Cancellation before ACK dispatch starts no ACK; an already-started ACK may
  complete. Likewise an event transaction/publication may commit after cancellation
  is requested. Cancellation is not Redis/SQL termination or committed rollback.
- One caller owns each worker iteration. The primitive does not serialize two
  independently concurrent `run_once` invocations or establish finite-pool latency.
  Production worker/API loops may belong to different processes; do not infer
  whole-product API latency from a same-loop native fixture.

## 3. Validation matrix

| Boundary | Required evidence |
| --- | --- |
| Either stream consume | Actual owned Redis client observed in server-side XREADGROUP while async heartbeat runs |
| Cancelled consume | Repeated cancellation waits; claimed message remains pending and can be explicitly reclaimed/ACKed |
| Unknown lifecycle/progress or duplicate run ACK | Off-loop real XACK; repeated cancellation drains and applied ACK is retained |
| Ingest/progress/maintenance SQL | Actual PostgreSQL hold off-loop; Session construction/SQL/close stay off-loop; close follows release |
| Cancelled event SQL | Drain complete phase before close/return; no later ACK; committed transition may remain |
| Startup SQL/group construction | Async main stays available and repeated cancellation drains owned phase |
| Unexpected publisher failure | Event propagates/pending retained; maintenance logs and returns normally |
| Completed/failed crawl pipeline | One frozen automatic run, one actual publication/request/output; duplicate and new late Job do not reopen terminal membership |

## 4. Good/base/bad

Good: Redis waits without occupying the worker loop; cancellation retains a
claimed message for normal reclaim. Base: the same ordered messages produce the
same counts, transactions and outbox events. Bad: dispatch only one SELECT and
leave commit/close on-loop, close before started work ends, or promise an ACK
already running can be cancelled without server-side effect.

## 5. Tests

`test_enrichment_worker_io.py` uses parsed guarded PostgreSQL and unique
`manual-lifecycle-test:worker-owner:<uuid>:` Redis keys. Real XREADGROUP is observed
with client-name-scoped CLIENT LIST; tests temporarily lengthen the wait only
to make observation deterministic, without changing production100ms policy.
ACK and SQL holds are bounded; cleanup releases them and joins work before
dropping schemas or deleting exact Redis keys. Main tests always cancel their
infinite loop in finally, including when an earlier assertion fails.

Preserve run/Job dispatch, Source/Manual evidence, runtime/provenance, queue and
startup recovery suites. Existing `aiRunDispatch.spec.js` verifies real public
preview/create, uniquely prefixed Redis, production worker, native console reads
during run SQL holds and actual Job publication on dev/build. External extraction
is controlled; this is not live-provider, ML-model, broad accessibility or
whole-worker saturation evidence. No schema/API/security/retry/provider changes.

## 6. Wrong versus correct

```python
# Wrong: the async worker owns blocking network and transaction work on its loop.
messages = self.bus.consume_group(topic, group, consumer)
self._handle_ingested_message(message)
self.bus.ack(topic, group, message.message_id)

# Correct: complete work drains before the next continuation or cancellation.
messages = await run_sync_step(self.bus.consume_group, topic, group, consumer)
await run_sync_step(self._handle_ingested_message, message)
await run_sync_step(self.bus.ack, topic, group, message.message_id)
```
