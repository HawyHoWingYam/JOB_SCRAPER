# Source Job Attribute Contracts

## Scenario: Preserve and project source-owned Job classifications and employment evidence

### 1. Scope / Trigger

Use this contract when changing JobsDB, CTgoodjobs, or OfferToday parsing;
collected-Job writers; Source Classification or Employment Type persistence;
Job response/filter APIs; the Job Browser filter consumer; or historical rebuild
inspection.

Source Classification Paths belong to one external Source and remain the only
Job classification hierarchy exposed by the product. Paths from different
Sources are never combined into a project-owned hierarchy. Employment Type is
the governed seven-code attribute; Work Arrangement and working-day labels
remain separate evidence.

Manual Entry is an origin, not an external Source. Manual Jobs use
`ManualJobEvidence` and `JobEnrichmentEvidence`; they must never be admitted to
these projection tables or given fabricated Source classification identities.

### 2. Signatures

The executable Module boundary is:

```python
SourceEvidenceAdapter.extract(payload, *, provenance, ...) -> SourceJobAttributeEvidence
SourceJobAttributes(db).project(job_id, evidence) -> ProjectionResult
SourceJobAttributes(db).get(job_id) -> SourceJobAttributesView
SourceJobAttributes(db).build_filters(
    query,
    source_classification_ids=[...],
    employment_type_codes=[...],
) -> Query

reconcile_employment_type_registry(
    connection,
    *,
    allow_unknown_codes=True,
) -> EmploymentTypeRegistrySyncResult
```

Collected writers use:

```python
job, action = JobRepository().upsert_source_job(
    db,
    job_payload_without_legacy_source_attributes,
    auto_commit=False,
)
SourceJobAttributes(db).project(job.id, source_attribute_evidence)
db.commit()
```

Public reads and filters are:

```text
GET  /api/jobs/filters
GET  /api/jobs/search?source_classification_ids=...&employment_type_codes=...
POST /api/jobs/search
python backend/scripts/inspect_source_job_attributes.py --format json|human
```

Historical recovery uses:

```python
SourceJobAttributeRebuildInspector(db).inspect(job_ids=None) -> SourceJobAttributeRebuildReport
SourceJobAttributeRebuildInspector(db).recover(job_ids=None) -> tuple[RecoveredSourceJobAttribute, ...]
```

Persistence is owned by `job_source_attribute_projections`,
`job_source_classification_paths`,
`job_source_classification_path_nodes`, `job_source_employment_labels`,
`job_employment_types`, and the seven-row `employment_types` registry.

### 3. Contracts

#### Evidence and normalization

- Adapters emit every semantic Source Classification Path and every Source
  Employment Label in source order before scalar canonicalization can discard
  arrays. Array position never implies Primary.
- A Primary path requires an explicit upstream signal and a non-empty
  `primary_basis`. At most one path for a Job may be Primary.
- The governed Employment Type codes are `full_time`, `part_time`,
  `permanent`, `contract`, `temporary`, `internship`, and `freelance`.
  Unknown labels, `Other`, `N, A`, remote/hybrid/on-site, and working-day
  values map to no governed type.
- Malformed employment items are retained only as fixed bounded markers such
  as `<malformed:null>` or `<malformed:array>`. Never serialize the malformed
  object, array contents, cookies, sessions, or secrets into evidence rows.
  Markers have no lookup key, mapping, or governed Employment Type.
- CTGoodJobs detail collection preserves typed evidence across the production
  `parse_detail_page -> merge_ctgoodjobs_job -> build_ctgoodjobs_canonical_job`
  boundary. Merge prefers detail evidence and uses listing evidence only when
  detail evidence is absent; it must not rebuild an allowlisted payload that
  silently drops `source_attribute_evidence`.

#### Transactions and persistence

- `EMPLOYMENT_TYPE_SEEDS` is the single authority for the seven governed codes,
  labels, and sort order. Bootstrap and explicit repair call
  `reconcile_employment_type_registry()` inside caller-owned transactions; the
  registry boundary never commits independently.
- Existing canonical codes are corrected to the authoritative label/order.
  Unknown codes are preserved and reported unless they occupy a canonical
  unique label/order, in which case the whole reconciliation fails.
- Every collected writer calls `upsert_source_job(..., auto_commit=False)` and
  `SourceJobAttributes.project(...)` on the same `Session`, then the outer
  writer commits once. Projection flushes but never commits.
- Async ingestion dispatches complete persistence or invalid-payload settlement
  phases before ACK; see [Ingest Worker I/O Ownership](./ingest-worker-io-ownership.md).
  Session close follows started-work drain. Source upsert/evidence replay does
  not establish exactly-once crawl metrics or dead-letter delivery on reclaim.
- Exact normalized evidence replay is a no-op and emits no second
  `job.source_attributes_changed` outbox event. Changed evidence replaces the
  projection children and emits one event in the caller's transaction.
- A PostgreSQL path-row lock query that uses `with_for_update()` must use
  `selectinload()` for nullable child/revision relationships. `joinedload()`
  creates an outer join that PostgreSQL rejects as a lock target.
- Collected payloads must omit legacy `employment_type` and scalar Source
  classification/subclassification keys. `create_job` and `upsert_job` are
  retired generic repository writers; `POST /api/jobs` returns
  `410/COLLECTED_JOB_CREATE_RETIRED`. `POST /api/jobs/manual` remains the
  explicit manual-only path.
- A Job owns one Source. Node IDs use `<source>:<opaque-token>`. Classification
  paths preserve the source-native evidence captured with the Job and do not
  depend on a current classification row. Deleting a Job cascades its projection.

#### Reads, filters, and compatibility

- Job responses expose `source_classification_paths[]` and
  `employment_types[]`; detail responses additionally expose ordered
  `source_employment_labels[]`. Missing evidence is `[]`, never a fabricated
  scalar or path.
- `source_classification_ids[]` and `employment_type_codes[]` use OR within
  each field and AND across fields. Display labels are not authoritative keys.
  `GET /jobs/filters` returns Employment Types as `{code,label,order}`.
- Legacy filter metadata keeps its default retained-Job type membership. Manual
  create/edit instead requests `include_all_employment_types=true`, which reads
  the ordered registry without requiring any Job assignment. This additive flag
  keeps locations and the existing classification false flag unchanged. A fresh
  installation can select all seven bootstrapped types before its first Job;
  no client seed or schema change is needed. Contextual Browser facets retain
  their independent complete-catalog/count contract.
- Complete filter metadata and contextual facets share the retained column Query
  in `app.search.classification_catalog`, including the UUID tie winner and full
  local breadcrumb. The Manual false flag still skips classification work; see
  [Retained classification catalog reads](./classification-catalog-reads.md).
- Classification membership matches any retained node on any path/depth;
  separate layers may match different paths of the same Job. The read predicate
  must keep the path/node composite Source relationship and remain Job-scoped
  when callers already join paths. Keep membership inside `EXISTS` so selected
  columns, counts and window totals never fan out into repeated Job rows.
- `build_filters` strips/deduplicates supplied IDs and skips an empty ID set.
  It owns no deletion/origin predicate or transaction operation. Public query
  construction excludes deleted Jobs; directly scoped callers may include a
  matching deleted Job. Manual origin alone cannot match absent Source evidence.
  AI pending selection has separate position/Manual eligibility rules.
- `FilterPanel` accepts contextual facets `{id,label,count}` where `id` is the
  governed code, legacy metadata `{code,label,order}` and legacy strings. The
  same normalized governed identity owns selection/removal and direct
  `employment_type_codes` multi-value submission. Legacy strings alone use the
  deprecated `employment_type` recognized-label adapter. Do not require a
  `code` member on the actual `JobSearchFacetOptionSchema` or create another
  label-equality predicate. See [Browser filter recovery and reflow](../frontend/browser-filter-recovery-reflow.md).

#### Read-only rebuild inspection

- The inspector selects the newest usable staging detail payload, then staging
  listing payload, then `Job.raw_data`; legacy scalars are comparison evidence
  only and never reconstruct discarded arrays.
- Staging lookup deduplicates `(source_site, source_job_id)` keys in stable Job
  order and queries them in batches of at most 100 composite keys. Batch results
  are merged before the existing per-key freshness/UUID tie-break selection.
  Never emit one whole-corpus composite `IN` statement: PostgreSQL can raise
  `StatementTooComplex` before any evidence is inspected.
- Each per-Source report includes recoverable Job/path/label totals, mapped and
  unknown labels, explicit Primary paths, evidence-source and path-count
  distributions, ambiguity, legacy conflicts, missing evidence,
  provenance-limited Jobs, malformed Jobs, and an unrecoverable-cause
  distribution.
- Unrecoverable causes are `malformed_source_attribute_evidence`,
  `parser_discarded_to_legacy_scalars`, or `no_preserved_evidence`.
  `unrecoverable_jobs` and `provenance_limited_jobs` intentionally overlap.
  Marker evidence increments `malformed_jobs` but not
  `unknown_employment_labels`; ordinary unmapped strings still increment the
  unknown count.
- The CLI has no apply/execute mode, performs zero writes, and emits
  deterministic JSON or human output.

### 4. Validation & Error Matrix

| Condition | Required result |
|---|---|
| Adapter evidence Source differs from the Job | Reject before projection writes |
| Primary has no non-empty basis or evidence has multiple Primaries | `ValueError`; no partial writes |
| Collected payload contains any legacy Source Job Attribute key | `ValueError` before database access |
| Authoritative ingest has no typed `source_attribute_evidence` | `InvalidIngestPayloadError(reason="missing_source_attribute_evidence")` |
| CTGoodJobs detail evidence is present before merge | Preserve the exact detail payload through canonical construction; do not fall back to listing evidence |
| CTGoodJobs detail evidence is absent but listing evidence exists | Preserve the listing evidence; ingest remains responsible for typed validation |
| Generic `POST /api/jobs` is called | HTTP 410 with `COLLECTED_JOB_CREATE_RETIRED` |
| Manual Job is projected through `SourceJobAttributes.project` | Forbidden boundary violation; use Manual evidence instead |
| Unknown Employment Type code or unrecognized legacy label filter | HTTP/Pydantic 422 validation failure |
| Exact evidence replay | `changed=false`; no duplicate outbox row |
| Canonical Employment Type row is missing or drifted | Shared reconciliation inserts/corrects it atomically |
| Unknown Employment Type code is non-conflicting | Preserve and report it; never silently govern or delete it |
| Unknown code occupies canonical label/order | Fail reconciliation; roll back the caller transaction |
| Malformed bounded label marker | Retain evidence, map no type, count malformed but not unknown |
| Historical lookup exceeds 100 distinct Source keys | Issue multiple bounded read-only staging SELECTs and merge to the same deterministic report/recovery result |

### 5. Good / Base / Bad Cases

- **Good:** a JobsDB listing with two classifications and `Full-time` plus
  `Permanent` persists both paths, both raw labels, two governed codes, and one
  outbox event in the Job transaction.
- **Base:** CTgoodjobs has one crawl-context root path and no explicit Primary;
  it remains a valid root-only path.
- **Good:** rebuild finds a newer malformed detail payload and an older usable
  detail payload. It reports the Job recoverable and malformed, records
  `staging_detail_payload`, and performs no writes.
- **Good:** a 17,596-Job dry run issues bounded composite-key staging lookups,
  preserves every core/raw fingerprint, and produces the same deterministic
  evidence result as a smaller input.
- **Bad:** a writer comma-joins employment labels or selects
  `classifications[0]` before evidence extraction. Historical arrays become
  unrecoverable.
- **Bad:** a UI sends a display label into a new direct SQL equality filter.
  This creates a second filter authority beside governed codes.
- **Bad:** add `manual` to a Source check constraint to make a Manual Job pass
  Job enrichment. This destroys the external-Source identity boundary.

### 6. Tests Required

- `test_source_job_attribute_adapters.py`: complete per-Source arrays, bounded
  malformed markers, governed mappings, Work Arrangement separation, and
  CTGoodJobs parser/merge/canonical evidence transport with detail precedence
  plus listing fallback.
- `test_source_job_attributes.py`: PostgreSQL replacement/replay/concurrency,
  outbox rollback, Primary/source constraints, `CASCADE`,
  OR-within/AND-across filters, API views, deterministic rebuild counters, and
  a forced small-batch assertion that checks bounded parameter counts plus
  cross-batch/cross-Source evidence merging.
- `test_classification_facet_catalog.py`: direct column rows and SQL counts for
  repeated/multi-path membership, Source-qualified token collisions, blank and
  duplicate IDs, absent evidence and caller-owned deletion; exact outer-path
  tuples; legacy GET/structured POST row/page parity and contextual facets;
  cross-path layered search and CSV cardinality; real pgvector semantic/hybrid candidate intersections
  using a controlled query vector and a matching lexical Job without an embedding
  that must be excluded from ranked results/CSV (not model/provider validation).
- `test_source_job_attribute_ingest.py` and
  `test_source_job_attribute_architecture.py`: every collected writer is
  inventoried, projects before commit, cannot use human-governance Interfaces,
  and cannot use retired generic/legacy writes.
- `test_source_job_attribute_api.py` plus the exported detail fixture: stable
  filter/request/response contracts and the retired generic POST error.
- `test_manual_employment_catalog.py` uses actual PostgreSQL/public HTTP on empty
  and partially assigned corpora: authoring receives all registry rows in order,
  while default metadata remains empty/retained-only. Native fresh Manual intake
  selects two previously unassigned types and persists/rereads/exports the Job.
- Empty-schema bootstrap and `integration/test_sandbox_cutover_rehearsal.py`
  verify tables, constraints, indexes, and the seven-code registry in a
  disposable PostgreSQL database ending in `_test`. There is no migration or
  downgrade rehearsal.
- `test_crawl_control_bootstrap.py` covers registry reconciliation and the
  explicit non-empty repair command. `test_source_job_attribute_ingest.py`
  proves an OfferToday detail write can persist both `full_time` and
  `part_time` against the bootstrapped registry.
- `FilterPanel.test.jsx` and `JobDetailModal.test.jsx`: structured option
  compatibility and backend fixture consumption.
- Source-attribute integration coverage preserves the documented 17,596-Job
  PostgreSQL dry-run scale; do not shrink or mock away the database
  statement-shape regression.

### 7. Wrong vs Correct

#### Wrong

```python
job, _ = repository.upsert_job(db, {"employment_type": "Full-time"})
db.commit()
```

This bypasses source identity, projection replacement, bounded evidence, and
the projection outbox event.

```python
# Wrong: rebuilding the CTGoodJobs merge result without its typed evidence.
merged = {"job_id": detail["job_id"], "title": detail["title"]}
```

#### Correct

```python
job, _ = repository.upsert_source_job(
    db,
    collected_payload_without_legacy_attributes,
    auto_commit=False,
)
SourceJobAttributes(db).project(job.id, source_attribute_evidence)
db.commit()
```

```python
# Wrong: duplicate a local seed list in a fixture or operational script.
db.add(EmploymentType(code="full_time", label="Full-time", sort_order=1))

# Correct: consume the governed authority in the caller's transaction.
with engine.begin() as connection:
    reconcile_employment_type_registry(connection)
```

The caller owns one atomic Job/projection/outbox transaction and exact replay
remains idempotent.

```python
# Correct: use the shared detail-first merge rule for evidence as well as fields.
merged["source_attribute_evidence"] = _choose(
    detail_job,
    list_job,
    "source_attribute_evidence",
)
```

#### Wrong: one whole-corpus staging lookup

```python
query.filter(tuple_(source, source_job_id).in_(all_source_keys)).all()
```

This creates an expression and parameter set proportional to the entire corpus;
PostgreSQL can exhaust parser stack depth before returning any row.

#### Correct: stable bounded composite-key batches

```python
source_keys = tuple(dict.fromkeys(source_keys_in_job_order))
for start in range(0, len(source_keys), 100):
    rows.extend(load_staging_rows(source_keys[start : start + 100]))
```

Stable de-duplication prevents redundant queries, every statement has a fixed
upper bound, and the existing per-key freshness selection keeps report and
recovery semantics deterministic.
