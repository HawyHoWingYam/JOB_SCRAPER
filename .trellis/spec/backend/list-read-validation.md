# PostgreSQL Skill Search and Public List Count Validation

## 1. Scope / Trigger

Apply to public AI history list counts and governed Skill search. PostgreSQL
cannot compare plain JSON for whole-row DISTINCT; alias matching must retain
unique Skill membership without asking it to compare the node's labels JSON.
Public integer counts must fit PostgreSQL LIMIT, independently of page caps.
Computed public page offsets use the same signed-int64 domain; see the pagination
scenario below. This validates SQL representability without adding a product cap.

## 2. Signatures

```text
GET /api/ai/runs[?limit=<count>&monitor=<bool>&include_job_ids=<bool>]
GET /api/skills/search?q=<text>[&limit=<count>]
GET /api/skills/categories
```

```python
POSTGRESQL_MAX_LIMIT = 2**63 - 1  # app.api.query_limits
SkillRepository.search_skills(db, query, limit=10) -> list[CurrentSkillSearchResult]
SkillRepository.get_skills_by_category(db, category) -> list[CurrentSkillSearchResult]
```

Public limit queries use `ge=0, le=POSTGRESQL_MAX_LIMIT`. AI defaults None;
Skills defaults10. Repository/service signatures remain unchanged.

## 3. Contracts

- Zero means a successful empty list. Positive representable counts preserve
  existing result shapes and ordered prefixes. AI omitted count is not a new
  bounded policy; it retains all matching runs. No arbitrary product cap,
  clamping, authentication or rate limiter is introduced.
- Invalid integer domains and malformed values produce normal FastAPI422
  validation arrays with `loc=["query","limit"]`, before application SQL. The
  shared frontend client retains that array and readable error/request ID;422
  is not retried as a transient500. Later valid reads use normal fresh sessions.
- Monitor ignores valid limit values for its existing two-slot selection;
  invalid query counts still return422. Default/compact membership follows
  [AI History metadata](./ai-run-history-metadata.md). Commands, queue scheduling,
  item pagination and all internal service callers keep their own contracts.
- Skill search owns a unique node-row SELECT. Restrict taxonomy=skill,
  level=skill, active=true and assignable=true. Match existing trimmed substring
  pattern against English label OR a correlated alias EXISTS with the same
  taxonomy/code. Preserve existing ILIKE/case/wildcard behavior.
- Do not outer join multiple aliases and DISTINCT a selected JSON-bearing
  node. EXISTS avoids duplicate nodes before LIMIT without a JSONB cast/schema
  change. Order by sort_order/code; maintain stable Skill code identity and
  current category-label composition from the existing active tree reader.
- Repository's get_skills_by_category retains its existing10000 internal count.
  No new UI autocomplete, taxonomy curation, unresolved queue, caching or query
  performance guarantee is introduced. Search still reads its current tree.
- Search and categories handlers use `def` because their repository/ORM work is
  synchronous. Installed FastAPI dispatch runs these handlers in its existing
  thread pool; `async def` with a direct repository call blocks the event loop.
  Keep per-request Session ownership and ordinary error propagation, without
  sharing sessions or adding a second executor. Thread-pool capacity is finite;
  this contract is not an unlimited-concurrency/latency guarantee.
- PG fixtures parse a dedicated `_test` database name before engine open and
  require empty-schema bootstrap. `JOB_INTELLIGENCE_TEST_DATABASE_URL` selects
  tests; `API_LIST_READ_VALIDATION_URL` selects the owned native API. Reads keep
  21 relevant table digests, including taxonomy nodes and aliases, unchanged.

## 4. Validation & Error Matrix

| Condition | Required result |
|---|---|
| AI limit omitted | Existing full matching list/default membership |
| Skills limit omitted | Up to10 matching active assignable Skills |
| Either limit0 | 200 with empty runs/skills array |
| Positive count through2**63-1 | Existing ordered prefix/shape |
| Negative count or >2**63-1 | 422 query.limit; no application SQL |
| Noninteger/empty query value | Existing422 query.limit parsing error |
| Valid monitor count including0 | Existing two-slot selection, count ignored |
| Invalid monitor count | 422 query.limit |
| Several aliases match one Skill | One result; do not consume multiple limit slots |
| Alias-only multilingual match | Matching stable ID/name/category |
| Inactive/nonassignable/non-Skill node matches | Omit from search |
| No matched Skills/runs | 200 truthful empty array |
| Skill search/category SQL is held while unrelated async health is requested | Health finishes before the held SQL is released; SQL runs off event loop |

## 5. Good / Base / Bad Cases

- Good: a Skill has two matching aliases; limit2 still returns two distinct
  ordered Skills on PostgreSQL, with original English/category labels.
- Base: limit0 or unmatched criteria return empty without a server error.
- Bad: whole-node DISTINCT over labels JSON, negative SQL LIMIT, silent count
  clamping, arbitrary100 cap, or a SQLite-only proof of PostgreSQL SQL validity.

## 6. Tests Required

- `test_api_list_limit_validation.py` uses real guarded PG/public HTTP for
  negative/overflow/malformed counts on both endpoints, zero/default/positive/
  max counts, exact ordered prefixes/full/compact shapes and monitor semantics.
  Assert zero SQL for invalid counts and valid next-read recovery. Skills tests
  retain labels, alias-only multilingual matching, two-alias deduplication,
  inactive/nonassignable omission and repository/category callers. Record two
  normal search statements; SQL contains EXISTS and no DISTINCT. Snapshot21
  relevant tables before/after error and successful reads.
- Retain current taxonomy, run/queue, paged metadata, response and API
  responsiveness consumers. Test-safety inventory includes the new PG fixture.
- `test_api_responsiveness.py` controls both synchronous Skill repository reads
  and requires health before settlement. The real-PG count suite additionally
  holds the first actual SELECT callback for each Skill endpoint, records thread
  identity and tests health while the hold is still active. Track timeout expiry:
  an async handler may leave its HTTP task pending during dependency cleanup even
  after the SQL blocked the loop until hold expiry. `not task.done()` alone would
  falsely pass that regression. Release in finally, await the original response,
  remove SQL listeners and assert exact real payload/1-or2 statements/21 digests.
- `apiListReadValidation.spec.js` loads real AI inspection and exercises actual
  Skill/AI HTTP reads through the shared browser JSON client.422 carries readable
  validation detail and diagnostic ID with one GET, followed by successful zero/
  default/alias/compact reads. Page2 stays visible; refresh/reload and command
  availability remain correct;21-table snapshots match and no commands/errors
  occur. Run six layouts on dev/served-loaded with explicit current-source owned
  relay. This is an API/client integration check, not a new visible Skill UI.
  It also reads actual Skill categories through the shared client and preserves
  their current ordered labels.
- Original native paging/diagnostic/shrink/recovery/controlled command flows
  remain required. Counts and query shape are not universal latency/plan claims.

## 7. Wrong vs Correct

```python
# Wrong: PostgreSQL must compare every selected field, including plain JSON.
select(CurrentTaxonomyNodeRecord).outerjoin(CurrentTaxonomyAliasRecord).distinct()

# Correct: a unique node row tests whether any relevant alias matches.
select(CurrentTaxonomyNodeRecord).where(
    exists().where(
        CurrentTaxonomyAliasRecord.taxonomy == CurrentTaxonomyNodeRecord.taxonomy,
        CurrentTaxonomyAliasRecord.node_code == CurrentTaxonomyNodeRecord.code,
        CurrentTaxonomyAliasRecord.alias.ilike(pattern),
    )
)
```

```python
# Wrong: negative/overflow counts become database500 errors.
limit: int = 10

# Correct: the public query boundary matches the SQL count domain.
limit: int = Query(10, ge=0, le=POSTGRESQL_MAX_LIMIT)
```

```python
# Wrong: direct synchronous SQL blocks the API event loop.
async def get_skill_categories(db=Depends(get_db)):
    return {"categories": SkillRepository().get_visible_categories(db)}

# Correct: existing framework thread-pool dispatch owns the pure ORM handler.
def get_skill_categories(db=Depends(get_db)):
    return {"categories": SkillRepository().get_visible_categories(db)}
```

## Scenario: validate public pagination offsets before SQL

### 1. Scope / Trigger

Apply to paged Jobs, Companies, Crawl Tasks and AI run items. Positive page and
bounded page_size alone do not ensure `(page - 1) * page_size` fits PostgreSQL
OFFSET. Overflow becomes SQLSTATE22003/database500 unless rejected at the API.

### 2. Signatures

```text
GET /api/jobs?skip=<offset>&limit=<size>
GET /api/jobs/search?page=<page>&page_size=<size>
POST /api/jobs/search {scope, retrieval_mode, page, page_size, include_facets}
POST /api/jobs/search/export {scope, retrieval_mode, page, page_size, include_facets}
GET /api/companies?page=<page>&page_size=<size>
GET /api/crawl-jobs/tasks?page=<page>&page_size=<size>
GET /api/ai/runs/{id}/items[?page=<page>&page_size=<size>]
page_offset(page: int, page_size: int) -> int
query_page_offset(page: int, page_size: int) -> int
```

### 3. Contracts

- `app.api.query_limits.POSTGRESQL_MAX_LIMIT=2**63-1` is the shared SQL count
  maximum. Existing schema/query constraints own page>=1, page_size1..100 and
  their defaults. The pure helper checks the computed offset against that maximum.
- The largest legal page is `MAX // page_size + 1`. Page2**63 with size1 is legal
  because its offset is MAX. Never impose `page<=MAX`, clamp inputs, or cap pages
  to the currently observed population.
- Query adapters emit normal FastAPI422 detail arrays at `query.page`; direct
  Job skip accepts0..MAX and errors at `query.skip`. POST uses the shared
  `JobSearchRequestSchema` after validator; the pair constraint loc is the body
  model, with readable `page exceeds the supported offset for page_size` text.
- Reject before application SQL, services and ranked search/export delegation.
  Fresh valid next reads retain their ordering, totals, scope and response shape.
  Repository/service signatures and internal caller contracts stay unchanged.
- Representable past-last pages still return200 empty rows with exact totals.
  Valid AI missing-parent reads remain404; omitted page retains `{items}`.
  Valid export ignores page as before and exports the matching complete scope.
- This changes no schema, data, command, provider, rate limit or security policy.
  The API accepts PostgreSQL integers beyond JavaScript's safe integer range;
  this does not change browser numeric controls or their representation contract.

### 4. Validation & Error Matrix

| Condition | Required result |
|---|---|
| Computed offset >2**63-1 | 422 before SQL/delegation |
| Largest legal page for size1/20/100 | 200 truthful empty page/total |
| Job skip >2**63-1 | 422 query.skip before SQL |
| Job skip exactly2**63-1 | 200 empty list |
| Legal POST export at an extreme page | Complete matching scope CSV |
| Valid next read after rejected query/body | Normal rows and unchanged stored tables |
| AI page omitted | Legacy items-only shape |
| Missing AI parent with representable offset | 404 Run not found |
| Negative/zero page, malformed input or invalid size | Existing422 lower/type/size validation |

### 5. Good / Base / Bad Cases

- Good: size100 rejects pageMAX//100+2 before SQL and accepts MAX//100+1.
- Base: page1 returns normal rows; a legal past-last page returns empty metadata.
- Bad: accept arbitrary positive Python integers until PostgreSQL raises500,
  reject every page>MAX despite a valid size1 offset, or silently move an invalid
  request to another page.

### 6. Tests Required

- `test_pagination_offset_validation.py` uses a parsed, guarded owned `_test`
  PostgreSQL database before engine creation/empty bootstrap. Check schema,
  four public query APIs, POST search/export in all retrieval modes, exact legal
  boundaries, skip, valid next reads and AI legacy/missing-parent semantics.
  Assert zero invalid SQL/ranked delegation and full-table snapshots unchanged.
  Crawl fixtures require prepared/consumed Dispatch Plan authority, even when
  no worker runs; incomplete bare CrawlJob fixtures fail ordinary projections.
- `paginationOffsetRecovery.spec.js` uses the owned actual API on development
  and built frontends across1366/760/320 at100/200% text. The HTTP matrix covers
  all query boundaries. A transport-changed page sends a real invalid request
  from the loaded Job Browser, which shows readable422 and a copyable request
  ID without automatic retries. Valid search, detail/focus return, applied CSV
  despite later draft, reload and full-table equality complete the visible flow.
  This does not claim all other product screens, browser-safe huge integers,
  provider behavior or universal accessibility conformance.

### 7. Wrong vs Correct

```python
# Wrong: lower bounds cannot prevent computed OFFSET overflow.
page: int = Query(1, ge=1)
query.offset((page - 1) * page_size).all()

# Correct: validate the pair before SQL, while preserving valid huge pages.
offset = query_page_offset(page, page_size)
query.offset(offset).all()
```
