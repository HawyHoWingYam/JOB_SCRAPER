# Embedding worker I/O ownership

## 1. Scope / Trigger

Apply to `workers/run_embedding_worker.py`, especially changes to Redis polling,
model encoding, current Job locking, transactions, ACK and startup.

## 2. Signatures

`EmbeddingWorkerService.run_once() -> int` and `_handle_message(message, *, topic)`
stay async. `_process_message(message) -> None` owns the synchronous transaction.
Direct construction stays synchronous; async `main` dispatches construction.

## 3. Contracts

- Use shared `run_sync_step` for each complete Redis consume, complete processing
  phase, ACK and async-main construction. Preserve lifecycle-before-intelligence
  collection order, count10, block100/1ms, reclaim60000ms, group and consumer.
- Processing constructs/uses/commits/publishes/rolls back/closes its Session in
  one worker phase. Retain `FOR UPDATE OF jobs` through encoding and commit.
  Build from current facts; old events carry identity, not obsolete text.
- Unsupported events need no Session. Blank/current branches return through
  Session close before separately dispatched ACK. Hash-current work does not
  duplicate encoding or embedded events; blank current facts remove vectors.
- Processing errors retain rollback/log/rethrow/finally-close, without ACK. A failure after
  commit cannot undo the vector; durable outbox publication remains retryable.
  Hash-current replay may ACK without republishing; existing maintenance owns
  pending durable publication.
- ACK errors propagate after the processing Session has closed. Already-committed
  vectors and durable events remain; a still-pending replay uses hash idempotence.
  A server-applied ACK with a lost response is not undone by a client exception.
- Repeated cancellation drains started work and prevents the next continuation.
  A cancelled consume may claim messages; a cancelled transaction may commit.
  No ACK starts after cancellation of processing; a started ACK may complete.
  Pending reclaim and hash idempotence remain authoritative.
- This does not interrupt SQL/Redis/model work, guarantee cancellation latency,
  roll back committed effects, serialize independent `run_once` callers or
  establish exactly-once delivery / whole-product API latency.

## 4. Validation & Error Matrix

| Condition | Required result |
| --- | --- |
| Either stream poll | Actual server-side XREADGROUP observable while async loop runs |
| Cancelled poll | Drain then retain claimed pending message for reclaim |
| Ignored/blank/current/changed ACK | Off-loop real XACK; processing Session closed first |
| Controlled pre-XACK failure | Pending message reclaims; no duplicate vector encoding or embedded event |
| Job locked by another transaction | Actual PG lock wait, available async loop, same worker Session create/close |
| Encoding with concurrent Source edit | Edit waits for real Job lock, then invalidates old committed vector |
| Cancelled SQL/encoding | Drain, close, no later ACK; reclaim builds current facts without duplicate encoding |
| Model/missing Job/publisher error | Rollback/close and propagate; retain pending message and committed outbox where applicable |
| Async startup | Model factory and actual group creation off-loop, repeated cancellation drains construction |

## 5. Good / Base / Bad

Good: a cancelled in-flight old-document encoding drains while a Source edit
waits, then the edit deletes the old vector and reclaim builds the new document.
Base: identical stream/order/documents/events/counts with an available loop.
Bad: offload only SELECT, encode on-loop, close before work finishes, or release
the Job lock before encoding and let an old vector become current after an edit.

## 6. Tests Required

`test_embedding_worker_io.py` uses parsed `_test` PostgreSQL before first engine
open and uniquely prefixed Redis keys. Bounded real polls/ACK/SQL/encoding holds
always release and join work before cleanup, including failed assertions. Main
tests always cancel the infinite loop in finally. Encoder output is controlled
for ownership/lock evidence; this is not model-quality evidence.

Preserve `test_collected_job_search_lifecycle.py`,
`test_manual_job_search_lifecycle.py`, Source attribute and Related Jobs suites.
Original `collectedJobWorkflow.spec.js` detail repair and `manualJobWorkflow.spec.js`
exercise actual cached MiniLM, repository/intake/outbox/worker, public detail,
semantic/hybrid search and CSV on disposable databases/Redis streams. Native
harness ticks own a separate async loop; they do not prove API/worker shared-loop
latency. Keep schema/security/model/provider and shared service owners unchanged.

## 7. Wrong vs Correct

```python
# Wrong: the async owner blocks and can release resource ownership incorrectly.
messages = self.bus.consume_group(topic, group, consumer)
self._process_message(message)
self.bus.ack(topic, group, message.message_id)

# Correct: each complete phase drains before the next continuation.
messages = await run_sync_step(self.bus.consume_group, topic, group, consumer)
await run_sync_step(self._process_message, message)
await run_sync_step(self.bus.ack, topic, group, message.message_id)
```
