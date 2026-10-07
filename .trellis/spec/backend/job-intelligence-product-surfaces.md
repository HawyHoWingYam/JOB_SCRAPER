# Job Intelligence Product Read Contracts

## 1. Scope / Trigger

Use this contract when changing Job Detail, Browser cards, export, embeddings,
Related Jobs, schemas, or mirrored product fixtures.

## 2. Signatures

```python
JobIntelligenceProductReadModel(db).get_governed_skill_name_states(job_ids)
CurrentEmbeddingDocumentBuilder().build_for_job(db, job)
compose_current_job_detail(db, job) -> JobDetailSchema
RelatedJobsService(db).recommend_for_job(job_id, limit=5)
```

Primary reads include `GET /api/jobs/{id}`, `POST /api/jobs/search`,
`POST /api/jobs/search/export`, and `GET /api/jobs/{id}/similar`.

## 3. Contracts

- Job Detail exposes Source-qualified Classification Paths, governed Employment
  Types, governed Skills, summary, experience, and one Related Jobs section.
- Internal unresolved Skill evidence is not serialized into the product
  payload and is not searchable.
- Manual Employment Types are operator-owned assignments. During detail
  composition retain the existing JobSchema types when merging governed fields:
  Manual Jobs intentionally have no Source projection, whose unavailable empty
  types cannot overwrite these assignments. Public create/GET/PATCH retain their
  submitted stable codes without fabricating Source evidence or availability.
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
- Retain stale Summary, Experience and governed Skills until replacement succeeds.
  Job Detail displays `Job Intelligence may be out of date for the current job facts.
  Run AI enrichment again to refresh it.` for either Source or Manual stale output.
  Manual freshness retains its independent evidence hash contract. Search and CSV
  preserve their existing fields; they do not introduce a second freshness status.
- Missing, empty, or unusable snapshots return
  `result_source="similarity"` from the deterministic service without an AI
  reason or provider call.
- The UI labels these states exactly `AI-ranked from the latest enrichment`,
  `Suggested by job similarity`, or `No related jobs available`.
- AI-ranked results convey saved order and reasons, not a calibrated numeric
  similarity score. The service omits score fields; the existing response schema
  serializes optional scores as null. AI cards render no percentage or
  missing-score badge, even if optional score fields are present.
  Render the reason as its own paragraph, separate from spaced wrapping
  Employment Types/location/date metadata.
- Similarity cards format only finite numeric `combined_score` values as rounded
  percentages. Genuine numeric zero renders `0%`; missing/null/non-numeric values
  render `Score unavailable`. Never coerce null, blank strings or booleans to zero.
- Product responses expose no separate provider receipt, model, request ID,
  cost, evaluation status, secondary operation state, or duplicate-vacancy
  review surface.
- Each usable Related Job has a named View details action in the same dialog,
  with Back through its local session path. Every hop reads current public detail
  and recommendations; deleted targets yield a recoverable public 404. Browser
  scope/drafts/export and Manual edit focus follow
  `../frontend/related-job-detail-navigation.md`; navigation queues no enrichment.
- Deterministic similarity uses semantic score, governed Skill overlap, and
  freshness with stable tie breakers and title deduplication.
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
| Source embedding is missing | Deterministic service may return an empty list |
| Usable AI snapshot response has null optional score fields | Preserve saved order/reasons and AI label; render no score badge |
| Similarity response has finite combined_score, including zero | Render the rounded numeric percentage |
| Similarity combined_score is missing, null or non-numeric | Show Score unavailable without inventing a percentage |
| Fixture copies differ | Contract test fails |

## 5. Good / Base / Bad Cases

- Good: Job Detail shows governed Python and an AI-ranked related role with a
  concise reason.
- Good: AI ranking shows its saved explanation with no numeric relevance; a
  later stale-input similarity fallback displays its actual scored percentage.
- Base: snapshot has no usable row, so deterministic similarity is shown.
- Bad: issue an LLM call while opening Job Detail.
- Bad: expose internal unresolved evidence as a review action.
- Bad: turn schema `combined_score: null` into `0%` using numeric coercion.
- Bad: claim Source intelligence current solely because `ai_enriched_at` exists.

## 6. Tests Required

- Backend tests cover schema/fixture parity, governed Skills, export,
  embeddings, snapshot ordering, replacement, deleted targets, and fallback.
- Real PostgreSQL Source lifecycle tests cover title/Description and attribute
  changes, historical hashes, missing evidence, preloaded ORM refresh, unchanged
  metadata, and no extraction on reads. Source AI browser retry asserts the
  resulting Summary, governed Skills and AI-ranked reason in Job Detail.
- Frontend tests cover the three exact Related Jobs labels and absence of
  secondary operations or unresolved-evidence panels.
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
  ? `${Math.round(score * 100)}%`
  : 'Score unavailable';
```
