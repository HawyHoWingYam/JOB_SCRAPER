# Ingest worker I/O ownership

## 1. Scope / Trigger

Apply to async `workers/run_ingest_worker.py` message consumption, persistence,
invalid-payload settlement, dead-letter publication, ACK and group startup.

## 2. Signatures

`IngestWorkerService.run_once() -> int`, `_handle_message(message)` and `main()`
stay async. `_process_message(message) -> None` owns complete synchronous work.
`_persist_event(db, event) -> IngestActionResult` and direct construction retain
their synchronous contracts.

## 3. Contracts

- Use shared cancellation-drained `run_sync_step` for each complete Redis consume,
  process, ACK and async-main construction. Preserve ingest topic/group/consumer,
  count10/block100ms/reclaim60000ms, iteration count and existing exception policy.
- One synchronous phase creates/uses/commits/publishes/logs/rolls back/closes the
  Session on its worker thread. Preserve Company/Job/Source projection/listing
  writes and crawl settlement metrics/events in the same transaction.
- Invalid payloads roll back tentative Source writes to a savepoint while the
  outer input lock remains held. Failure metrics/settled event, durable dead-letter
  row and input receipt commit together, then use existing outbox publication,
  bounded diagnostic logging and close. Ordinary transport failures retain durable
  retry state; unexpected phase errors propagate without ACK.
- Valid unexpected errors retain rollback/log/rethrow/finally-close. Outbox
  publication may commit each marked row; do not require only one total commit.
  A later rollback cannot undo earlier committed facts/publication state.
- Unsupported events use no Session. Every ACK is dispatched after processing
  finishes and its Session closes. ACK errors propagate; already committed effects
  remain. An already-applied ACK with a lost response is not rolled back.
- Repeated cancellation drains started work before returning and prevents the
  next continuation. Cancelled consume may claim messages, processing may commit
  and dead-letter publication may finish; a started ACK may succeed. Pending
  reclaim remains available. No SQL/Redis termination or cancellation latency
  guarantee is introduced.
- [Durable input settlement](./ingest-event-settlement.md) gates Source writes,
  metrics/events/dead letters by stable publisher/event identity in the same
  transaction. Committed replays skip processing; distinct identities remain
  distinct inputs. Redis delivery remains at least once, and receipt deletion or
  historical transactions without a receipt are not covered.
- One caller owns each iteration; this change does not serialize independent
  concurrent calls or establish worker/API shared-loop or universal latency.

## 4. Validation & Error Matrix

| Condition | Required result |
| --- | --- |
| Actual Redis consume | Server-side owned XREADGROUP observable while loop is available |
| Cancelled consume | Drain claimed work; retain pending message for explicit reclaim |
| Valid/invalid/ignored ACK | Real XACK off-loop; supported processing Session closed first |
| Valid or invalid crawl metric SQL lock | Actual PG blocking PID, off-loop Session create/close and repeated cancellation drain |
| Invalid evidence | Savepoint rollback Company/Job, commit failure metrics/event/receipt/durable dead-letter, then publish |
| Cancelled dead-letter publication | Drain started XADD; no following ACK; committed failure metrics retained |
| Precommit failure | Rollback leaves no Company/Job; reclaim succeeds |
| Publisher or ACK failure after commit | Pending message reclaims without reapplying committed settlement |
| Ordinary dead-letter transport failure | Durable outbox retry, then close/ACK; eventual publication without recounting |
| Three Source creation/skip/update | Identity/evidence/listing/settlement/outbox retained; old vector invalidates and new Description indexes |
| Async main construction | Actual Redis group creation off-loop; cancellation drains startup |

## 5. Good / Base / Bad

Good: invalid Source evidence rolls back tentative rows, records failure and
publishes a complete dead-letter envelope off-loop, then ACKs after close.
Base: valid messages retain identical facts/evidence/listing/metrics/events.
Bad: move only one SQL call off-loop, leave dead-letter Redis on-loop, close while
work runs, ACK without durable retry or promise exactly-once Redis delivery.

## 6. Tests Required

`test_ingest_worker_io.py` uses parsed `_test` guards before engine creation and
unique Redis keys. Bounded SQL waits set statement timeout on every transaction's
`after_begin`; every new transaction needs a bound, especially after rollback or
publication commits. Always release holds,
join tasks and cancel infinite main in finally before fixture cleanup.

Real Redis/PG ownership, ACK/SQL/dead-letter normal/cancel, complete Session
traces, failure/reclaim and three Source-to-embedding chains are covered. Encoder
is controlled for integration evidence, without live ML/provider claims. Preserve
Source ingest/architecture, collected lifecycle, embedding ownership, crawl
logging and database-isolation suites.

The task-owned native fixture extends only the original collected fixture's
test creation endpoint: actual Redis ingest precedes original real-model detail
repair, public semantic/hybrid search and CSV assertions. Product routes/native
assertions are unchanged. Private copies of cached MiniLM and missing existing
project libraries run in a disposable container; never install into/restart shared
services. Native fixture loops do not establish API/worker same-loop latency.

## 7. Wrong vs Correct

```python
# Wrong: blocking network/transaction work occupies the async owner.
messages = self.bus.consume_group(topic, group, consumer)
self._process_message(message)
self.bus.ack(topic, group, message.message_id)

# Correct: complete owned operations drain before the next continuation.
messages = await run_sync_step(self.bus.consume_group, topic, group, consumer)
await run_sync_step(self._process_message, message)
await run_sync_step(self.bus.ack, topic, group, message.message_id)
```
