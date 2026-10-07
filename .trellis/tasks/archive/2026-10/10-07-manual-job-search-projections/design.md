# Design

Manual intake remains the owner of operator mutations and their transaction.
Use EventOutboxRepository with auto_commit=False for explicit manual lifecycle
events consumed by the embedding worker. Compare Description-only document hashes
on edit; delete the existing JobEmbedding and enqueue rebuild only when the
normalized document changes. Empty descriptions do not enqueue embedding work.
Manual events do not automatically start enrichment.

Extract original URL resolution into one utility used by the ORM and CSV adapter;
Manual Entry returns no original URL. Collected-source canonical URL precedence
and fallbacks stay intact.

Add manual to the Job Browser filter contract and facet catalog, keeping external
Source classification validation restricted to the existing three Sources.
Label it Manual Entry in summaries and UI fallback options.

Related snapshot reads join their snapshot header and Manual evidence. Manual
snapshots require equality between stored source_evidence_hash and the current
Manual evidence_hash. Preserve snapshots for traceability; use deterministic
similarity when unusable. A pending description rebuild may yield no related jobs.

No schema changes. Deploy the API, retrieval/recommendation services and embedding
worker together. Rollback is a code rollback; preserved Job facts are unaffected.
