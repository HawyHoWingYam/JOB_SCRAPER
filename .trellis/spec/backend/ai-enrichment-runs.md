# Unified Job AI Enrichment Contracts

## 1. Scope / Trigger

Use this contract when changing Job-enrichment selection, execution, Skills,
Related Jobs ranking, monitoring, retry, stop, or `/api/ai` endpoints. Company
enrichment is separate.

History/detail membership projection follows
[AI Run History Metadata](./ai-run-history-metadata.md). Default commands and
service callers retain complete frozen membership. Explicit exclusion summaries
use independent `include_excluded_job_ids=false`; default nested membership stays
complete. API Monitor/Overview defer already-unsent run JSON locally. Group facts,
source root authority and paged outcome identity follow the linked metadata spec.

Overview counter snapshots follow the scenario at the end of this document.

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
JobInsightExtractor.extract_with_runtime(...) -> CapturedJobInsight
resolve_current_llm_runtime(scope="jobs") -> tuple[LLMClient, dict]
RelatedJobsService.replace_snapshot(...) -> None
RelatedJobsService.recommend_for_job(job_id, limit=5) -> dict
EnrichmentRunService.list_run_item_page_or_none(
    run_id, *, page, page_size, status=None
) -> dict | None
```

```text
GET  /ai/pending/filter-options
POST /ai/pending/preview
POST /ai/runs
POST /ai/runs/{id}/stop
POST /ai/runs/{id}/retry-failed
GET  /api/jobs/{id}/similar
GET  /api/ai/runs/{id}/items[?status=<outcome>&page=<page>&page_size=<size>]
```

Persistence adds one current snapshot per source Job in
`job_related_jobs_snapshots` and zero to five ordered rows in
`job_related_jobs_snapshot_items`. It does not add a second run type.

## 3. Contracts

- One ordinary provider request returns four required sections: non-empty
  `summary`, `experience`, `skills[]`, and `related_jobs[]`.
- Default Job insight resolves a current saved, ready profile per generation.
  Settings API and workers can have separate process-local caches, so generation
  must not rely on Settings refreshing get_llm_client caches. The resolver reads
  effective values/readiness from one AppRuntimeSettings row snapshot, builds its
  local client and returns actual canonical provider/model together. It does not
  mutate global status maps or automatically probe/save a profile.
- The long-lived extractor retains only deliberate llm overrides. Plain extract
  preserves its existing dict shape and one JSON call. extract_with_runtime returns
  insight and captured runtime status belonging to that invocation. The enrichment
  service uses captured context for Skill/Related provenance; never reread global
  status after provider await or store last-call status on the shared extractor.
  A Settings change affects the next generation, including another worker process;
  already-started output keeps its actual model. This does not freeze an entire run.
- Existing extract-only adapters remain compatible through a pre-await status
  snapshot. An explicit client override does not imply a configured provider;
  capture its model only. Invalid/ineligible saved readiness prevents a new provider
  call under the existing runtime policy. No API/DB schema changes are required.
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
- Run item GET has opt-in server pagination. Without page, preserve the exact
  legacy `{items:[...]}` whole-outcome response. Page is an integer>=1; page_size
  defaults50 and must be1..100. Paged responses add total/page/page_size/total_pages
  with exact matched outcome count and at most page_size serialized items.
  Unknown/empty outcome retains the legacy no-match semantics.
- Public item page/size pairs must fit PostgreSQL signed-int64 OFFSET. Reject
  overflow with422 query.page before the service/SQL while preserving every
  representable offset and omitted-page compatibility. See
  [List Read Validation](./list-read-validation.md).
- Read parent existence, scalar outcome count and outer-joined bounded ordered
  item subquery in one SQL statement. Order by position then ID; duplicate
  positions cannot destabilize page boundaries. A missing parent is404, while
  existing empty/out-of-range pages are200 with no items and truthful metadata.
  No run/item mutation, provider call, or reservation change is introduced.
  Fresh metadata and existing PostgreSQL deployments include the measured
  `ix_enrichment_run_items_run_status_position` planner index through the
  idempotent AI enrichment index upgrade; this does not change response facts
  or claim a frozen membership snapshot. Offset pages are current reads, and
  active outcomes may change between page reads.
- Pending posted-date filters reuse `apply_posted_date_filters`, matching
  Browser inclusive stored-calendar dates, NULL behavior and accepted extreme
  dates. See [Posted-date Search](./posted-date-search.md); eligibility,
  reservation and command execution are unchanged.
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
| Saved ready Jobs model changes between extractions, including stale worker cache | Next default generation uses saved new model |
| Settings changes while an old provider request is awaited | Publish valid output with that request's captured old provenance |
| Saved profile changes without a matching passed test | Fail before provider call; prior intelligence remains intact |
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
| No page parameter | Exact legacy items-only response |
| Valid page with matching rows | Bounded stable rows and exact total; ceil(total/page_size) pages |
| Existing run has no matches or page exceeds last page | 200 empty items with total/page metadata, not404 |
| Parent run missing with or without page | 404 Run not found |
| Page<1/noninteger or page_size outside1..100 | 422 normal query validation |

## 5. Good / Base / Bad Cases

- Good: one response maps Python, records an unresolved framework term, writes
  experience, and ranks three supplied candidates in one commit.
- Base: there are no deterministic candidates; enrichment succeeds with an
  empty snapshot and the read side may return no similar Jobs.
- Good: an eligible JobsDB Job has no Source classification path. JobsDB remains
  selectable and a JobsDB-only run requires no all-pending acknowledgement.
- Good: a5000-item outcome returns50 current rows to History and retains its
  total5000; legacy callers can still retrieve all5000 explicitly.
- Bad: apply LIMIT after materializing/serializing the complete outcome, return
  a page's row count as its total, or confuse missing parent with an empty page.
- Bad: hide that Origin because an inner join requires a classification node,
  while the same Job remains eligible for preview.
- Bad: update `job.ai_summary` before discovering that a Related Job ID was
  invented.
- Bad: issue a second provider request to correct Skills or rank Related Jobs.
- Bad: tell an operator to refresh stale output while timestamp-only pending
  selection excludes that Job from every run.

## 6. Tests Required

- Assert exactly one `generate_json()` call and at most ten frozen candidates.
- test_job_insight_runtime.py covers per-call client replacement, explicit plain/
  captured overrides, overlapping contexts, strict validation and cancellation.
  test_settings_insight_runtime_lifecycle.py uses guarded actual PostgreSQL and
  production Settings HTTP/client resolution/publication to prove next-model changes,
  a deliberately stale worker cache, in-flight old Skill/Related model provenance
  and rejection of untested changed profiles. Replace only external clients.
  jobInsightRuntime.spec.js combines native Settings draft test/save/reload with
  actual default generation and public Job reads across dev/build six layouts.
  Hold an old external response, save a tested new model, release and assert exact
  old/new summaries/provenance and one probe/PUT; reads must not generate work.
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
- `test_ai_run_item_pagination.py` uses guarded real PostgreSQL/public HTTP to
  compare complete legacy and concatenated page payloads, duplicate positions,
  all/outcome counts, missing/empty/out-of-range/invalid inputs, one-statement
  reads and at most50 materialized items. Measure payload bytes on a named5000
  fixture; no universal latency or DB scanned-row reduction is implied. Reads
  preserve full19-table snapshots. Original selection/queue/run commands remain
  separate regression suites.
- `test_source_ai_lifecycle.py` proves complete-input Detail/preview agreement
  including Unicode/quotes/backslashes/control characters/full Description tail,
  stale metadata distinctions, current empty selections and explicit replacement.
  `aiOriginWorkflow.spec.js` refreshes through the real existing filtered-run UI,
  verifies two explicit successes and no extraction caused by intervening reads.

## 7. Wrong vs Correct

Bound item reads before materialization and keep empty-parent semantics:

```python
# Wrong: every refresh still reads the whole outcome and loses truthful totals.
items = service.list_run_items(run_id, status)
return {"items": items[offset:offset + size], "total": len(items[offset:offset + size])}

# Correct: bounded item subquery + count + parent outer join share one statement.
result = service.list_run_item_page_or_none(run_id, page=page, page_size=size, status=status)
if result is None:
    raise HTTPException(status_code=404, detail="Run not found")
```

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

Capture generation provenance together with the actual selected client:

```python
# Wrong: Settings may change while this provider call is awaited.
insight = await extractor.extract(**inputs)
provenance = get_llm_status("jobs")

# Correct: this call returns its insight and its own pre-await runtime context.
captured = await extractor.extract_with_runtime(**inputs)
insight, provenance = captured.insight, captured.runtime_status
```

Keep current-profile resolution local to each call. API-side reset_client cannot
invalidate another worker process's cached client.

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

## Scenario: dispatch generation-local runtime preparation

### 1. Scope / Trigger

Both asynchronous Job insight entry points prepare a default saved profile using
synchronous SQL. Dispatch this preparation without changing the selected client /
provenance pair or passing an enrichment ORM Session between threads.

### 2. Signatures

`JobInsightExtractor._resolve_runtime()` is async and returns `(client, runtime)`.
Plain `extract(...) -> dict` and `extract_with_runtime(...) -> CapturedJobInsight`
retain their existing async signatures. `resolve_current_llm_runtime(scope="jobs")`
stays synchronous and owns its Settings session.

### 3. Contracts

- The private seam captures an explicit llm override without default resolution;
  preserve model-only override provenance. Otherwise await existing framework
  `run_in_threadpool(resolve_current_llm_runtime)`. Both entry points use this seam.
- Readiness/effective settings still come from one saved-row snapshot inside the
  resolver. Thread-pool queue submission does not freeze the profile: a save before
  the SELECT executes can be observed by that resolution. Client/model captured
  before the provider await belongs to that generation, including overlapping
  requests. Never replace this with global cached status or mutable last-call state.
- Supported constructors retain fields/lazy SDK state. Return the client to the
  generation's original loop for provider awaits; do not move async transport
  operations to a thread or retain cache locks through a provider request.
- Preparation errors keep ordinary failure/rollback behavior. Cancelling while
  awaiting preparation starts no provider request or retry. A running synchronous
  read may still finish in its thread; cancellation is not SQL termination.
- Thread capacity is finite. This dispatch does not offload every enrichment ORM
  operation or establish responsiveness of every provider's network transport.
  No schema, public payload, readiness/provider policy or whole-run freeze changes.

### 4. Validation & Error Matrix

| Condition | Required result |
| --- | --- |
| Plain/captured default resolver or actual Settings SELECT is held | Async work/ping before release/expiry; preparation thread differs from loop |
| Default preparation has not returned | No provider call yet |
| Cancellation during held preparation | CancelledError, zero provider calls; release/join owned read in test cleanup |
| Explicit llm override | No default resolver; existing plain/model-only captured output |
| Tested model saved before held SELECT executes | Result and stored model provenance use that newly read model |
| Model saved after provider starts | Already-started result retains its selected model |
| Changed untested profile | Existing refusal before provider; prior intelligence preserved |

### 5. Good / Base / Bad Cases

- Good: held runtime SQL leaves Settings usable; save a tested model, release SQL,
  then actual generation publishes matching summary and provenance.
- Base: ordinary extraction returns its original validated shape with one call.
- Bad: directly resolve SQL on the async loop, silently cache an old profile, or
  label an in-flight result from later global status.

### 6. Tests Required

`test_job_insight_runtime.py` covers both held entry points, thread identity,
expiry/pending/no-provider assertions and cancelled preparation. Preserve override,
overlap, invalid result and cancellation-during-provider cases.
`test_settings_insight_runtime_lifecycle.py` holds actual guarded PostgreSQL SQL
for both entry points and checks ping, one SELECT, exact valid response, captured
model and unchanged full Settings row. Supply the normal assignable Skill slice;
strict payload validation must remain enabled.

`jobInsightPreparation.spec.js` holds the actual generation runtime SELECT, then
uses real Settings test/save while it remains held. Verify no early provider call,
saved readiness, release, actual persisted summary/model/public Job read and reload
without generation. Run six layouts on development and production builds with
original Settings, old-provider/new-model and prior held Settings SQL workflows.

### 7. Wrong vs Correct

```python
# Wrong: SQL and construction occupy the asynchronous generation loop.
client, runtime = resolve_current_llm_runtime()

# Correct: resolver owns its session; generation owns the returned pair.
client, runtime = await run_in_threadpool(resolve_current_llm_runtime)
insight = await client.generate_json(prompt)
```

## Scenario: dispatch Job enrichment database phases

### 1. Scope / Trigger

`AIEnrichmentService` is asynchronous but uses synchronous PostgreSQL Sessions.
Job loads, expired ORM identity access, input capture, recommendation/Skills SQL,
publication, rollback and owned close must leave its loop available.

### 2. Signatures

Public `enrich_job(job, db)`, `enrich_job_id(id)`, `enrich_job_ids(ids, on_progress)`,
`enrich_batch(...)` and `enrich_unenriched(limit, on_progress)` stay async with their
existing dictionary results. Private synchronous `_prepare_job(...)` returns the
immutable `JobEnrichmentInput` and plain prompt arguments or an exclusion result;
`_publish_job(...)` performs the complete validation/fence/write/commit phase.
Both use shared `app.utils.async_work.run_sync_step`.

### 3. Contracts

- Give one invocation exclusive Session use. Sequential worker phases may run on
  different framework threads; never access that Session/its ORM objects from the
  loop or another invocation while a phase is active. Session construction opens
  no connection; dispatched selection/rollback/close owns actual database I/O.
- Capture identity in a worker too: `job.id` may be expired and execute SQL.
  Evidence uses frozen read-model values, not live ORM authority across awaits.
- Capture all prompt SQL and release the read lock before awaiting the extractor.
  Provider extraction stays on the original loop. Captured and extract-only
  adapters retain their respective per-call provenance and exactly one call.
- Publication validates again, refreshes and locks the current Job, compares the
  original evidence and operator-authority snapshot, and retains the existing one
  commit for Summary, Experience, Skills, Related Jobs and Manual freshness.
  Recreate the stateless Skill writer on that same Session inside publication.
- `run_sync_step` drains an already-started worker before cancellation propagates.
  Cancellation then rolls back in another owned phase; owned ID/batch entry points
  await close in `finally`. Repeated cancellation cannot close a Session while its
  worker is active. Cancellation during provider await publishes nothing.
- A publication already running can still commit after cancellation is requested.
  Cancellation is not SQL termination or a promise of rollback of committed work;
  never start another provider call or report a cancelled task as success.
- Preserve legacy missing-ID result, missing-ID batch progress/counts, ordering,
  delay and unenriched Source-projection predicate. No API, schema, readiness,
  queue, scheduling, security or retry policy changes.
- The run/item transition owner is covered separately by the run execution
  scenario below. The unused API polling helper remains separate. Worker capacity
  is finite; these tests do not establish whole-system latency under saturation.

### 4. Validation & Error Matrix

| Condition | Required result |
| --- | --- |
| Actual capture/publication Job lock held, for each of four origins | Async ping before expiry; SQL thread differs from loop; provider count zero/one |
| Expired borrowed Job identity | Its refresh and all generation SQL execute outside loop |
| Repeated cancellation during load/capture/publication/commit/rollback/close | Phase finishes before one owned close; cancelled task stays cancelled |
| Cancelled load/capture or invalid response rollback | Zero published mutation; complete table digests unchanged |
| Cancelled already-started publication/commit | Drain transaction; allowed complete commit, no returned success |
| Cancelled provider on borrowed Session | Rolled-back read transaction; prior rows unchanged |
| Job evidence changes during provider | Existing `job_evidence_changed`, prior outputs retained, explicit retry only |

### 5. Good / Base / Bad Cases

Good: a held publication read leaves Settings refresh available and publishes the
captured model once released. Base: a normal unified response returns the same
result and atomic outputs. Bad: dispatch only the first SELECT while later lazy
loads/commit/close occupy the loop, or cancel a worker and immediately close its
still-active Session.

### 6. Tests Required

`test_job_enrichment_dispatch.py` uses guarded real PostgreSQL, held production SQL,
thread identity and expiry checks, repeated cancellation through six phases,
complete table-digest preservation, expired borrowed identity, provider cancellation,
missing-ID batch progress and legacy selection. Preserve unified, Source/Manual
evidence/lock/retry, runtime/provenance, Run and queue snapshot regressions.

`jobEnrichmentDispatch.spec.js` uses the owned `job_enrichment_dispatch_smoke_api.py`
fixture to hold actual capture/publication SQL while native Settings refreshes,
then checks exact actual publication/provenance and public Job reads. Run both dev
and production alongside `jobInsightRuntime.spec.js` (six layouts with model
test/save during an older in-flight provider call). Only external clients are
controlled. It does not exercise every run transition or live paid provider.

### 7. Wrong vs Correct

```python
# Wrong: the async caller blocks, then cancellation may release an active worker.
inputs = self._prepare_job(job, db, results)
await run_in_threadpool(self._publish_job, job, db, ...)

# Correct: complete phases finish before the owning coroutine can release Session.
prepared = await run_sync_step(self._prepare_job, job, db, results)
captured = await extractor.extract_with_runtime(**prepared[1])
await run_sync_step(self._publish_job, job, db, ...)
```

## Scenario: serialize and drain AI run execution

### 1. Scope / Trigger

`EnrichmentRunService.execute_run` and the production worker's
`enrichment.run.requested` branch use a synchronous shared run Session. Complete
run phases execute off-loop and fatal/cancelled orchestration owns all siblings
until their cleanup ends.

### 2. Signatures

`await execute_run(run_id, enrichment_service=None, *, claim=True) -> EnrichmentRun`
retains its public signature/ORM result. Synchronous `_prepare_execution(run_id,
claim=...)`, `_prepare_item_execution(run_id, item_id, job_id)`,
`_finalize_execution(run_id)` and `_fail_execution(run_id, error_message)` own
complete SQL phases. Existing synchronous claim/start/finish/exclusion/Stop/retry
methods remain synchronous for other callers.

### 3. Contracts

- An invocation-local asyncio lock serializes every operation on the shared run
  Session, holding ownership through `run_sync_step` cancellation drainage. Give
  one invocation exclusive use of that Session; this lock does not coordinate
  unrelated invocations supplied the same Session.
- Preparation preserves claim/claim=False behavior and snapshots plain item/job
  IDs and current concurrency. Never retain expired ORM items as async queue data.
  Preflight includes Job/evidence/title/exclusion and start transition in one
  owned phase. Independent `enrich_job_id` item Sessions retain provider overlap.
- Original atomic transitions/counts, successful `job.enriched` outbox events,
  exclusions, cooperative Stop, failed-only retry and waiting promotion remain.
  No scheduling, readiness, API, schema, security or retry policy changes.
- Keep explicit task references and shield the initial gather from parent
  cancellation. On fatal error/BaseException, cancel remaining children once,
  then `await_owned(gather(..., return_exceptions=True))` before rollback/failure
  marking/close. Unshielded gather propagates cancellation to children; cancelling
  those children again can interrupt their asynchronous cleanup. Repeated parent
  cancellation must not abandon that cleanup or a draining SQL worker.
- Ordinary item exceptions become existing failed-item results; `abort_run`
  exceptions drain siblings, mark the run failed and propagate. Cancellation
  propagates without a terminal-success transition; existing startup recovery
  settles interrupted running items. An already-started transition/publication may
  commit: cancellation cannot kill SQL or undo committed outputs.
- Production run-request handling dispatches claim, complete failure transaction,
  outbox publication and finally close. ACK occurs after normal complete close;
  cancellation/failure before ACK dispatch must not ACK or publish a success continuation. Duplicate
  unclaimable requests keep existing close/ACK behavior.
- Session construction opens no SQL connection and stays with the owner.
  Complete Redis polling/ACK, ingestion/progress, maintenance and async startup
  ownership now follow [Enrichment Worker I/O Ownership](./enrichment-worker-io-ownership.md).
  Started ACK/commits may finish after cancellation; finite pool capacity precludes
  universal latency claims.

### 4. Validation & Error Matrix

| Condition | Required behavior |
| --- | --- |
| Held claim/preflight/start/finish/final PostgreSQL SQL | Ping before expiry, off-loop SQL, ordinary final counts/events |
| Two independent providers active | Configured overlap, maximum one run SQL operation at a time |
| Fatal provider with another cleaning up | Cleanup before mark-failed/close; original exception propagates |
| Repeated parent cancellation during child cleanup | One cancellation signal per child; wait for cleanup/SQL drain before close |
| Cooperative Stop during two provider calls | Finish in-flight, cancel remaining pending item, original counters/events |
| One failed/one excluded item | Correct partial outcome and exact failed-only retry cohort |
| Worker cancelled during generation | Cleanup before close, no publish continuation/ACK, startup recovery available |

### 5. Good / Base / Bad Cases

Good: public Run starts two concurrent Job providers while run SQL is serialized;
monitor reads work during a held transition. Base: an ordinary run completes the
same frozen membership and events. Bad: offload each shared Session operation
without serialization, queue ORM items that another commit expires, or let
gather's first exception close the owner while a sibling still runs.

### 6. Tests Required

`test_ai_run_dispatch.py` uses guarded real PostgreSQL for five SQL holds, repeated
cancellation at those phases, fatal/cancel sibling cleanup ordering, parallel
providers/serial SQL, production worker close/ACK boundaries, Stop and failure/
exclusion/retry counts. Keep original Run, queue, Manual/Source, Job phase,
runtime/provenance and startup recovery suites.

`aiRunDispatch.spec.js` uses real public filtered commands, uniquely prefixed Redis,
the actual EnrichmentWorkerService on the API's async loop, actual Job publication,
monitor/history/item reads and public Job detail. Native console refresh during
each hold retains the accepted receipt and Manual scope. Hold only tagged worker Session
SQL; a public API SELECT with similar text must not consume the hold. Run five
phases at1366/100% and320/200% root text on dev/build. Assert one run command
(preview POST is a read), frozen IDs, off-loop held SQL/ping/monitor, two successful
items with attempt_count1, current public outputs, zero page errors and bounded
main layout. External extraction is controlled; no live provider/ML model,
whole-worker responsiveness, blanket AT or OS zoom claim follows.

### 7. Wrong vs Correct

```python
# Wrong: first exception or repeated cancellation may abandon/interrupt a sibling.
await asyncio.gather(*workers)
db.close()

# Correct: cancel children once and retain ownership through cleanup.
group = asyncio.gather(*workers)
try:
    await asyncio.shield(group)
except BaseException:
    for task in workers:
        if not task.done():
            task.cancel()
    await await_owned(asyncio.gather(*workers, return_exceptions=True))
    raise
```

## Scenario: coherent AI overview counters

### 1. Scope / Trigger

Use when changing `EnrichmentRunService.get_overview` or the Dashboard/Console
overview response. Under PostgreSQL READ COMMITTED, separate count statements
can observe a completion between reads and report a sole run as both active and
completed. Independent HTTP sections still own their own current reads.

### 2. Signatures

`get_overview(*, include_job_ids=True) -> dict` and
`GET /api/ai/overview[?include_excluded_job_ids=false]` retain their fields.
`_job_queue_counts_query()` and `_current_failed_jobs_query()` build reusable
aggregates; public queue and current-failure compatibility helpers execute them.

### 3. Contracts

- One overview SELECT reads the retained corpus, running/active runs, historical
  failed items, current failed Jobs and selected completed run's stored fields
  from one statement snapshot. Fresh HTTP Sessions materialize that run from
  the same SELECT. Additional serializer titles, exclusions and derived flags
  remain separate current reads; the whole serialized endpoint is not atomic.
- Preserve corpus evidence/freshness/Manual-description/reservation predicates.
  Distinct reservations cannot multiply Jobs. `failed_items` counts all failed
  attempts; `failed_jobs` counts retained unenriched Jobs whose latest attempt
  is failed, ordered by created_at then item ID descending. They are different
  populations. The no-failures CASE skips the latest-attempt window at execution.
- Preserve completed/completed_with_failures/completed_with_exclusions selection
  and completed_at/created_at descending order. One-row aggregates and an outer
  join keep empty populations at zero and no completed run at null.
- Preserve query-local membership deferral and default same-Session hydration.
  A compact read does not erase already-loaded membership. Existing Session
  identity-map objects retain their inherited loaded state; do not force
  populate_existing, global expiration or isolation changes for request reads.
- A completion committed after the statement begins can appear on the next
  ordinary READ COMMITTED read. No caller transaction control, locks, cache,
  worker scheduling, schema/index or frontend section ownership changes follow.

### 4. Validation Matrix

| Condition | Required result |
|---|---|
| Empty tables/no completed run | One SELECT, truthful zero counters and null run |
| Completion commits during read | Coherent pre-commit response; next read sees completion |
| Historical retries, tied attempts, deleted/enriched Jobs | Preserve both failure populations and latest-attempt tie-break |
| Compact then default, or default then compact in one Session | Same object, default complete members, previously loaded members retained |
| Normal public response | Same fields, values, selection and compact membership |
| Read-only native recovery/refresh/reload | Correct accepted metrics; full owned database state unchanged |

### 5. Tests Required

`test_ai_overview_snapshot.py` uses guarded real PostgreSQL, two independent
commit barriers, empty/mixed/current/historical failure cases, same-Session
loading and public HTTP parity with all-table digests. Retain queue, Origin,
Run, dispatch, item paging and exclusion-summary consumers. Compare named
baseline/current actual SQL, EXPLAIN ANALYZE, full payloads and timings; fewer
statements do not imply fewer scans or universal latency improvement.

`aiOverviewSnapshot.spec.js` uses owned actual production AI/stats reads at
1366/760/320 and100/200% root text on dev/build, with initial failure/retry,
held retained refresh/failure, recovery and reload. Preserve original Console
monitor/history, Dashboard telemetry and120-item paging flows. Counts with
thousands separators must be checked in their displayed numeric format.

### 6. Wrong vs Correct

Wrong: sequential count/latest-run statements, then advertise an endpoint-wide
snapshot or change isolation to hide concurrent transitions.
Correct: reuse existing predicate builders in one aggregate SELECT, preserve
metadata derivation boundaries, and verify the next normal read observes commit.

## Scenario: measured AI overview latest-run index

`EnrichmentRunService.get_overview()` selects the latest terminal run with one
Top-1 query filtering `completed`, `completed_with_failures`, and
`completed_with_exclusions`, then ordering by `completed_at DESC,
created_at DESC, id DESC`. Fresh metadata owns the partial B-tree index
`ix_enrichment_runs_terminal_completed` on that exact descending order with the
same terminal-status predicate. Existing databases converge through the
idempotent `python -m scripts.upgrade_ai_enrichment_indexes` command.

On an isolated 90,003-row PostgreSQL corpus (72,003 terminal and 18,000
running rows), the latest-run query measured 20.076 ms and 1,452 shared-hit
blocks without the candidate index. With the index it measured 0.016 ms, one
shared-hit block and three shared-read blocks; the plan used an Index Only Scan
and the index occupied 4,882,432 bytes. Three terminal rows tied on both
timestamps and the highest ID remained selected. These are controlled planner
and storage measurements, not universal production latency or write-cost
claims.

`test_ai_overview_latest_run_index.py` proves fresh bootstrap, twice-run
upgrade, predicate/order definition, plan selection, tie-breaking and an
unchanged read-only run snapshot. The index does not change overview counters,
the one-statement snapshot, deferred `job_ids`, run lifecycle, or API payloads.
