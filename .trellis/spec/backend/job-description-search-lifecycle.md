# Job Description Search Lifecycle

## 1. Scope / Trigger

Use when changing collected Job upsert, JobsDB detail repair, Manual intake,
Description embeddings, or lifecycle event consumption. Direct collected writers
include standalone JobsDB/CTGoodJobs and OfferToday publication/repair. They need
search projection work even when no ingest worker or AI enrichment runs.

## 2. Signatures

```python
JobDescriptionProjection(db).sync(
    job, *, previous_hash=None,
    event_type="job.description_changed",
    source_service="job-description-projection",
) -> None
JobRepository.upsert_source_job(db, job_data, skip_existing=False, auto_commit=True)
JobsDBDetailRepairService(db).apply_parsed_detail(job, parsed_detail) -> None
```

The durable event uses `STREAM_JOB_LIFECYCLE`, aggregate type `job`, aggregate ID
equal to the Job UUID, and payload `{"job_id": "<uuid>"}`. Manual callers retain
`job.manual_created` / `job.manual_updated` and `manual-job-intake` provenance.

## 3. Contracts

- Lock/reload an existing Job before capturing its previous Description-only hash
  or assigning facts. Hold the same `FOR UPDATE OF jobs` lock used by the embedding
  worker until the surrounding commit. Repository uses `populate_existing()`;
  JobsDB repair uses `refresh(..., with_for_update)` to defeat stale ORM objects.
- Creation flushes the Job UUID before synchronization. Changes delete the prior
  vector and enqueue rebuild in the same transaction as facts. The projection
  service never commits and never calls a model or Redis directly.
- Blank documents remove prior vectors without enqueueing empty model work.
  JobsDB detail repair preserves Description if neither detail nor abstract is
  nonblank; missing parsed content is not an authoritative clear operation.
- Hash-equivalent HTML/whitespace, exact replay, title/salary/location changes,
  and `skip_existing=True` do not invalidate vectors or enqueue description work.
  The shared document contract and 2,000-character excerpt remain authoritative.
- Normal ingest retains `job.ingested` with existing crawl/AI metadata. It may
  coexist with `job.description_changed`; document-hash idempotence avoids duplicate
  encoding for the same current facts. The latter event does not schedule AI work.
- The embedding worker reloads current facts under its Job lock and holds it through
  projection commit. Queued old messages carry identity, not old text, so they
  cannot restore superseded facts. Maintenance publishes pending durable rows
  independently of crawl activity.
- JobsDB repair validates Source evidence before modifying facts, then projects
  attributes in the same outer transaction. Missing evidence must not dirty facts.
- No implicit historical rebuild or schema mutation occurs. An unchanged historical
  write is not a backfill; use the existing explicit description rebuild command.
- Legacy generic `create_job`, `upsert_job`, and `update_job` reject writes before
  database access. Use source-aware upsert or Manual intake; no generic entry point
  may bypass the projection transaction. Legacy attribute rejection stays explicit.

## 4. Validation & Error Matrix

| Condition | Required result |
|---|---|
| Nonblank direct creation | Pending durable rebuild without requiring normal ingest |
| Description hash changes | Old vector disappears atomically with committed new facts |
| Equivalent HTML or metadata change | Keep vector and avoid description event |
| Blank Description | Remove vector; delayed older messages acknowledge without encoding |
| Write rolls back | Keep old facts/vector; no newly committed event |
| Source evidence missing in repair | Fail before dirtying Job facts |
| Stale ORM object | Reload current Description before comparing |
| Old embedding in flight | Writer waits, then deletes its old committed projection |
| Transient model failure | Roll back without acknowledgement; Redis reclaim retries |
| Description and ingest events coexist | Encode current document at most once |

## 5. Good / Base / Bad Cases

- Good: standalone OfferToday publication becomes searchable through durable
  outbox publication and embedding worker consumption without AI.
- Base: a listing without Description stays available to structured browsing and
  receives its first vector when detail supplies Description.
- Bad: repair updates facts but leaves the old current-contract vector rankable.

## 6. Tests Required

- `test_collected_job_search_lifecycle.py`: guarded PostgreSQL `_test` and owned
  Redis streams, three Source identities, automatic/outer commits, rollback,
  equivalent documents, other facts, blank creation, stale Sessions, observed
  database lock, delayed messages, redelivery, and reclaim.
- `test_source_job_attribute_ingest.py`: real nonblank normal ingest retains its
  metadata event; direct OfferToday publication retains governed attributes.
- `test_manual_job_search_lifecycle.py`: existing Manual lifecycle remains intact.
- `collectedJobWorkflow.spec.js`: isolated real-model repaired detail, original
  Source URL, semantic/hybrid search and CSV, then cleared Description absent from
  semantic results/export. Refill the draft before each Apply because successful
  Apply clears the form while retaining the committed result scope.

## 7. Wrong vs Correct

```python
# Wrong: new facts commit while the old vector stays rankable.
job.description = repaired_description
db.commit()

# Correct: capture old facts under lock; vector and facts commit together.
db.refresh(job, with_for_update={"of": Job})
previous = EmbeddingDocumentBuilder().build_for_job(job)
job.description = repaired_description
JobDescriptionProjection(db).sync(job, previous_hash=previous.document_hash)
db.commit()
```
