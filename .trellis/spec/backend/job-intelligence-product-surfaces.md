# Job Intelligence Product Read Contracts

## 1. Scope / Trigger

Use this contract when changing Job Detail, Browser cards, export, embeddings,
Related Jobs, schemas, or mirrored product fixtures.

## 2. Signatures

```python
JobIntelligenceProductReadModel(db).get_governed_skill_name_states(job_ids)
CurrentEmbeddingDocumentBuilder().build_for_job(db, job)
compose_current_job_detail(db, job) -> JobDetailSchema
resolve_job_intelligence_state(job, *, saved_source_hash, attribute_hash,
    saved_manual_hash, manual_hash) -> JobIntelligenceReadState
read_job_intelligence_states(db, job_ids) -> dict[UUID, JobIntelligenceReadState]
RelatedJobsService(db).recommend_for_job(job_id, limit=5)
```

Primary reads include `GET /api/jobs/{id}`, `POST /api/jobs/search`,
`POST /api/jobs/search/export`, and `GET /api/jobs/{id}/similar`.

## 3. Contracts

- Job Detail exposes Source-qualified Classification Paths, governed Employment
  Types, governed Skills, summary, experience, and one Related Jobs section.
- Internal unresolved Skill evidence is not serialized into the product
  payload and is not searchable.
- Job Detail composes JobSchema scalar fields without validating governed ORM
  collections as an intermediate payload. Source paths/nodes, types and labels
  come once from the product reader. Detail GET and Manual response readback do
  not preload those discarded collections; list/search/export keep their own
  loaders. Validate the complete composed JobDetailSchema once.
- Manual Employment Types are operator-owned assignments. Detail composition
  reads canonical types through one ordered assignment/type join, including an
  empty selection. Manual Jobs intentionally have no Source projection, whose
  unavailable empty types cannot overwrite these assignments. Public
  create/GET/PATCH retain submitted stable codes without fabricating Source
  evidence or availability; preloaded assignments must not hide a later edit.
- Empty governed Skills describe governed records, not extraction coverage.
  Source projection availability distinguishes unavailable from available empty
  attributes. Field/provenance/navigation UI follows
  `../frontend/job-detail-evidence.md`; no new metadata or repair on reads.
- Related responses include authoritative target origin (manual_entry or Source)
  in both paths, loaded in the existing queries without per-target deferred reads.
  Both paths expose target Employment Types. Only explicit manual_entry may carry
  operator-owned types while Source availability is false; the schema still
  rejects unavailable Source-owned types. Never mark Manual Source available.
- AI-ranked metadata uses the existing bulk Employment Type reader and retains
  order/reasons/no scores. Its Skills domain is explicitly uncomposed because
  this path does not read Skills; do not fabricate availability. Similarity keeps
  its existing composed governed Skills and scoring behavior.
- Search's shared card producer includes saved numeric salary bounds/currency in
  lexical/semantic/hybrid results; CSV retains its existing full numeric fields.
  Browser/detail salary display shares the frontend field formatting contract.
- `Job.expiry_date` is a nullable string read projection of `raw_data`, not a
  stored date column. Accept a nonempty direct string first, then a legacy
  `expiresAt.dateTimeUtc` string; non-string direct values fall through rather
  than breaking Detail response validation or CSV. Preserve raw JSON and valid
  strings; a malformed string remains evidence, with unknown inferred status.
- `Job.is_expired` keeps existing authority: parse explicit `is_expired`, then
  `isExpired`, then infer from the projected string. An unparseable snake-case
  status may fall back to camel-case; explicit false/true wins even against a
  past/future date. Existing inference treats date-only and naive datetime as
  UTC starts, and compares offset instants. This read guard does not introduce
  a new Source timezone or end-of-day rule, migration, or expiry-writing command.
  Presentation follows `../frontend/job-deadline-evidence.md`; public reads do
  not repair raw evidence or change expired-crawl terminal behavior.
- A usable current snapshot returns `result_source="ai_ranked"`, at most five
  live targets in saved order, and one concise `reason` per result.
- Manual snapshots require current Manual evidence equality. Source snapshots
  require the saved full AI input fingerprint to equal current Source facts and
  attribute evidence using `source_enrichment_input_fingerprint`. Read snapshot
  hash, source Job facts and projection hash in one SQL statement; refresh loaded
  entities and include deferred Source identity so stale ORM values cannot pass.
- Historical Source snapshots with attribute-only hashes are unverifiable and
  use similarity. Retain saved rows; reads neither reset Jobs nor queue new AI.
- Detail freshness for successfully enriched Source Jobs requires the saved
  complete snapshot input fingerprint to match current Source facts and attribute
  evidence. Read Job facts and saved/current hashes coherently in one statement,
  refresh preloaded ORM state and include deferred Source identity. Missing or
  historical markers and changed/missing evidence yield `stale`, while no success
  yields `not_enriched`. An empty Related Jobs selection still has an input marker
  and can prove `current`; related-target availability is not freshness authority.
- Load Company through that refreshed coherent detail statement. Loading it in
  the initial existence/deleted guard is discarded by refresh and adds a later
  read. Preloaded Company state must also reflect current saved Company facts.
- Retain stale Summary, Experience and governed Skills until replacement succeeds.
  Job Detail displays `Job Intelligence may be out of date for the current job facts.
  Run AI enrichment again to refresh it.` for either Source or Manual stale output.
  Manual freshness retains its independent evidence hash contract.
- Search cards expose the same nullable `job_intelligence_freshness` decision
  (`not_enriched`, `current`, `stale`). Detail and the shared lexical/semantic/
  hybrid card producer use `resolve_job_intelligence_state`; do not maintain a
  second decision based only on timestamps, expiry or run scheduling. CSV keeps
  its existing columns.
- `read_job_intelligence_states` reads only returned page IDs in one scalar SQL
  statement joining the unique snapshot, Source projection and Manual evidence
  markers. Include all fingerprint facts and success timestamp in that statement;
  scalar reads avoid deferred/per-row access and stale Session identities.
  Empty IDs issue no query; missing/deleted IDs have no state. The shared producer
  with no Session, and older proxy responses without the additive field, retain
  null unknown state. Separate list and detail requests do not freeze the corpus.
- Missing, empty, or unusable snapshots return
  `result_source="similarity"` from the deterministic service without an AI
  reason or provider call.
- The UI labels these states exactly `AI-ranked from the latest enrichment`,
  `Suggested by job similarity`, or `No related jobs available`.
  The response schema's result_source remains a string. Compatible unknown
  strings use neutral `Related jobs from an unspecified ranking source` with
  no similarity score badge; frontend acceptance does not impose a new enum.
- AI-ranked results convey saved order and reasons, not a calibrated numeric
  similarity score. The service omits score fields; the existing response schema
  serializes optional scores as null. AI cards render no percentage or
  missing-score badge, even if optional score fields are present.
  Render the reason as its own paragraph, separate from spaced wrapping
  Employment Types/location/date metadata.
- Similarity cards format only finite numeric `combined_score` values as an
  explicitly labelled numeric ranking signal (`Similarity score: <value>`).
  The value is not a calibrated match probability and must not be described with
  confidence thresholds. Genuine numeric zero renders `Similarity score: 0.000`;
  missing/null/non-numeric values render `Similarity score unavailable`. Never
  coerce null, blank strings or booleans to zero.
- Product responses expose no separate provider receipt, model, request ID,
  cost, evaluation status, secondary operation state, or duplicate-vacancy
  review surface.
- Each usable Related Job has a named View details action in the same dialog,
  with Back through its local session path. Every hop reads current public detail
  and recommendations; deleted targets yield a recoverable public 404. Browser
  scope/drafts/export and Manual edit focus follow
  `../frontend/related-job-detail-navigation.md`; navigation queues no enrichment.
- Deterministic similarity uses semantic score, governed Skill overlap, and
  freshness with stable tie breakers and title deduplication. The PostgreSQL
  candidate window orders equal cosine distances by descending immutable Job
  ID, matching the Python reverse-ranked final tie-break so a bounded window
  does not discard the preferred side of a large tie.
- Similarity starts with a bounded candidate window and may read later ordered
  pages only when title deduplication leaves fewer than the requested slots.
  The adaptive scan is capped at 500 rows (or the initial window when it is
  already larger), preserves the same cosine/Job-ID order and performs the
  product-reader bulk reads only after the final candidate set is collected.
  This fills duplicate-title gaps without making similarity reads unbounded;
  a corpus whose unique-title supply remains beyond the cap may still return
  fewer than the requested limit.
- Deterministic Related similarity uses the same explicit current Description
  embedding contract as Job Browser semantic/hybrid retrieval for both its
  source and candidate rows. A source with only a missing or legacy embedding
  returns an empty similarity list; legacy candidate rows do not fill the
  candidate bound or enter the response. Reads never migrate, delete, or
  rewrite legacy vectors; the embedding rebuild owns conversion.
- Backend and frontend copies of
  `job_intelligence_product_surfaces.json` remain exact mirrors.

## 4. Validation & Error Matrix

| Condition | Required result |
|---|---|
| Skill projection exists but is empty | Available empty governed Skill state |
| Unresolved Skill evidence exists | Keep internal; omit from product response |
| Saved target is deleted/unavailable | Omit target; fall back if no live target remains |
| Saved input differs from current title/Description/evidence, or evidence is missing | Return similarity without saved AI reasons |
| Source snapshot contains only a historical attribute hash | Return similarity; retain historical data |
| Successful Source has changed full input or missing/unverifiable marker | Detail stale; keep prior outputs; no enrichment on reads |
| Successful Source marker matches complete input, even with no related rows | Detail current |
| Source salary/location changes with unchanged prompt facts | Keep Detail current |
| Search has current/stale/no-success evidence | Same decision as Detail, one bounded page read |
| Old card payload omits freshness or returns null | Valid schema; UI says analysis status unavailable |
| Ranked proxy returns an unrecognized freshness value | Existing invalid-response HTTP502 boundary |
| Source embedding is missing | Deterministic service may return an empty list |
| Usable AI snapshot response has null optional score fields | Preserve saved order/reasons and AI label; render no score badge |
| Similarity response has finite combined_score, including zero | Render an explicitly labelled numeric ranking signal |
| Similarity combined_score is missing, null or non-numeric | Show Similarity score unavailable without inventing a value |
| Direct raw expiry is numeric/object/array/boolean | Project a valid legacy string or null; Detail/CSV remain readable; retain raw data |
| Valid past/future deadline contradicts explicit Source expiry status | Preserve explicit status; frontend must not infer its own status |
| Deadline string is malformed or impossible, with no explicit status | Preserve string; inferred status null; frontend shows unavailable evidence |
| Fixture copies differ | Contract test fails |

## 5. Good / Base / Bad Cases

- Good: Job Detail shows governed Python and an AI-ranked related role with a
  concise reason.
- Good: AI ranking shows its saved explanation with no numeric relevance; a
  later stale-input similarity fallback displays its explicitly labelled numeric
  ranking signal.
- Base: snapshot has no usable row, so deterministic similarity is shown.
- Good: malformed direct expiry with a valid legacy date remains readable and
  preserves the legacy value and original raw JSON.
- Bad: issue an LLM call while opening Job Detail.
- Bad: expose internal unresolved evidence as a review action.
- Bad: turn schema `combined_score: null` into a numeric score using coercion.
- Bad: claim Source intelligence current solely because `ai_enriched_at` exists.
- Bad: return a truthy raw expiry object as `Optional[str]`, mutate it during
  reads, or override explicit Source status using the client clock.

## 6. Tests Required

- Backend tests cover schema/fixture parity, governed Skills, export,
  embeddings, snapshot ordering, replacement, deleted targets, and fallback.
- PostgreSQL public detail query regressions cover projected rich/available-empty,
  stale, unprojected Source and empty/multiple Manual selections. Each owned
  collection is selected once, missing Source collections are skipped, Company
  is joined once, and the coherent marker read is retained. Record cold-Session
  counts on named fixtures; do not present them as a universal latency bound.
  Compare complete fixed-fixture HTTP responses and persisted rows before/after
  an optimization. Missing/deleted 404 and preloaded Manual/Company refresh are
  separate behavior checks.
- Real PostgreSQL Source lifecycle tests cover title/Description and attribute
  changes, historical hashes, missing evidence, preloaded ORM refresh, unchanged
  metadata, and no extraction on reads. Source AI browser retry asserts the
  resulting Summary, governed Skills and AI-ranked reason in Job Detail.
- Public PostgreSQL card regressions in `test_job_detail_evidence_lifecycle.py`
  assert Detail agreement, full-input/missing/historical/Manual semantics,
  preloaded-fact coherence, empty/unavailable IDs, unchanged full rows and one
  marker read on actual 1/5/24/100-row pages. Retrieval tests use persisted current
  vectors and a controlled query encoder across all three modes; no provider
  or model-quality claim. Keep these distinct from existing SQLite search tests.
- Frontend tests cover the three exact Related Jobs labels and absence of
  secondary operations or unresolved-evidence panels.
- `test_job_expiry_projection.py` covers dict/JSON-string raw evidence, explicit
  status priority and fallback, valid legacy dates, and unchanged calendar
  inference. Public PostgreSQL Detail/CSV cases in
  `test_job_detail_evidence_lifecycle.py` cover non-string/malformed values and
  contradictory explicit status, asserting raw evidence and saved row snapshots
  remain unchanged. Native deadline canary read windows compare all 19 tables;
  the existing unit evidence snapshot covers its 16 modeled tables.
- PostgreSQL snapshot regression in `test_related_jobs_service.py` reads the real
  serialized HTTP response and asserts saved target order, exact reasons and
  explicit null optional scores. Frontend asserts AI cards have no score badge,
  genuine similarity zero/rounding, and missing/null/non-numeric score handling.
- `aiOriginWorkflow.spec.js` reuses actual Source enrichment/embedding workers to
  assert null AI HTTP scores and visible reasons without a percentage, then
  repairs Source facts, waits for current real embeddings and verifies numeric
  similarity fallback/UI at desktop and narrow widths. Reads create no second
  extraction or success event; only external extraction is controlled.
- Source public HTTP regressions cover current -> repair/stale retained outputs ->
  successful current replacement, all three Sources, Unicode/escaped JSON/full
  Description tail, role/attribute changes, missing/historical markers, metadata
  stability, empty snapshots and preloaded ORM refresh. Detail and pending preview
  must agree on verified inputs. Browser extends the same Origin canary through
  an explicit filtered refresh and current replacement at desktop/narrow widths.
- The same real Source AI browser harness opens AI/similarity targets, recovers
  a target deleted after listing, and navigates to/edit/returns from a Manual
  target. Read-only windows retain extraction inputs, snapshot and outbox counts.

## 7. Wrong vs Correct

Raw expiry must satisfy its typed read boundary without rewriting evidence:

```python
# Wrong: a truthy object can reach Optional[str] validation and fail the read.
if value:
    return value

# Correct: continue to the existing legacy string fallback for other shapes.
if isinstance(value, str) and value:
    return value
```

Intermediate ORM validation must not load discarded governed collections:

```python
# Wrong: then overwrite both collections from the product reader.
payload = JobSchema.model_validate(job).model_dump(mode="python")

# Correct: scalar fields retain the declared response schema as their authority.
payload = {
    field: getattr(job, field)
    for field in JobSchema.model_fields
    if field not in {"source_classification_paths", "employment_types"}
}
payload.update(governed_payload)
return JobDetailSchema.model_validate(payload)
```

Manual composition replaces only governed_payload's unavailable empty types with
its operator-owned ordered records before that final validation.

### Wrong

```python
return llm.rank_candidates(job_id)
```

### Correct

```python
snapshot = load_usable_snapshot(job_id)
return snapshot or deterministic_similarity(job_id)
```

Score formatting keeps absence distinct from measured zero:

```javascript
// Wrong: schema null becomes a fabricated zero.
return `${Math.round(Number(score) * 100)}%`;

// Correct: applies only to similarity results; AI cards have no score badge.
return typeof score === 'number' && Number.isFinite(score)
  ? `Similarity score: ${score.toFixed(3)}`
  : 'Similarity score unavailable';
```
