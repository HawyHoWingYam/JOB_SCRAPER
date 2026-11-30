# Durable ingest input settlement

## 1. Scope / Trigger

Apply to `crawl.item_emitted` delivered through `IngestWorkerService`. Direct
`_persist_event` callers remain transaction owners and bypass stream settlement.
This uses the current `event_outbox` table/index, with no schema object or migration.

## 2. Signatures

`IngestMessageSettlement(event, outbox_repository)` owns stable identity and the
processing fingerprint. `is_replay(db) -> bool` acquires the transaction advisory
lock and checks the receipt. `record(db, action=..., reason=...)` enqueues
`INGEST_MESSAGE_SETTLED_EVENT_TYPE` (`ingest.message_settled`) without commit or
Redis publication. The worker owns the outer transaction and subsequent ACK.

## 3. Contracts

- Input identity is the exact `(source_service, event_id)` pair. Event IDs must be
  nonblank strings; reject missing identities before opening a processing Session
  or writing facts. Compatible direct event objects without source service use
  the stable empty namespace. Changing only occurred-at or Redis message ID does
  not make a new input. A distinct input ID remains distinct, even for equal facts.
- Canonical sorted UTF-8 JSON of event type, aggregate type/ID and payload defines
  the processing fingerprint. Reusing an identity with a different fingerprint
  raises before business writes and leaves the delivery pending. No payload
  mutation or manual receipt deletion is an automatic recovery operation.
- SHA256 of the namespace/ID pair is the settlement aggregate ID. A separately
  namespaced signed64-bit SHA-derived `pg_advisory_xact_lock` serializes this input
  before any tentative writes. The following READ COMMITTED lookup constrains
  indexed aggregate ID, type `ingest_message`, event kind, source `ingest-worker`
  and lifecycle topic. Never replace it with a JSON-wide receipt scan.
- A matching committed receipt returns before Source writes, metrics, crawl
  events, outbox enqueue, publication or outcome logging. Session close releases
  the read transaction/lock before the separately dispatched ACK.
- Fresh inputs use `begin_nested()` around Source persistence. Invalid evidence
  rolls back this savepoint, preserving the outer advisory lock. Failure metrics,
  crawl settlement, original dead-letter payload and input receipt then commit
  together. Valid facts/projections/listing/metrics/events and input receipt also
  commit together. Unexpected failures roll back the complete transaction.
- The durable lifecycle settlement event contains input namespace/ID, processing
  fingerprint, action and optional reason. Existing enrichment and embedding
  consumers ignore/ACK it; it must not request AI or model work.
- Dead letters use existing outbox publication/backoff. Preserve reason/error,
  original Redis message ID/event ID, complete original envelope, Source identity
  and crawl context. Ordinary Redis failure retains pending durable work and may
  ACK the ingest input after commit. Existing maintenance publishes later; replay
  does not start another publisher. Unexpected publisher failure still propagates,
  leaving ingest pending but without reapplying its already committed outcome.
- Preserve cancellation-drained I/O and close-before-ACK. Started work may commit
  or publish despite cancellation; reclaim sees the receipt and avoids recounting.
  Already-applied XACK or XADD with a lost response is not rolled back.
- This guarantees one local database settlement while its receipt is retained,
  not exactly-once Redis transport. Applied publication followed by a lost
  response/crash may publish twice. Published outbox rows must remain receipts;
  deletion removes protection. Each new identity adds one durable event row.
- No historical receipt backfill, TTL, Source-ID cutover or implicit deployment
  occurs. Old transactions/messages committed without a receipt are not covered.
  Avoid overlapping old/new worker code. Preserve security, provider/model,
  scheduling and public API contracts.

## 4. Validation Matrix

| Condition | Required result |
| --- | --- |
| Same input reclaimed or separately republished | One committed settlement/counter/event; no new dead letter |
| Original input arrives after newer Source facts | Newer description remains current |
| Same input handled concurrently | Actual PostgreSQL advisory wait, one persistence attempt |
| Savepoint rolls back invalid Source data | No tentative Company/Job; lock held until failed settlement commits |
| Final commit fails | No receipt, metrics, tentative facts or dead-letter row; reclaim processes normally |
| Distinct identity with equivalent payload | Distinct settlement, ordinary create/skip behavior |
| Same identity with changed payload | Conflict, pending input, original facts retained |
| XACK applied but response lost | Already ACKed; a separate replay still avoids duplicate settlement |
| Dead-letter XADD fails before/after application | Durable backoff, eventual publication, counters stay1; transport can duplicate |
| Crawl emitted2 but only one input settled/replayed | Automatic AI continues waiting; second settlement releases readiness |
| Populated outbox replay query | Actual captured SQL uses existing aggregate-ID index |

## 5. Good / Base / Bad Cases

Good: an input's commit succeeds but ACK is lost. Reclaim sees its receipt, closes
without writes/publication and ACKs; a newer Description stays intact.
Base: a fresh distinct input creates or skips according to ordinary Source rules,
then contributes exactly one settlement.
Bad: recording identity outside the facts transaction, releasing its advisory lock
on invalid-data rollback, or treating Redis delivery as exactly once.

## 6. Tests Required

`test_ingest_event_settlement.py` uses guarded empty PostgreSQL `_test` databases
and unique actual Redis namespaces: three Sources, committed/old/concurrent replay,
conflicts, final rollback, namespaces/time, no-crawl cases, durable/ambiguous
transport, indexed receipt lookup and actual automatic-run readiness.
`test_ingest_worker_io.py` retains actual SQL/Redis cancellation and thread ownership
with receipt-aware assertions. Keep Source attributes, collected/Manual lifecycle,
embedding, enrichment, queue, logging and database-isolation regressions.

Native evidence extends only the original collected fixture's creation/repair/
clear seams with actual production ingest and original-input replay. Original
browser assertions still exercise detail/Source URL, real cached MiniLM vector,
semantic/hybrid results and CSV, then blank-vector removal on dev and build.
Use private copies/containers and exact cleanup; never restart shared services.

## 7. Wrong vs Correct

Wrong: commit facts/counters, then independently mark a receipt or perform an
untracked dead-letter XADD. Reclaim can recount or restore old facts.

Correct: lock/check input, savepoint tentative writes, enqueue outcome/receipt
within the outer transaction, commit, publish durable rows, close, then ACK.

```python
if settlement.is_replay(db):
    return  # Owner finally closes before ACK.
with db.begin_nested():
    result = persist(db, event)
settlement.record(db, action=result.action)
db.commit()  # Facts and receipt become visible together.
```
