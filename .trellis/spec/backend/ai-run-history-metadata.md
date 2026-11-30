# AI Run History Membership Projection

## 1. Scope / Trigger

Apply when changing AI history/detail reads or the run service's loading options.
History uses run metadata and paged outcomes but does not consume the complete
top-level frozen membership array. Preserve that array for default callers,
commands, scheduling and worker execution.

## 2. Signatures

```text
GET /api/ai/runs?limit=20&include_job_ids=false
GET /api/ai/runs/{run_id}?include_job_ids=false
GET /api/ai/runs?monitor=true&include_excluded_job_ids=false
GET /api/ai/overview?include_excluded_job_ids=false
```

```python
EnrichmentRunService.get_run(run_id, *, include_job_ids=True) -> EnrichmentRun | None
EnrichmentRunService.list_runs(status=None, source_type=None, limit=None,
                               *, include_job_ids=True) -> list[EnrichmentRun]
EnrichmentRunService.get_active_run(*, include_job_ids=True) -> EnrichmentRun | None
EnrichmentRunService.list_runs_for_monitor(*, include_job_ids=True) -> list[EnrichmentRun]
EnrichmentRunService.get_overview(*, include_job_ids=True) -> dict
```

Both `include_job_ids` and independent `include_excluded_job_ids` are FastAPI
boolean queries with default true on list/detail. Overview and monitor also
accept `include_excluded_job_ids`; their run-level IDs are always omitted. The
run-item page read has a measured PostgreSQL planner index declared in fresh
metadata and installed by the idempotent AI enrichment index upgrade command;
it does not alter stored membership or add a new environment setting.

The optional list limit preserves omitted=None and explicit0/positive values;
negative/out-of-signed-int64 values return query.limit422 before SQL. Monitor
ignores valid limits but validates their domain. See
[List Read Validation](./list-read-validation.md).

## 3. Contracts

- Omitted/true includes the original top-level `job_ids` array. False omits
  that property, rather than sending an empty array. Every other field keeps
  the same value, including counts, pending gates, failure title and exclusion
  evidence. Exclusion groups still contain their own `job_ids`.
- List filters, limit and descending created_at/ID order remain authoritative.
  Exact run GET keeps ID matching and missing-parent behavior.
- False uses query-local `defer(EnrichmentRun.job_ids, raiseload=True)` before
  executing the run query. Fresh HTTP sessions never materialize this JSON;
  serializers must not access it and trigger another query. Other metadata
  derivation queries remain intact. This is not a fully bounded exclusion read.
- Default service reads load complete membership, including after a compact
  read in the same Session. A compact query does not expunge membership that
  was already loaded in an existing identity-map object. Do not globally defer
  the model column or pass a compact object into command execution.
- Monitor keeps its existing selection and compact response regardless of
  `include_job_ids`. API monitor/overview now request query-local deferred JSON
  for active/terminal/last-completed reads; default service callers still load it.
- History opts out of both membership fields in both effects, including refresh, polling, navigation
  and GET recovery. Paged item requests and Retry/Stop POSTs retain ownership.
- Tests and canaries parse a dedicated `_test` database name before opening
  engines, require an empty schema for bootstrap, and preserve full persisted
  state across reads. `JOB_INTELLIGENCE_TEST_DATABASE_URL` selects the PG suite;
  native `AI_HISTORY_METADATA_API` selects the explicit owned large canary.

## 4. Validation & Error Matrix

| Condition | Required result |
|---|---|
| Omitted/true flag | Legacy response includes full membership |
| False on history/detail | 200; omit only top-level membership |
| Existing empty run + false | 200 metadata; omit membership, retain zero counts |
| Missing exact ID + valid flag | 404, `detail="Run not found"` |
| Malformed boolean | 422 normal query validation |
| Filters have no matching runs | 200, `runs: []` |
| Monitor + either flag | Same monitor selection and omitted membership |
| Fresh compact object's membership accessed | Raiseload error; no hidden lazy query |
| Default service query after compact in same Session | Complete membership loaded |

## 5. Good / Base / Bad Cases

- Good: a5004-member run sends metadata and a50-row outcome page to History,
  while a legacy exact GET still sends all5004 frozen IDs.
- Base: an existing empty run renders its zero outcome and no retry command.
- Bad: fabricate `job_ids: []`, silently remove default exclusion evidence IDs, load full JSON
  before trimming the response, or globally change worker loading.

## 6. Tests Required

- `test_ai_run_item_pagination.py` compares default/explicit true/false payloads,
  actual HTTP byte sizes, initial SELECT columns, ORM loaded state and exactly
  the existing four metadata statements on the5004-member fixture. Check all
  nine lifecycle states, source/status filters and limit/order, empty/missing,
  malformed flags, monitor compatibility, same-Session default hydration and
  full19-table equality. Queue/run/response suites remain regression consumers.
- `AIEnrichmentHistory.test.jsx` checks both compact URLs, retained command
  authority after run GET recovery and exact callbacks without membership.
  Pagination, obsolete delivery and slow/hidden polling tests remain required.
- `aiHistoryMetadataReads.spec.js` uses actual PG/API metadata at six layouts,
  verifies payload parity/bytes, page-only reads, refresh, exact empty selection,
  return/reload, counts/action availability, no commands and19-table equality.
  Original item paging, diagnostic recovery and controlled command consumers
  remain required. Served frontend evidence must identify the owned API relay;
  it does not establish deployment of a shared backend process.
- Measurements establish named-fixture transfer/materialization reduction,
  not a universal latency, scanned-row or all-metadata size guarantee.

## 7. Wrong vs Correct

```python
# Wrong: dropping a response field after the JSON column was already read.
runs = service.list_runs()
return {"runs": _serialize_runs(runs, db, include_job_ids=False)}

# Correct: the query and serializer share the explicit projection.
runs = service.list_runs(include_job_ids=False)
return {"runs": _serialize_runs(runs, db, include_job_ids=False)}
```

## Scenario: explicit exclusion summaries

### 1. Scope / Trigger

Use for Console, History and uncertain-command review metadata. Group facts are
needed; full exclusion member IDs are owned by paged outcome inspection.

### 2. Signatures

`GET /api/ai/runs[/{id}]?include_job_ids=false&include_excluded_job_ids=false`,
`GET /api/ai/runs?monitor=true&include_excluded_job_ids=false`, and
`GET /api/ai/overview?include_excluded_job_ids=false`.
`derive_excluded_summary(db, run_ids) -> dict[str, list[ExcludedDetail]]`.

### 3. Contracts

- New flag omitted/true retains the complete legacy nested `job_ids`. Existing
  `include_job_ids=false` alone still retains them. False omits nested IDs;
  preserve classification ID/name, reason, count and every other response field.
- Aggregate before materialization. First position-zero root per excluded Job
  uses source_order/path-ID order; a path missing position zero is ignored.
  Keep root selection scoped with an excluded-job SQL subquery, not a large
  Python ID list. Join current retained Jobs, including soft-deleted rows.
- Group raw authoritative/scalar ID/name/reason and count items in SQL. Normalize
  and merge returned groups using Python str.strip and independent field fallback,
  including Unicode whitespace. Null/empty reasons use the legacy fallback;
  truthy whitespace reasons remain intact. Duplicate items count individually.
- Group order follows earliest excluded item. Summary uses position then item ID
  for tied positions; legacy only specifies position and has no cross-group tie
  guarantee. Unique-position group order and all group facts remain compatible.
- Transfer/memory scales by distinct raw groups and normalized output groups,
  not membership. Matching items still require scanning/sorting; no constant-work,
  universal latency, truncation, or complete snapshot across separate reads claim.
- Monitor and overview query-local JSON deferral applies even with nested IDs
  enabled. Fresh compact service objects raise on unused membership access;
  default queries rehydrate in the same Session. Already-loaded identity-map
  objects are not expunged. Scheduling, commands and workers retain full defaults.

### 4. Validation & Error Matrix

| Condition | Result |
|---|---|
| New flag omitted/true | Complete legacy nested IDs |
| Only old flag false | Omit top IDs; retain nested IDs |
| Only new flag false on ordinary list/detail | Keep top IDs; omit nested IDs |
| Both false | Omit both; preserve every group fact |
| Invalid new boolean | 422 query.include_excluded_job_ids |
| Empty/no matching runs | Empty groups/list; no fabricated membership |
| Missing exact run with valid projection | Existing 404 Run not found |
| Duplicate positions in different groups | Deterministic summary order; complete counts |

### 5. Good / Base / Bad Cases

Good: 5001 excluded items become eight raw aggregate rows and three visible groups
in the named fixture. Base: empty cohort remains empty. Bad: fetch all item UUIDs
before discarding them, silently truncate groups, or repurpose the old flag.

### 6. Tests Required

`test_ai_exclusion_summary_reads.py`: actual guarded PG/HTTP list/detail/monitor/
overview at0/130/5000, default/true parity, independent projections, source roots,
Unicode/empty-label fallback, whitespace reasons, duplicates/deleted Jobs/order,
SQL result cardinality, unsent JSON columns, same-Session rehydration,422/404 and
complete44-table digests. Keep original paging/run/queue/dispatch consumers.
`aiExclusionSummaryReads.spec.js`: real owned large cohort, dev/build at1366/760/
320 and100/200%, metadata parity/bytes, Monitor/Overview flags, paging without
metadata reread, refresh/empty/return/reload, no command and complete state parity.
Existing metadata/recovery native assertions stay; update only requested projection.

### 7. Wrong vs Correct

Wrong: `_derive_excluded_details(db, ids)` followed by deleting `job_ids`.
Correct: pass `include_excluded_job_ids=False` into the serializer so grouped SQL
facts are loaded directly, while the default branch preserves complete membership.

The compact exclusion-summary predicate is supported by the PostgreSQL partial
index `ix_enrichment_run_items_excluded_run_position` on
`(run_id, position, id) INCLUDE (job_id) WHERE status = 'excluded'`. Fresh
bootstrap creates it from ORM metadata; existing databases install it with the
idempotent `python -m scripts.upgrade_ai_enrichment_indexes` command. The index
removes the status filter from selective run reads and supplies stable item
ordering, but it does not make a broad summary constant-time: PostgreSQL may
still choose a sequential scan when most rows match. The measured regression
keeps full and compact response facts identical and treats the index as a
planner aid rather than a transfer or retention policy.

Run serialization skips exclusion-detail derivation for a selected run when
its persisted `excluded_items` value is the actual nonnegative integer `0`.
Missing, null, malformed or negative values remain eligible for derivation, so
compatibility reads do not silently hide exclusion evidence. This optimization
changes only the zero-exclusion query shape; positive-exclusion full and compact
summaries retain their existing grouping, ordering and membership contracts.

## Scenario: Monitor selection during lifecycle transitions

### 1. Scope / Trigger

Apply when changing `list_runs_for_monitor` or the Console's two selected slots.
A concurrent completion between separate active and terminal queries can select
the same ID twice; the public Monitor decoder correctly rejects repeated IDs.

### 2. Signatures

`EnrichmentRunService.list_runs_for_monitor(*, include_job_ids=True)` and
`GET /api/ai/runs?monitor=true&include_excluded_job_ids=false` remain unchanged.
No schema, index, isolation level, environment or command change is required.

### 3. Contracts

- Select the oldest active ID by created_at/ID ascending and the newest terminal
  IDs by completed_at/created_at/ID descending from one SQL statement. Preserve
  the existing disjoint active and terminal status sets; waiting/unknown do not
  qualify. Use one terminal if active exists, otherwise two. Return active first
  and at most two identities, including successful empty results.
- Reuse an active-ID CTE, SQL CASE terminal limit and bounded UNION ALL of IDs;
  join those IDs to the final ORM query. Label the union's first column `run_id`
  explicitly: its SQLAlchemy Query-derived column key is not implicitly `id`.
- Fresh Sessions materialize selected stored metadata from that statement's
  snapshot. A later READ COMMITTED statement sees the committed transition.
  Preserve inherited identity-map state; do not expire or populate_existing.
  Derived titles, exclusion groups and gates remain separate current reads,
  so do not claim the entire serialized endpoint is one atomic snapshot.
- Default membership stays complete. False uses query-local raiseload deferral;
  compact→default hydrates the same objects and default→compact retains loaded
  membership. Public `get_active_run`, commands and workers keep their owners.
- Console preserves the accepted server slot order, including latest completion
  before a newer-created run. History's list order remains separately owned.

### 4. Validation & Error Matrix

| Condition | Result |
|---|---|
| Active→terminal commit during SELECT | Unique pre-commit slots; next read sees completion |
| Terminal→active commit during SELECT | Coherent pre-commit terminal pair; next read sees active first |
| Multiple active runs or timestamp ties | Oldest created/ID active and deterministic terminal order |
| No qualifying runs, waiting/unknown only | Successful empty list, one selector statement |
| Monitor with valid filters/limit/projections | Existing validation and ignored-filter behavior |
| Fresh false-projection membership access | Raiseload; no hidden JSON query |
| Already loaded metadata in Session | Inherited identity-map behavior; no forced refresh |

### 5. Good / Base / Bad Cases

Good: the sole running run finishes after the cursor executes; the first read
returns it once as running plus the previous terminal, and the next read returns
the completed pair. Base: empty history returns no rows. Bad: select active then
terminal separately and deduplicate in Python, retry a valid read, or relax the
decoder's unique-ID contract to hide the race.

### 6. Tests Required

`test_ai_monitor_snapshot.py` uses guarded actual PostgreSQL and an independent
writer after the reader's first SELECT or WITH statement. Assert the commit
happened, both transition directions at service/HTTP, exact pre-/post-commit
identity/status pairs, all lifecycle sets, ties, one SELECT, membership round
trips and complete44-table read-only digests. Keep run/queue/overview/paging/
exclusion/dispatch consumers. `aiMonitorSelectionSnapshot.spec.js` exercises
actual completion, retained503/retry/inspection/reload on dev/build at six
layouts. Only the explicit test transition may change enrichment_runs; all43
other tables and post-transition44-table recovery state must remain equal.

Named actual baseline/current SQL/plans/payloads establish2→1selector statements
and bounded full-row loading, not universal latency or constant scan work. In the
2026-10-10 fixture, empty and5034-Job medians increase by about0.4ms;10002-run
median improves4.489→3.831ms while the terminal-ID scan/sort remains.

### 7. Wrong vs Correct

```python
# Wrong: READ COMMITTED can observe different lifecycle states in these reads.
active = service.get_active_run()
terminal = separately_query_terminal(limit=1 if active else 2)

# Correct: bounded active/terminal IDs and final metadata share one statement.
selected_ids = active_id_query.union_all(terminal_ids_query).subquery()
runs = db.query(EnrichmentRun).join(
    selected_ids, selected_ids.c.run_id == EnrichmentRun.id
).order_by(active_first, terminal_completion_order).all()
```

## Scenario: measured AI run-item pagination index

Paged `GET /api/ai/runs/{run_id}/items` reads filter by `run_id` and `status`
and order by `position ASC, id ASC`. Fresh PostgreSQL metadata owns
`ix_enrichment_run_items_run_status_position` on
`(run_id, status, position, id)`, and existing databases converge through the
idempotent `python -m scripts.upgrade_ai_enrichment_indexes` command. The
existing partial exclusion-summary index remains separate because it serves a
different compact aggregation projection.

The isolated 90,000-item measurement used one 50,000-item target run with 250
failed rows and four 10,000-item comparison runs. A failed page at offset 100
improved from 3.538 ms / 756 shared-hit blocks without the composite index to
0.086 ms / 10 shared-hit blocks with it after warm-up; the indexed plan read
250 matching rows instead of removing 49,750 rows after the run-only scan.
The cold indexed plan measured 0.118 ms. These are planner-aid measurements
under one controlled corpus, not a universal latency or write-cost guarantee.

The index must not change the legacy unpaged `{items: [...]}` response, exact
page totals, `(position, id)` tie order, missing-parent `404`, existing-empty
`200`, or persisted state. `test_ai_run_item_pagination_index.py` proves fresh
bootstrap, repeated upgrade, plan selection, full/page/empty/missing HTTP
behavior and complete read-only snapshots on a smaller isolated corpus.

The same AI index upgrade also installs
`ix_enrichment_runs_terminal_completed` on `(completed_at DESC, created_at
DESC, id DESC)` for the terminal latest-run selector used by the overview
snapshot. Its partial predicate is exactly the three terminal statuses. This
is a planner aid for the Top-1 metadata read; it does not change monitor slot
selection, item pagination, response fields, or the one-statement overview
contract. The guarded regression is
`test_ai_overview_latest_run_index.py`.
