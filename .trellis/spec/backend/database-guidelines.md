# Backend Database Contracts

## Scenario: bootstrap the current schema from an empty sandbox

### 1. Scope / Trigger

Use this contract whenever ORM metadata changes or the sandbox is rebuilt. The
application has one current schema. It does not migrate, stamp, downgrade, or
repair an existing database in place.

### 2. Signatures

```python
bootstrap_database(db_engine=engine, metadata=Base.metadata) -> None
repair_employment_type_registry(db_engine=engine) -> EmploymentTypeRegistrySyncResult
clear_database(db_engine=engine, confirmed=True) -> None
```

```text
python backend/scripts/bootstrap_db.py
python backend/scripts/repair_employment_type_registry.py
python backend/scripts/upgrade_company_list_indexes.py
python backend/scripts/sandbox_cutover.py clear-database \
  --artifact <transient-retained.json> \
  --confirm-services-stopped \
  --confirm-destroy-sandbox
```

### 3. Contracts

- Persistent services are stopped before any destructive database action.
- `bootstrap_database` accepts only a database with zero tables. One ordinary
  table, a stray compatibility table, or a schema-history table makes it fail
  without mutation.
- PostgreSQL bootstrap takes the advisory transaction lock, creates the
  `vector` extension, creates `Base.metadata`, verifies exact table parity, and
  converges the seven canonical `employment_types` rows in the same transaction.
- `EMPLOYMENT_TYPE_SEEDS` is the only registry authority. Fresh bootstrap
  rejects unknown Employment Type codes. The explicit repair command is the
  only non-empty-database path: it inserts missing canonical rows, corrects
  canonical labels/order, reports and preserves non-conflicting unknown codes,
  and creates or alters no schema object.
- An unknown code occupying a canonical label or sort order makes repair fail
  and roll back; preserving that row and restoring the canonical registry are
  otherwise mutually impossible under the unique constraints.
- `clear_database` is limited to PostgreSQL databases named `jobsdb` or ending
  in `_test`; the caller must explicitly confirm destruction.
- The sandbox cutover validates the complete retained artifact before calling
  `clear_database`. An envelope hash alone is not sufficient.
- There is no Alembic directory, migration runtime, schema stamp, downgrade,
  compatibility column, or mixed-code deployment path.
- Manual intake schema includes `manual_job_evidence` and
  `manual_job_mutation_receipts`; Companies include `website` and
  `ai_description_updated_at`. `companies.extra_data` and `jobs.search_vector`
  are absent from current metadata.
- `jobs.location` is `TEXT` because Source Job work-location evidence may be a
  complete ordered multi-location display string. `companies.location`
  remains `VARCHAR(255)` and must receive only Company-owned location facts.
- Schema deployment order is `stop -> export -> clear -> deploy complete code
  set -> bootstrap -> import -> verify -> start`.
- Tests that may create or clear PostgreSQL state parse their URL with
  `make_url` and require a database name ending in `_test` before the first
  engine open, DDL statement, or cleanup call.
- Persistence behavior that depends on PostgreSQL UUID, JSON, indexes,
  constraints, or locking uses isolated PostgreSQL `_test` databases. Do not
  add SQLite compatibility shims for those production contracts.

### 4. Validation Matrix

| Condition | Required result |
|---|---|
| Empty database | Create the complete current schema and verify exact parity |
| Empty current bootstrap | Commit exactly the seven canonical Employment Type rows with the schema |
| Any existing table | Fail without creating, dropping, or altering anything |
| Repair sees missing or drifted canonical row | Insert/correct it and remain idempotent on rerun |
| Repair sees non-conflicting unknown code | Preserve and report it |
| Repair sees unknown row occupying canonical label/order | Fail and roll back without schema mutation |
| Metadata/table parity differs after bootstrap | Fail; do not start services |
| Destructive confirmation missing | Refuse the clear operation |
| Retained artifact is incomplete, reordered, malformed, or hash-invalid | Refuse before clearing the database |
| PostgreSQL test database name does not end in `_test` | Fail before connection or mutation |
| PostgreSQL-specific persistence test attempts SQLite | Replace it with an isolated PostgreSQL `_test` suite |
| Old and new application processes overlap | Unsupported; keep services stopped |

### 5. Tests Required

- Bootstrap tests cover empty creation, exact parity, canonical registry
  insertion, real-PostgreSQL persistence, and non-empty refusal.
- Registry repair tests cover missing rows, label/order canonicalization,
  idempotent rerun, unknown preservation/reporting, blocking unknown conflicts,
  and refusal when the table is absent.
- Disposable cutover tests prove Manual evidence/receipts and new Company fields
  survive exact export/import while removed-column values are intentionally discarded.
- `test_job_intelligence_test_safety.py` inventories every PostgreSQL-bound
  suite and proves parsed `_test` checks precede engine creation and mutation.
- `test_company_list_status_index.py` verifies the measured Pending/Ready
  partial indexes, twice-run idempotent upgrade, API result parity and a full
  read-only database snapshot.
- `test_ai_overview_latest_run_index.py` verifies the measured terminal
  latest-run partial index, twice-run AI index upgrade, Top-1 tie selection,
  planner use and read-only run-state invariance.
- `test_sandbox_cutover.py` covers explicit destruction, complete artifact
  validation, and absence of schema-history/version tables.
- `integration/test_sandbox_cutover_rehearsal.py` rebuilds a disposable
  PostgreSQL `_test` database twice and never connects to shared `jobsdb`.

### 6. Wrong vs Correct

```python
# Wrong: silently make an old schema look partly current.
metadata.create_all(bind=connection)

# Correct: reject every non-empty target.
if inspect(connection).get_table_names():
    raise DatabaseBootstrapError("Refusing to bootstrap a non-empty database")
metadata.create_all(bind=connection)
```

```python
# Wrong: use bootstrap as an in-place data repair path.
bootstrap_database(db_engine=nonempty_engine)

# Correct: invoke the narrow registry-only command explicitly.
repair_employment_type_registry(db_engine=nonempty_engine)
```

## Source identity and compatibility lookups

Collected Job and Company rows have source-owned identities:
`(source_site, source_job_id)` and `(source_site, source_company_id)`. The
composite keys are authoritative whenever source fields are available. Repository
recovery after an insert `IntegrityError` must query by that composite key after
rollback; a legacy `job_id` or `company_id` lookup cannot identify which source row
won a race.

The compatibility columns remain globally unique in the current schema and are
still supported for explicit legacy/manual callers. Do not remove those constraints,
rewrite compatibility IDs, or claim that identical native IDs can coexist without a
separately reviewed cutover and backfill plan. The source-aware recovery path must
not fall back to a global compatibility lookup when its source identity is present.

Existing source-aware Job writes also follow the owned skip/error settlement
matrix in [Job Description Search Lifecycle](./job-description-search-lifecycle.md).
An unchanged row still acquires a write lock: owned skips commit/release it, while
caller-owned skips retain it for outer Job/projection/input settlement. Include
the locked read in owned failure cleanup; leave caller savepoint rollback to its
owner.

### Company lookup and insert recovery

**Scope:** `CompanyRepository.get_or_create_company`, `create_company` and the
creation branch of `upsert_company`. Collected ingestion/publication/repair use
`upsert_company(..., auto_commit=False)` inside their owning transaction.

**Signatures:** `get_or_create_company(db, company_data, auto_commit=True)` returns
`(Company, created)`; `create_company(...)` returns a Company; `upsert_company(...)`
retains its existing action strings. No result shape or race-action semantics are
changed by identity recovery.

**Contracts:** A nonblank native `source_company_id` uses its trimmed value and
`normalize_source_site(source_site)`, including the existing omitted-site JobsDB
default. An exact active Source match returns that row. A miss creates rather
than falling through to global compatibility ID or name. The creation boundary
also normalizes the native ID, so insertion and subsequent lookup agree. Input
dictionaries are not modified.

Repository-owned creation failure rolls back before querying the same composite
key. A matching active winner is returned unchanged; no match propagates the
original IntegrityError. `auto_commit=False` always propagates without an explicit
repository rollback or recovery, allowing the outer owner to settle its savepoint
or roll back the entire transaction. Callers without a native Source identity
retain legacy compatibility/name lookup and name-based creation recovery.

| Condition | Required result |
| --- | --- |
| Other Source has the same name | Create a distinct Company with the requested Source key |
| Supplied native ID but omitted Source site | Use JobsDB, with no global-name fallback |
| Actual concurrent insert wins the Source key | Roll back owned failure and return only that active winner |
| Global compatibility collision without Source match | Propagate IntegrityError; retain global unique constraint |
| Deleted row holds the Source key | Propagate; do not resurrect it or select a same-name active row |
| Caller owns transaction/savepoint | Propagate failure; outer owner decides rollback/commit |
| Legacy caller omits native ID | Preserve supported compatibility/name behavior |

**Good/base/bad:** Good recovery associates a Job with the winner's internal UUID
and keeps winner-owned Company facts. Base lookup returns the exact existing
Source row. Bad recovery selects another Source by display name after a conflict,
then persists that foreign UUID into the Job.

**Tests:** `test_company_repository_identity_recovery.py` uses guarded real
PostgreSQL, independent competing Sessions and actual `23505` errors. Assert winner
UUID/facts, no-match/deleted propagation, normalization, legacy behavior, outer
rollback/savepoint and deferred commit. Three Source association cases persist
actual Jobs, retain the description outbox event, exercise public detail/search/
CSV routes and compare complete rows of every metadata table before/after reads.
Keep `test_job_repository_identity_recovery.py`, Source ingest, ingest settlement,
worker I/O, collected/Manual lifecycle and parsed database-isolation regressions.

```python
# Wrong after a Source-aware insert conflict: a name is not an identity.
existing = repository.get_company_by_name(db, company_data["name"])

# Correct only when the repository owns the failed transaction.
db.rollback()
existing = repository.get_company_by_source_key(
    db, source_site=source_site, source_company_id=source_company_id,
)
if existing is not None:
    return existing
raise  # Propagate the original insert failure when the Source key has no winner.
```

### Current Source Company updates

**Scope / signature:** `CompanyRepository.upsert_company(db, company_data,
auto_commit=True) -> (Company, action)` retains `created`, `updated`, `skipped`.
This applies to existing collected Company facts, including the caller-owned
ingest/publication/repair transaction. Ordinary lookup and creation recovery do
not acquire this write lock.

**Contracts:** Validate and normalize the native Source key before access. For
an existing active row, use `populate_existing()` and `FOR UPDATE OF companies`
before comparing incoming facts. A plain ORM query may return the Session's
cached attributes despite another committed update; that can falsely skip an
authoritative incoming value. Reload also preserves current omitted website/AI
facts instead of returning stale cached Company content.

Hold the same row lock through comparison, flush and the owning transaction.
With `auto_commit=False`, both updates and skips retain it for subsequent
Job/projection/settlement and outer commit/rollback. Do not commit or explicitly
roll back that caller's transaction. With `auto_commit=True`, commit successful
existing-row updates **and skips**, then refresh before return. An unchanged row
still acquired a lock, which must not remain held in the owned Session. Failed
owned operations roll back a still-open failed transaction and propagate the
actual exception. Rollback cannot undo facts committed before a later refresh
failure. A missing row keeps the source-aware creation recovery contract above.

| Condition | Required result |
| --- | --- |
| Cached old row, another Session committed different name | Reload and apply incoming name; do not report a false skip |
| Current website/AI facts omitted by Source payload | Preserve and return current facts |
| Caller-owned unchanged or updated Source Company | Competing write blocks on actual Company PID until outer settlement |
| Outer rollback | Revert tentative Source facts and release Company lock |
| Owned unchanged Company | Commit/release acquired lock; another NOWAIT writer succeeds |
| Actual update compatibility conflict, owned transaction | Propagate23505, roll back failed transaction, retain prior facts |
| Same conflict in caller-owned savepoint | No explicit repository rollback; outer owner can continue/commit |
| Ordinary Source lookup while another owner locks the row | Read remains unlocked |

**Good/base/bad:** Good writes reload the current Company, preserve omitted facts
and associate the Job under the same outer transaction. Base exact unchanged
inputs skip with the correct owner's lock lifetime. Bad compares a stale cached
name, commits a false skip, or releases a caller's lock before its Job is written.

**Tests:** `test_company_repository_identity_recovery.py` exercises independent
Sessions, a minimized name-only repro, actual blocking PIDs for skip/update and
commit/rollback, owned NOWAIT release, real update errors/savepoints and unlocked
reads. Three Source update cases persist Jobs/outbox then verify public detail,
search/CSV current Company facts and complete-table read equality. Keep child175
creation identity, Job recovery, Source ingest, real Redis settlement/worker,
collected/Manual lifecycle and parsed database-isolation regressions.

```python
# Wrong: cached attributes may make an incoming change look unchanged.
existing = db.query(Company).filter_by(source_company_id=native_id).first()

# Correct inside the Source writer, with the lock kept by its transaction owner.
existing = (
    db.query(Company)
    .filter(Company.source_site == site, Company.source_company_id == native_id,
            Company.is_deleted.is_(False))
    .populate_existing()
    .with_for_update(of=Company)
    .first()
)
```
