# Unified Job AI Enrichment Contracts

## 1. Scope / Trigger

Use this contract when changing Job-enrichment selection, execution, Skills,
Related Jobs ranking, monitoring, retry, stop, or `/api/ai` endpoints. Company
enrichment is separate.

## 2. Signatures

```python
AIEnrichmentService.enrich_job(job, db) -> dict
EnrichmentRunService.get_pending_filter_options() -> list[dict[str, object]]
source_enrichment_input_fingerprint(job, source_evidence_hash) -> str
source_enrichment_input_fingerprint_expression(source_evidence_hash) -> ColumnElement[str]
JobInsightExtractor.extract(
    title,
    description,
    skill_taxonomy_candidates,
    related_jobs_candidates,
) -> dict
RelatedJobsService.replace_snapshot(...) -> None
RelatedJobsService.recommend_for_job(job_id, limit=5) -> dict
```

```text
GET  /ai/pending/filter-options
POST /ai/pending/preview
POST /ai/runs
POST /ai/runs/{id}/stop
POST /ai/runs/{id}/retry-failed
GET  /api/jobs/{id}/similar
```

Persistence adds one current snapshot per source Job in
`job_related_jobs_snapshots` and zero to five ordered rows in
`job_related_jobs_snapshot_items`. It does not add a second run type.

## 3. Contracts

- One ordinary provider request returns four required sections: non-empty
  `summary`, `experience`, `skills[]`, and `related_jobs[]`.
- Before that request, the recommendation service freezes at most ten real
  candidate Jobs. The result may select zero to five of those exact IDs with
  unique IDs and concise reasons.
- Skill dispositions are `match_existing`, `unresolved`, `generic`, and
  `rejected`. A match must reference an active assignable supplied Skill code.
  Unresolved evidence remains internal and non-searchable; enrichment never
  creates taxonomy nodes.
- The complete response is validated before ORM mutation. The service validates
  again at the transaction seam so an injected extractor cannot bypass the
  contract.
- Job summary, experience, governed Skill projection, internal evidence,
  Related Jobs snapshot, and Manual Job freshness are written in one session
  with one final commit. Any failure rolls back all new outputs.
- Operator-authored Job facts and operator-authored Skill decisions are
  protected from later enrichment.
- Prompt capture refreshes and locks only the Job row for every supported
  origin, then reloads evidence and operator authority. Release this read
  transaction before awaiting the provider so Source repair/upsert and Manual
  intake can commit during generation. Preloaded ORM objects are not authority.
- Manual input fingerprints retain the existing Manual evidence hash. Source
  fingerprints use `source-job-enrichment-input-v1` canonical SHA-256 over Source
  identity, title, full untruncated Description, role-relevant legacy
  classification labels, and Source attribute evidence hash. This does not alter
  the Source attribute hash or reuse the truncated search-document hash.
  Salary/location and AI-derived experience outputs are not prompt fingerprints.
- After response validation and before any mutation, refresh/lock the Job
  again and reload evidence. Require the captured origin, input fingerprint,
  and operator-authored field set to match the current input.
  Changed, missing, or no-longer-eligible evidence discards the complete response
  with `status=error`, `error_code=job_evidence_changed`. Preserve prior
  intelligence; never emit a success event for that discarded response.
- Hold the final `FOR UPDATE OF jobs` lock through the existing single commit.
  This closes the comparison/publication race with Source repair/upsert and
  Manual intake, which take the same lock. Identical facts and unrelated metadata
  changes do not invalidate results. Deleted Jobs cannot publish new outputs.
- Snapshot `source_evidence_hash` and Skill provenance `job_evidence_hash` store
  the captured input fingerprint. Manual values remain compatible. Source
  attribute-only historical snapshot hashes do not prove current prompt facts.
- The discarded response is an ordinary failed run item. Failed-only retry
  starts a new request from current facts; do not automatically call the provider
  again in the original attempt.
- Related Jobs reads prefer a usable saved snapshot. Missing, empty, or
  unusable snapshots fall back to deterministic similarity; reads never call
  an LLM.
- Ordinary run states, preview, Start, Stop, failed-only retry, monitoring,
  history, reservation, and evidence eligibility remain the run authority.
- Pending filter Origins come from the same eligible, pending, nondeleted and
  nonreserved Job population used by preview. Origin belongs to the Job;
  Source classification paths and nodes are optional evidence. A supported Source
  with a valid empty projection still appears with `classification_paths: []`
  and `classifications: []`, as does eligible Manual Entry.
- Build filter options from the pending candidate subquery and outer join paths
  and nodes in one statement. Preserve populated Source-qualified paths and
  labels; never promote legacy scalar labels or invent taxonomy for empty rows.
  Classification-specific filters continue to exclude pathless Jobs.
- Historical successful Jobs are not automatically reset or queued when this
  contract changes.
- Stale/unverifiable successfully enriched Source Jobs are eligible for the
  existing explicit filtered pending run, alongside unenriched Jobs. Verified
  current successes remain absent. Missing Source evidence remains ineligible.
  Candidate counts, options, oldest-first limit and run freezing share the same
  predicate; reservation and all-pending acknowledgement remain unchanged.
- Compare saved Source snapshot fingerprints against current complete input in
  PostgreSQL before count/limit. Python publication and SQL selection share one
  input-field inventory. SQL serializes scalar JSON with sorted keys and compact
  separators, then uses native `sha256(convert_to(..., 'UTF8'))` and hex `encode`.
  Preserve Unicode/escaped contents and the full Description. Do not compare only
  the attribute hash or Python-filter an already limited candidate list.
- Keep stale timestamps and outputs until successful explicit replacement; reads
  never enqueue work. Legacy timestamp-only or attribute-only successes cannot
  prove currentness and may be explicitly refreshed. No separate refresh route,
  automatic re-enrichment or SQLite hash emulation is introduced.

## 4. Validation & Error Matrix

| Condition | Required result |
|---|---|
| Any required response section missing or malformed | Fail item; roll back every new output |
| `match_existing` uses unknown/inactive code | Fail item before mutation |
| Related ID is invented or duplicated | Fail item before mutation |
| More than five Related Jobs or malformed reason | Fail item before mutation |
| Frozen candidate list is empty and result is empty | Successful enrichment with an empty snapshot |
| Saved snapshot has no live target rows | Return deterministic similarity results |
| Manual Job has no description | Exclude as `needs_job_description` before provider call |
| Manual evidence changes while provider is in flight | Fail as `job_evidence_changed`; publish none of that response |
| Source title/full Description/role facts/attribute evidence changes, disappears, or Job is deleted during generation | Fail as `job_evidence_changed`; retain newer facts and prior intelligence |
| Source salary/location changes with identical prompt facts | Publish normally against unchanged input fingerprint |
| Source snapshot has an old attribute-only hash or changed/missing current evidence | Return deterministic similarity without old AI reasons or a provider call |
| Successfully enriched Source has changed input or missing/historical marker with valid current evidence | Include in explicit pending preview/options/run; retain prior output |
| Successfully enriched Source full input matches marker | Exclude from pending selection |
| Manual facts remain identical through another edit receipt | Publish normally against the unchanged evidence hash |
| Manual edit reaches the final publication transaction | Wait for Job lock, then preserve its newer facts as stale intelligence |
| Empty explicit filters without acknowledgement | `422` |
| Eligible pending Source has no path or a path without nodes | Include its Origin with empty classification choices; Origin-only preview retains it |
| An Origin has only missing evidence, enriched, deleted, or actively reserved Jobs | Omit it from pending options and preview |
| A pending eligible Job belongs only to a terminal run | Include it; terminal items do not reserve pending work |
| Manual Job has no description and is the only Manual Job | Omit Manual Entry from pending options |
| Classification-specific filter meets a pathless Source Job | Exclude that Job without fabricating a classification |
| A run already owns the active slot | `409`, `detail.code=active_run_exists` |

## 5. Good / Base / Bad Cases

- Good: one response maps Python, records an unresolved framework term, writes
  experience, and ranks three supplied candidates in one commit.
- Base: there are no deterministic candidates; enrichment succeeds with an
  empty snapshot and the read side may return no similar Jobs.
- Good: an eligible JobsDB Job has no Source classification path. JobsDB remains
  selectable and a JobsDB-only run requires no all-pending acknowledgement.
- Bad: hide that Origin because an inner join requires a classification node,
  while the same Job remains eligible for preview.
- Bad: update `job.ai_summary` before discovering that a Related Job ID was
  invented.
- Bad: issue a second provider request to correct Skills or rank Related Jobs.
- Bad: tell an operator to refresh stale output while timestamp-only pending
  selection excludes that Job from every run.

## 6. Tests Required

- Assert exactly one `generate_json()` call and at most ten frozen candidates.
- Assert all four Skill dispositions, unknown-code rejection, complete
  experience validation, Related Jobs bounds, duplicate/invented IDs, and zero
  candidate success.
- Assert validation failure leaves the previous summary, experience, Skill
  projection, snapshot, and Manual evidence hash unchanged.
- Assert operator-authored Skills survive replacement.
- PostgreSQL HTTP regressions in `test_manual_job_search_lifecycle.py` prove
  preloaded ORM refresh, concurrent Description/title/experience changes,
  Description clearing, identical-facts success, preserved prior projections,
  observed publication lock contention, failed-run reporting and current retry.
- `manualAIWorkflow.spec.js` with `manual_ai_smoke_api.py` exercises real browser
  intake/edit/run monitoring/retry plus PostgreSQL, scoped Redis and the actual
  enrichment worker. Only external extraction is controlled. The canary refuses
  non-`_test` and non-empty databases and never clears shared state.
- `test_source_ai_lifecycle.py` uses guarded real PostgreSQL for all three
  Sources, complete prior-output retention, full Description tail changes,
  deleted/missing evidence, preloaded Job/projection refresh, metadata-only
  success, observed publication locks, and current/historical snapshot reads.
- `sourceAiWorkflow.spec.js` with `source_ai_smoke_api.py` proves real API/Redis
  enrichment worker failure and failed-only retry, real model embedding rebuild,
  and browser Summary, Skills and AI-ranked Related Jobs. Only external insight
  extraction is controlled; no paid request or shared database reset is involved.
- Assert snapshot ordering, replacement, deleted targets, empty snapshot
  fallback, and no provider call on reads.
- Assert ordinary preview/create/retry/stop/evidence eligibility behavior and
  public route inventory.
- `test_ai_origin_filter_options.py` uses guarded real PostgreSQL and public HTTP
  to cover all three pathless Sources, Manual description readiness, empty-node
  paths, mixed multi-path Source identities, classification-specific selection,
  missing evidence, enriched/deleted Jobs, active and terminal reservations, and
  unsupported Origin rejection.
- `aiOriginWorkflow.spec.js` reuses `source_ai_smoke_api.py` to select an explicit
  pathless Origin, preview and create the exact scoped run without all-pending
  acknowledgement, complete actual Redis worker execution, and inspect current
  Summary, Skills and Related Jobs. Successful work leaves pending options.
- `test_ai_enrichment_runs.py` now uses guarded real PostgreSQL with
  `JOB_INTELLIGENCE_TEST_DATABASE_URL`, bootstrap and owned teardown. Enriched
  Source fixtures include matching complete snapshot markers. Retain real FK
  constraints rather than compatibility functions or orphan run-item fixtures.
- `test_source_ai_lifecycle.py` proves complete-input Detail/preview agreement
  including Unicode/quotes/backslashes/control characters/full Description tail,
  stale metadata distinctions, current empty selections and explicit replacement.
  `aiOriginWorkflow.spec.js` refreshes through the real existing filtered-run UI,
  verifies two explicit successes and no extraction caused by intervening reads.

## 7. Wrong vs Correct

### Wrong

```python
job.ai_summary = response.get("summary")
skills = response.get("skills", [])
db.commit()
```

### Correct

```python
validator.validate_result(response, skill_candidates, related_candidates)
job.ai_summary = response["summary"]
skill_writer.replace_job_skills(...)
related_writer.replace_snapshot(...)
db.commit()
```

Required sections never receive permissive defaults before validation.

For pending filter options, use the Job population as the query owner:

```python
# Wrong: optional taxonomy evidence becomes an eligibility requirement.
db.query(JobSourceClassificationPath).join(JobSourceClassificationPathNode)

# Correct: the existing pending candidate query owns Origin membership.
candidates = self._query_pending_candidates(Job.id, Job.source_site).subquery()
db.query(candidates.c.source_site, JobSourceClassificationPath.id).select_from(
    candidates
).outerjoin(
    JobSourceClassificationPath,
    JobSourceClassificationPath.job_id == candidates.c.id,
).outerjoin(JobSourceClassificationPathNode)
```
