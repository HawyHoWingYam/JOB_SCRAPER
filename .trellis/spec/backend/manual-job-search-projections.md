# Manual Job Search and Projection Contracts

## 1. Scope / Trigger

Use when changing Manual intake, Job Browser origins, original URLs, embedding
production, Related Jobs snapshots, or refresh after a Manual edit.

## 2. Signatures

- `POST /api/jobs/manual`, `PATCH /api/jobs/manual/{job_id}` with `Idempotency-Key`.
- Search/facet/export structured filters accept `source_site="manual"`; the
  legacy GET search accepts it too. This is Job Origin, not an external Source.
- `resolve_original_job_url(*, job_id, source_site, raw_data=None) -> str | None`.
- `ManualJobIntake.create/update(...) -> ManualJobMutationResult`.
- Outbox lifecycle events: `job.manual_created`, `job.manual_updated`, payload
  `{"job_id": "<UUID>"}`, topic `stream.job.lifecycle`.
- `JobDetailModal.onJobUpdated(updatedJob)` notifies Job Browser after save.

## 3. Contracts

- Facets always include the Manual Entry option, including its zero count.
  Source Classification identity validation remains limited to external Sources.
- Frontend scope/session normalization accepts `manual`, matching FilterPanel
  and the public search/facets/export contract. `#jobs?source_site=manual` seeds
  an all-Manual scope ahead of prior session state; it is not a missing-description
  filter. Dashboard explicitly names that scope before entering detail editing.
- Manual type assignments remain readable in both Related paths independently
  of Source projection availability, with explicit target origin. Pending operator
  experience is readable before AI; numeric bounds remain authority even if a
  later generated level says not_specified. Browser salary receives structured
  bounds/currency; CSV and actual edited values stay consistent.
- Manual original URLs are null in detail and empty in CSV. Collected URL
  canonical evidence and fallback resolution share one utility.
- Manual intake owns one transaction for facts, evidence, receipt, invalidating
  superseded vectors, and durable rebuild events. Never commit outbox work early.
- Description-only document hashes determine rebuilds. Idempotent replay and
  metadata-only edits do not add embedding events. Clearing Description removes
  the old vector without indexing empty text.
- `JobDescriptionProjection` owns this synchronization for Manual and collected
  writers; Manual lifecycle names and provenance remain unchanged. See
  `job-description-search-lifecycle.md` for the shared write/worker contract.
- The worker locks the Job row (`FOR UPDATE OF jobs`) before reading its
  description through persistence. Manual edits acquire the same lock, preventing
  an in-flight old embedding from surviving a later committed edit.
- A queued event reads the latest facts, rather than its old enqueue-time
  description. A blank current document removes/keeps absent its embedding.
- Manual events do not trigger automatic AI enrichment. The existing enrichment
  worker maintenance publishes durable outbox rows even when no crawl runs.
- Manual AI captures facts/evidence under a short Job lock and releases it before
  the provider request. Publication reacquires the same lock, reloads evidence,
  and discards superseded responses as retryable `job_evidence_changed` failures
  before any intelligence mutation. See `ai-enrichment-runs.md` for the contract.
- Embedding iteration failures keep their events unacknowledged and the process
  alive. Consumer groups reclaim pending messages after 60 seconds of idle time.
- AI-ranked Manual Related Jobs require snapshot `source_evidence_hash` equal
  to current Manual `evidence_hash`. Missing or changed evidence falls back to
  deterministic similarity; old snapshots remain retained for traceability.
- Saving an edit invalidates the modal's previous recommendation request and
  refreshes recommendations. Job Browser reloads page 1 and facets using its
  committed scope/mode, keeping any unapplied draft intact. Rows that no longer
  match disappear after save.

## 4. Validation & Error Matrix

| Condition | Required behavior |
|---|---|
| Create described Manual Job | Durable rebuild event; eventually searchable without AI |
| Mutation is rolled back | Restore facts/vector; no rebuild event or receipt persists |
| Same idempotency key/request repeats | Same Job; no second projection event |
| Description hash unchanged | Preserve vector and avoid rebuild |
| Description changed | Old vector removed in edit transaction; rebuild queued |
| Description absent or cleared | No empty-description vector |
| Pending update consumed after clearing description | Do not resurrect the vector |
| Transient embedding failure | Roll back, retain pending message, reclaim and retry |
| Manual snapshot evidence changed | `result_source="similarity"`, no old AI reasons |
| Manual evidence unchanged | Current AI-ranked snapshot stays usable |
| Saved Job stops matching committed filters | Refresh list/counts; preserve draft |

## 5. Good / Base / Bad Cases

- Good: create a Manual Job, find it via Manual Entry, export an empty original
  URL, then edit Description and wait for the worker's current vector.
- Base: a Manual Job without Description participates in structured/lexical
  browsing and awaits Description before enrichment or semantic indexing.
- Bad: construct a JobsDB URL from a `manual:<UUID>` identifier.
- Bad: serve AI-ranked reasons from a snapshot of superseded Manual facts.
- Bad: refresh saved content but retain recommendations fetched before save.

## 6. Tests Required

- `test_manual_job_search_lifecycle.py` uses an isolated PostgreSQL `_test`
  database and real Redis with unique key prefixes; cover HTTP lifecycle,
  rollback, outbox redelivery, blank Description, and semantic/hybrid reads.
- `JobDetailModal.test.jsx` covers replacing old recommendations after save.
- `frontend/e2e/manualJobWorkflow.spec.js` runs with `VITE_PROXY_TARGET` pointing
  to `tests/e2e/manual_job_smoke_api.py`, an isolated API with real production
  routes, PostgreSQL, Redis, and the actual SentenceTransformer model. Verify
  create/filter/detail/export/edit/list refresh/restoration and ranked retrieval.
- The smoke API refuses a non-`_test` or non-empty database. It creates its schema
  only at startup and never clears shared database or Redis state.

## 7. Wrong vs Correct

```python
# Wrong: publish a projection event separately from the operator mutation.
redis.publish("job.manual_updated", payload)
db.commit()

# Correct: commit the durable event with the facts and invalidation.
EventOutboxRepository().enqueue(db, ..., auto_commit=False)
# The API owns the final commit; the outbox publisher delivers afterward.
```
