# Job Browser Search Contracts

## Scenario: Apply layered Job searches with contextual facets

### 1. Scope / Trigger

Use this contract when changing the Job Browser filter UI, layered scope state,
`POST /api/jobs/search`, search retrieval, facet aggregation, pagination, or
same-tab restoration. Stable governed codes remain authoritative; labels are
display data.

### 2. Signatures

```python
JobSearchFacets(db).build(scope: JobSearchScopeSchema) -> JobSearchFacetsSchema
RetrievalService.facets(request: JobSearchFacetsRequestSchema) -> JobSearchFacetsSchema
POST /api/jobs/search {
  scope, retrieval_mode, page, page_size, include_facets
} -> JobSearchResponse
POST /api/jobs/search/facets {
  scope, retrieval_mode
} -> JobSearchFacetsSchema
GET /api/jobs/filters?include_source_classifications=<bool, default true>
  -> FilterOptionsResponse

JobSearchResponse {
  jobs, total, page, page_size, total_pages,
  result_kind: "exhaustive" | "ranked",
  result_limit: int | null,
  ranked_candidate_count: int | null,
  applied_scope, layer_summaries, facets
}

GET /api/jobs?skip=<int>&limit=<int> -> list[JobSchema]

python -m scripts.upgrade_job_embedding_contract
python -m scripts.upgrade_job_search_indexes
python -m scripts.rebuild_job_description_embeddings \
  [--batch-size N] [--limit N]
```

Frontend applied state crosses these seams:

```javascript
normalizeScopeForSubmit(scope) -> { layers }
writeJobBrowserSession(sessionStorage, appliedScope, retrievalMode='lexical', page=1)
readJobBrowserSessionState(sessionStorage) -> {scope, retrievalMode, page} | null
readJobBrowserSession(sessionStorage) -> normalizedScope | null
```

### 3. Contracts

- A scope is an ordered list of layers. Fields are OR within one structured
  filter and layers/filter dimensions are ANDed. Editing replaces the same
  `client_id`; refinement appends a new unique `client_id`.
- Legacy `structured_filters.skills` names resolve by exact English label on
  active level=skill nodes. A supplied nonempty name list with no matches must
  apply `CurrentTaxonomyReader.job_skill_filter(())` (SQL false), never drop the
  dimension. Partial matches keep the known OR subset; absent/empty lists remain
  unrestricted. Preserve explicit skill/technology/category-code precedence and
  unknown-code422. This same predicate owns results, contextual facet candidates,
  ranked candidates and CSV, including legacy GET and restored browser scopes.
- Public page/size pairs and legacy skip fit PostgreSQL signed-int64 OFFSET,
  validated before SQL/ranked delegation. Preserve representable extreme pages
  and valid all-scope CSV exports; see [List Read Validation](./list-read-validation.md).
- Inclusive posted-date windows follow [Posted-date Search](./posted-date-search.md):
  compare stored timezone-free timestamps against naive midnight boundaries,
  keep NULL/open-ended/extreme-date behavior, and share the same predicate with
  pending selection without changing Source intake.
- Active salary_min/max windows compare only stored HKD values across search,
  facets/export and ranked candidates; an absent salary window keeps all
  currencies. Preserve raw units and existing numeric overlap, without FX or
  pay-period conversion; see [Source salary currency](./source-salary-currency.md).
- Every text clause searches Job Description only. Broad, exact, and quoted
  lexical predicates must not read Job title, AI summary, Company name or AI
  description, source classification labels, governed Skill labels/aliases,
  or other display metadata. Structured filters remain independent and may
  constrain those governed dimensions only when explicitly selected.
- Description expression values do not introduce SQL LIKE syntax. Broad terms
  escape literal `%`, `_` and backslash using `_escape_like_fragment`, the import
  alias for `app.utils.sql_patterns.escape_like_literal`, plus an explicit escape
  character. This utility escapes only; Job parsing/normalization stays here.
  Exact/phrase clauses retain existing punctuation/
  whitespace normalization, then escape the normalized authoritative LIKE value
  as well as necessary raw anchors. Preserve substring/case/boundary/parser
  behavior; do not change Skill autocomplete or other endpoint wildcard contracts.
- `_apply_scope_filters(query, scope)` applies the shared retained predicate and
  every layer's Description/structured filters. Result/ranked/export queries
  select `(Job, Company)` with one explicit Company join and source-evidence
  select-in options; serializers consume the Company tuple. Do not add a second
  `joinedload(Job.company)` or substitute the facet-only ID query for tuples.
  `build_lexical_job_id_query` applies the same filters without a Company join.
- Semantic and hybrid compare query vectors only with Description-derived Job
  embeddings whose `document_contract` equals `job-description-v1`. The shared
  producer/query contract lives in `app.search.embedding_contract`; model name,
  dimensions, document contract, candidate bound, and ranked-result bound must
  not be redefined in workers, services, models, or scripts.
- Retrieval owns one concurrency-safe, lazily initialized query model per
  process. Keep request database sessions inside request-scoped services; never
  retain a SQLAlchemy session in the process-level model provider.
- Public lexical and complete internal retrieval reads use cancellation-drained
  synchronous workers before request Session teardown. Preserve gateway HTTP and
  search/CSV contracts; see [Search and Export Worker Ownership](./search-export-worker-ownership.md).
- Semantic returns at most 1,000 database-ranked rows. Hybrid fetches at most
  2,000 semantic candidates, reranks only that bounded window using Description
  text plus semantic/freshness signals, and returns at most 1,000 rows.
  Semantic/hybrid responses use `result_kind="ranked"`, `result_limit=1000`,
  and an observable `ranked_candidate_count`; their `total` is the bounded
  ranked-set size, not an exhaustive relevance claim. Lexical remains
  `result_kind="exhaustive"`.
- In-memory hybrid and similarity reranking must use the shared
  `posted_date_sort_key` for optional `Job.posted_date` values. It converts
  naive and aware values to comparable UTC keys using the existing application
  convention, without changing stored or serialized evidence; a missing date
  sorts after supplied dates when the complete key is sorted descending. Keep
  score, freshness and title precedence, then use the exact internal Job ID as
  the final deterministic tie-breaker so repeated search, pages, export and
  Related Jobs agree even when database/input order changes. The semantic and
  hybrid SQL candidate window uses descending Job ID after cosine distance and
  posted-date ties, so bounded admission keeps the same preferred side of an
  equal-score tie instead of discarding it before Python reranking.
- The semantic/hybrid retrieval proxy treats a successful response that is not
  valid JSON or does not validate as `JobSearchResponse` as an upstream
  contract failure. Public search returns HTTP `502` with
  `detail.code="retrieval_api_invalid_response"` and the stable message
  `Retrieval API returned an invalid search response`; it must not expose raw
  Pydantic or JSON decoder details. Existing non-2xx upstream details and
  unavailable-service `503` responses remain unchanged.
- JobSearchResponse requires distinct parsed UUID Job.id values within its jobs
  page. An after-model validator compares UUID objects, so differently cased
  text for the same UUID also fails validation. Keep row order and every valid
  field unchanged; equal titles, Company names or legacy job_id values do not
  merge distinct internal Jobs. Duplicate upstream IDs use the same existing
  invalid-retrieval502 detail; do not expose raw validator errors or deduplicate
  inconsistent pages. `test_job_search_response_identity.py` covers model UUID
  equivalence and semantic/hybrid valid/invalid HTTP responses. Real PostgreSQL
  ranked/date/search-export regressions must still return distinct saved IDs.
- JobSearchResponse requires nonnegative total/total_pages, positive page and
  page_size, optional positive result_limit and optional nonnegative candidate
  count. Its after-validator requires returned rows <=total and page_size,
  total_pages=(total+page_size-1)//page_size and nonempty page<=total_pages.
  For ranked kind only, total<=each supplied non-null result/candidate bound.
  Invalid upstream metadata follows the existing invalid-retrieval502 detail.
  Preserve sparse pages, empty out-of-range/zero responses and nullable legacy
  ranking metadata; do not infer complete expected page cardinality, compare
  request echoes or require ranked metadata on empty-query exhaustive fallback.
  These are response self-consistency checks, not snapshot isolation. Frontend
  mirrors supplied metadata relationships before correction/state side effects;
  see [Browser result read recovery](../frontend/browser-result-read-recovery.md).
  `test_job_search_response_bounds.py` covers typed contradictions, exact large
  integer page math, legacy/fallback/correction and semantic/hybrid public502.
- Data Explorer page-one applies request `include_facets=false`, commit fresh
  Jobs/total and the successful applied scope first, then start an independent
  `POST /api/jobs/search/facets` refresh. Existing callers may continue using
  atomic `include_facets=true` for compatibility.
- Result and facet requests use independent abort controllers and monotonically
  increasing generations. A new scope invalidates both older lifecycles. Stale
  facets remain visible only for orientation and every governed facet selector
  stays disabled until the latest facet generation succeeds.
- Manual Job forms use the bounded shared client and request legacy filter
  metadata with `include_source_classifications=false`. This skips corpus Source
  path materialization, returns empty `source_classifications`, and preserves the
  observed Employment Type/location options. Default `true` preserves the full
  response; malformed boolean values receive `422`.
- Legacy `GET /jobs/filters` returns active, nonblank raw `locations` as a
  distinct list ordered by `Job.location.asc()` under the database collation.
  The ordering is part of the metadata refresh contract for full and light
  reads; it does not normalize, merge, or otherwise rewrite stored location
  evidence. `location_hierarchy` may continue to apply its own region/district
  presentation ordering.
- Facet retry, pagination, and export use the committed scope and committed
  retrieval mode. A draft mode selector change cannot reinterpret existing
  results. Outside edit mode, Enter performs the visible `New search`
  replacement action; refinement remains an explicit button. In edit mode,
  Enter saves that layer in place.
- Facet failure keeps the successful Jobs and applied scope, reports a local
  accessible error in the filter area, and retries only the facets endpoint for
  the current committed scope. Pagination requests `include_facets=false`, do
  not refresh facets, and retain the latest successful options.
- Each facet removes its own dimension from every layer, preserves text and all
  other dimensions, and counts distinct Jobs.
- When any shared text/nonfacet predicate remains after removing Source,
  Employment Type (both legacy name and codes) and Source Classification fields
  from every layer, `JobSearchFacets` evaluates that common ID scope once in a
  PostgreSQL `MATERIALIZED` CTE. One `UNION ALL` statement counts the three
  dimensions; each residual scope retains only the other facet dimensions from
  every original layer. Keep `COUNT(DISTINCT job_id)`, two independent global
  metadata reads and full zero-count catalogs. An empty count map is a valid
  zero result, not permission to rerun an aggregate. With no common predicate,
  preserve the original three aggregate statements (five reads with metadata).
  Shared-builder taxonomy resolution can add validation/catalog queries; the
  three/five bound describes scopes without those extra reads.
- Source and Employment Type return complete active governed catalogs. Source
  Classification returns only source-qualified paths represented by retained
  searchable Jobs. Company Industry is not a current filter or facet.
- Retained Source Classification catalog metadata uses the first occurrence of
  each ID ordered by path Source, `source_order`, path UUID and node position.
  Labels, depth, parents and breadcrumbs are not globally canonical across
  retained paths. Keep catalog scope independent of contextual count scope,
  including retained zero-count options; exclude deleted Jobs from both.
- `source_classification_catalog_query(db)` in `app.search.classification_catalog`
  is shared by facets and `GET /jobs/filters`. It ranks occurrences in
  SQL and reads complete paths containing at least one globally first ID. Read
  all nodes on those paths, including earlier-seen ancestors: their local labels
  and preceding IDs still supply a new node's breadcrumb/parent. Do not fetch
  every repeated per-Job path or replace this evidence with discovery catalogs.
  The catalog stays one SQL read with no per-ID queries or cache lifecycle.
  Full/light GET shapes, UUID tie policy and measured transfer contracts follow
  [Retained classification catalog reads](./classification-catalog-reads.md).
- Employment facet identity is `id=item.code` in
  `JobSearchFacetOptionSchema`, with no `code` member. Frontend compatibility
  accepts this actual shape plus legacy code metadata, submits governed codes
  and preserves selected-zero removal. Complete expanded/selected path labels
  and local no-match recovery follow
  [Browser filter recovery and reflow](../frontend/browser-filter-recovery-reflow.md).
- Semantic and hybrid facets use `build_semantic_candidate_scope(scope)`, the
  same candidate scope used by result retrieval. The original scope remains
  `applied_scope` for display and restoration.
- Exact lexical predicates may use cheap raw `ILIKE` fragment anchors only as
  necessary `AND` conditions ahead of normalized boundary comparisons. The
  normalized exact predicate remains authoritative; an `OR` anchor would
  broaden search semantics and is forbidden.
- Normal result pages obtain their total with a window count in the ordered
  page query. An out-of-range empty page may issue a fallback count so it still
  returns the true total; page-one zero results return total zero directly.
- The shared lexical/semantic/hybrid card producer adds nullable
  `job_intelligence_freshness: "not_enriched" | "current" | "stale" | null`
  using the one-query page evidence reader documented in
  [Job Intelligence Product Reads](./job-intelligence-product-surfaces.md).
  Keep ordering, totals, ranked limits, other card facts and CSV columns intact.
  Older ranked payloads may omit the field; unknown enum values still fail the
  existing proxy schema boundary rather than becoming fabricated pending state.
- The legacy `GET /api/jobs` list applies `apply_deterministic_lexical_order`
  before `skip` and `limit`. Its total order is
  `coalesce(posted_date, created_at) DESC, source_site ASC,
  source_job_id ASC, id ASC`; soft-deleted Jobs remain excluded and the
  response shape is unchanged.
- An empty result with `total > 0` and requested page beyond
  `max(1, total_pages)` is an out-of-range read. Job Browser refetches that last
  page with the captured applied scope/mode/page size and `include_facets=false`.
  Each correction must strictly lower the page; repeat if results shrink again.
  Commit only the final rows/page/totals. Genuine zero normalizes the UI to page
  one without an additional read. Nonzero empty results that cannot descend
  report `Results changed while loading. Search again to refresh.` and retain
  prior successful rows/scope. Offset reads do not guarantee a frozen snapshot:
  the page and fallback count may observe concurrent collection changes.
- Use `backend/scripts/benchmark_job_search.py` for the read-only warm latency
  gate. It records lexical/semantic/hybrid cold requests, at least three warm
  samples and medians for Jobs and facets, ranked-result metadata, and exits
  non-zero when explicit per-mode budgets are missed.
- Fresh PostgreSQL bootstrap creates `vector` and `pg_trgm`, the Description
  trigram GIN index, and the partial active-row B-tree index
  `ix_jobs_posted_date_active` on `jobs.posted_date` (`is_deleted IS FALSE`).
  Existing sandboxes
  must run the two idempotent upgrade commands; `metadata.create_all()` is not
  an upgrade mechanism. The embedding schema upgrade labels all existing rows
  `legacy`, keeps the database default at `legacy` as a fail-safe against an
  old producer, and only current code explicitly writes `job-description-v1`.
- The active posted-date index is a planner aid for selective and empty date
  windows. Broad windows may still use a sequential scan when that is cheaper;
  application code must not force an index plan or change the inclusive
  calendar-day result contract.
- Description-only embedding rebuild is manually started. It uses keyset
  pagination and per-batch commits, batches model encoding, skips current rows,
  and is safe to rerun. Semantic/hybrid ignore legacy rows throughout rebuild,
  so corpus coverage grows monotonically without mixed document semantics.
- Do not add a filtered HNSW index without proving its returned cardinality.
  In this corpus, a broad `LIMIT 1000` HNSW plan with the current-contract
  predicate returned only 61 rows under the default search breadth, while the
  exact bounded vector path returned 1,000 in a 470.854ms warm median. Correct
  ranked coverage takes precedence over an unnecessary approximate index.
- Hierarchical Source Classification selection covers descendants and removes
  redundant descendant IDs.
  Zero-count options are disabled unless already selected, in which case they
  remain removable.
- Persist a normalized successful applied scope plus its captured retrieval mode
  and final accepted positive page hint
  in version1 `sessionStorage` under `job-browser-applied-scope:v1`. The additive
  `retrieval_mode` is lexical/semantic/hybrid; legacy scope-only entries mean
  lexical, explicit unsupported modes reject the payload. Scope-only read helper
  remains a compatibility projection. Empty successful scope at page1 removes
  the key; unfiltered later pages retain their page hint. Drafts, page rows,
  scroll and per-history-entry snapshots are not persisted. Normalization
  preserves supported hidden backend fields as well as visible FilterPanel fields.
- Bare Jobs entry/restoration rereads complete saved scope/mode/accepted page and
  aligns the visible draft mode. Explicit Source/Skill route seeds use lexical
  and take precedence over stored criteria or an unrelated draft selector.
  Explicit routes start at page1. Automatic entry/restoration and its exact
  retry retain the incoming URL/history (`syncRoute:false`); explicit successful
  user searches still synchronize representable Source/Skill scope. Consume the
  internal synchronization acknowledgement at the next observed route even
  when another route arrives first, so later Back/Forward performs its normal
  read. See [Browser session restoration](../frontend/browser-session-restoration.md).
- A saved session reread exposes complete scope through the existing restored
  draft preview. Failed/unavailable Meaning/Combined keeps every layer for exact
  retry or an explicit reviewed mode change; never silently reread as Keyword.
  Capture normalized first-layer/mode with the result request and clear only
  the matching restored base/latest draft on success. Later edits remain
  unapplied, while captured retry persists its successful original mode.
- Session persistence is optional. `writeJobBrowserSession` and
  `clearJobBrowserSession` catch Storage setter/remover errors so a confirmed
  successful read still clears the submitted draft, completes editing, records
  history, synchronizes its route and refreshes contextual facets. A quota or
  unavailable-storage error must not become a result-read error or trigger a
  retry. Getter/read errors retain the ordinary initial fallback. Stored state
  can remain old when a write/removal fails; this does not promise persistence
  across reload. Explicit route seeds remain authoritative in that case.
- Shared Jobs hashes serialize optional normalized `source_site` (JobsDB,
  CTGoodJobs, OfferToday or Manual Entry codes) plus stable `skill_ids`. Route
  seeds win over previous tab scopes and support in-place changes. Representable
  single-layer source/Skill scopes round-trip; text/other dimensions or multiple
  layers keep the bare `#jobs` and versioned session contract. Normalize source
  codes through one utility for both routes and query/session payloads; Manual
  must survive visible Source selection, applied scope, reload and CSV export.

### 4. Validation & Error Matrix

| Condition | Required result |
|---|---|
| Invalid governed code, negative range, or malformed scope | Pydantic/HTTP 422; keep prior frontend results and applied session |
| Supplied legacy Skill names resolve to no active Skill codes | Empty results and CSV/zero contextual counts; keep applied criteria visible |
| Legacy names partly resolve | OR among matching names; preserve every other dimension/layer |
| `posted_date_from` is later than `posted_date_to` | Pydantic/HTTP 422 with `posted_date_from must be on or before posted_date_to`; do not execute the query |
| `experience_years_from` is greater than `experience_years_to` | Pydantic/HTTP 422 with `experience_years_from must be less than or equal to experience_years_to`; do not execute the query |
| `salary_min` is greater than `salary_max` | Pydantic/HTTP422 with `salary_min must be less than or equal to salary_max`; reject each layer before SQL/ranked delegation/export |
| Active experience filter with `not_specified` and null Job bounds | Treat the Job as inclusive `[0, 1]` |
| Stale or aborted frontend response | Must not replace Jobs, facets, scope, or session |
| Latest Jobs succeed but facets fail | Keep Jobs/scope; disable stale facet controls and offer local retry |
| Older facets finish after a newer scope | Ignore the older payload and loading/error transitions |
| Invalid/unknown session payload version | Named restoration alert and fresh lexical fallback; retain invalid bytes through automatic read/retry |
| Explicit route seed plus saved session | Route scope wins |
| Successful Meaning/Combined scope on bare Jobs reload | Fresh accepted-page read uses saved mode and complete scope; no Keyword substitution or new history entry |
| Legacy scope-only session | Restore Keyword without a migration requirement |
| Explicit unsupported session mode | Named restoration alert and lexical fallback; read does not rewrite stored bytes |
| Failed saved-mode restoration | Full editable restored draft and exact retry; explicit mode change applies only on success |
| Empty successful scope | Load unfiltered Jobs; page1 removes key, later accepted page retains hint |
| Session setter/remover throws after confirmed search | Keep successful scope/results and complete normal transitions; persistence remains best effort |
| Retrieval API returns successful non-JSON or malformed semantic/hybrid payload | Return HTTP 502 with `detail.code=retrieval_api_invalid_response`; keep lexical behavior and upstream non-2xx/503 mappings unchanged |
| Text exists only in Company/title/AI/classification/Skill metadata | No lexical text match |
| Broad `100%` or `snake_case` | Match literal Description text, not `1000` or `snake case` |
| Exact/phrase contains percent | Literal normalized value with boundary rules; embedded anchors cannot broaden it |
| Legacy or unknown embedding document contract | Exclude it from semantic/hybrid candidates |
| Rebuild interrupted after a committed page | Rerun; skip current rows and resume idempotently |
| Old producer omits `document_contract` | Database marks the row `legacy`; never serve it as current |
| Semantic/hybrid broad corpus exceeds bounds | Return bounded ranked set plus explicit ranked metadata |
| Empty out-of-range page with nonzero total | Refetch the latest last page under the same request lifecycle; no false empty state |
| Collection shrinks again during correction | Strictly descend again, preserving applied scope/mode/facets and drafts |
| Empty nonzero response on a page that cannot descend | Actionable changed-result error; retain successful rows and export scope |
| Genuine zero response on any requested page | UI page one and true empty state; no corrective read |

### 5. Good / Base / Bad Cases

- **Good:** select a Source Classification, apply it, add an Employment Type
  refinement, edit the first layer in place, then refresh and restore both
  layers at page 1.
- **Base:** an empty scope returns unfiltered Jobs plus complete zero-aware
  facets; pagination reuses those facets.
- **Good:** semantic results and counts use the same candidate scope while the
  original semantic text remains visible in the applied layer.
- **Good:** a fresh Layer renders Jobs and total, shows “Refreshing filter
  counts…”, then enables selectors only after the matching facet response.
- **Good:** page 4 returns empty with total 49, page 3 then returns empty with
  total 25, and page 2 succeeds. Commit page 2 once without refreshing facets.
- **Bad:** commit an empty page with a nonzero total as `No Jobs Found`, or
  always reset to page one when the latest last page is page two.
- **Bad:** await Jobs and facets as one frontend promise, or let pagination
  launch a facet refresh for an unchanged scope.
- **Bad:** fetch `/jobs/filters` and taxonomy routes independently, then combine
  those options with Jobs from a different applied request.
- **Bad:** restore a Company Industry selector from legacy Company text or stale
  fixture fields.

### 6. Tests Required

- `test_job_search_facets.py`: complete current catalogs, self-dimension
  exclusion, other-dimension intersection, distinct Job counts,
  `include_facets=false`, date boundaries, layered experience overlap, and
  semantic candidate facet scope.
- `test_lexical_company_query_work.py` keeps an explicit original three-aggregate
  build as its parity oracle. Assert one Description predicate/three reads for a
  filtered scope, five reads for no common predicate, duplicate path/Employment
  distinct counts, conflicting layered filters, legacy Employment, zero-valued
  shared ranges, unknown-Skill422 and complete page/CSV equality. Do not inherit
  the optimized build into the oracle. Task-owned old/experimental/current
  measurements preserve exact full JSON and actual PostgreSQL plans; native
  `contextualFacetSnapshot.spec.js` covers qualified selection, paging, detail
  return, applied CSV and reload at760/320 in dev/build.
- `test_legacy_skill_search_scope.py`: guarded PostgreSQL/public lexical and
  internal ranked HTTP, unmatched/inactive/wrong-level/case/alias/blank names,
  partial/multiple/Unicode matches, absent/empty lists, stable-code precedence,
  unknown-code422, layered Source self-exclusion and same-scope CSV. Full-row
  digests stay unchanged. Native `legacySkillScope.spec.js` restores an obsolete
  layered scope through dev/build public gateway HTTP (including ranked internal
  HTTP), shows zero rows/counts, preserves later draft edits, explicitly removes
  the obsolete layer and recovers detail/CSV/reload across six layouts. Only its
  query encoder is controlled; PostgreSQL vectors/filtering/ranking are real.
- `test_literal_job_description_search.py` covers PostgreSQL broad percent/
  underscore/backslash, normalized exact/phrase false-positive traps, Unicode,
  case/C++/parser compatibility, NULL and same-scope facets/CSV. Earlier lexical
  layers stay literal in ranked candidate paths; the last semantic layer keeps
  its meaning behavior. Native `literalDescriptionSearch.spec.js` verifies dev/
  build restoration, draft/detail/export, in-place text edits, zero/reload and
  recovery across all three modes/six layouts with unchanged44-table row digests.
- `test_salary_search_ranges.py` uses guarded owned PostgreSQL/public HTTP to
  reject inverted salary windows in later layers for search/facets/export across
  lexical/semantic/hybrid and legacy GET. Assert zero application SQL/delegation,
  normal readable validation arrays and valid next-read recovery. Keep zero,
  equal, one-sided, inclusive endpoints, empty results, NULL stored-bound behavior
  and layered overlap exactly as before; compare complete current-table snapshots
  around reads/export. This validates numeric window order, not currency or pay-
  period comparability and not an inferred infinite endpoint for a missing bound.
- Native `salaryRangeRecovery.spec.js` restores an invalid older two-layer scope,
  receives actual owned API422 through the dev/built application's shared client,
  exposes/copies its request ID without retry and preserves the old session until
  a successful explicit New search. Real search/detail/CSV/reload then recover
  with current scope and unapplied draft ownership at six layouts. All current
  table snapshots remain equal; no model/provider or shared writes are involved.
- `test_classification_facet_catalog.py`: guarded PostgreSQL full ordered
  metadata, cross-path label/parent ambiguity, order/UUID precedence, repeated
  paths, source-qualified duplicate labels, empty paths, deleted winners,
  next-read freshness, contextual zero/self-exclusion, bounded row transfer,
  public search/detail and exact full-scope CSV. Native
  `classificationFacetWorkflow.spec.js` verifies actual 24/24/14-page traversal,
  detail return/draft/session and all62 CSV rows; `browserFilterReflow.spec.js`
  retains parent/child selection, retry, reload/edit and six-size reflow checks.
- `filterFacetUtils.test.js` and `FilterPanel.test.jsx`: Source Classification parent coverage,
  redundant-child removal, search, counts, selected-zero removal, and stable
  code payloads.
- `jobBrowserScopeUtils.test.js` and `jobBrowserSessionStorage.test.js`: in-place
  replacement, hidden-field preservation, versioned normalization, and invalid
  restoration fallback, quota/setter and empty-scope/explicit-removal failures.
- JobBrowser component storage-failure cases exercise new/refine/edit/remove/
  clear and applied-scope export with a verified throwing session interface.
  `browserSessionStorage.spec.js` uses an explicitly owned evidence API and
  actual PostgreSQL reads/CSV across development/loaded desktop/narrow enlarged
  text. Assert stored rows remain unchanged; storage errors are controlled,
  API reads/export are real. Do not infer provider/model or persistence success.
- `JobBrowser.test.jsx`: replace/refine/edit/remove/clear/discard requests,
  route precedence, accepted-page/legacy-page1 restoration, Back/Forward history
  ownership, stale-response protection, and
  progressive Jobs-before-facets rendering, local facet retry, stale facet
  protection, and pagination with no facets request.
- **Good:** changing Company metadata without changing Description leaves the
  lexical predicate and embedding document/hash unchanged.
- **Good:** deploy schema provenance, replace the embedding worker, rebuild in
  batches, then replace retrieval-api; partially rebuilt coverage is honest
  because only current-contract rows are ranked.
- **Bad:** change only the embedding document builder while semantic queries
  continue joining every historical `job_embeddings` row.
- **Bad:** give `document_contract` a server default of the current contract;
  an old worker can then write broad documents falsely labeled as current.
- Backend search tests assert exact-anchor normalization fragments, window
  totals, default ordering, preserved semantic ordering, zero results, and
  out-of-range totals. The benchmark command verifies the live PostgreSQL path;
  timing thresholds are not unit-test assertions.
- Description-only query tests assert a Job matches when the clause is in
  Description and does not match when it appears only in title, AI summary,
  Company metadata, classification, or Skill metadata. Hybrid tests keep
  semantic vectors equal and prove only Description overlap changes order.
- Retrieval tests assert provider once-only construction under concurrency,
  semantic limit 1,000, hybrid candidate limit 2,000, ranked metadata, and
  legacy-contract exclusion/currentness. Rebuild canary must rebuild one row,
  then rerun it as `skipped=1` without a cursor/transaction failure.
- Frontend tests assert committed-mode facet retry, no extra Jobs request,
  explicit replace/refine/edit Enter behavior, and “Ranked results” rendering.
- `JobBrowser.test.jsx` covers strict descent across lexical/semantic/hybrid,
  genuine zero, applied scope/mode export, unchanged drafts/facets, intermediate
  loading, failure/deadline row retention, route cancellation and unmount.
- `test_manual_job_search_lifecycle.py` verifies public HTTP against guarded real
  PostgreSQL: total 3 on page 2/size 2, total 1 with empty old page after soft
  deletion, final survivor on page 1 and in CSV, then total/total_pages zero.
  Lower query tests in `test_job_search_facets.py` use SQLite; distinguish them
  from this actual public PostgreSQL boundary.
- Existing `collected_job_smoke_api.py` and `collectedJobWorkflow.spec.js` cover
  actual PG/API/browser page 3 → 2 after 49 → 25, page 2 → 1 after 25 → 1,
  CSV contents, retained unapplied draft/mode and independent facets, and true
  zero at 1366px/760px. Its cohort fixtures use production intake/projection and
  guarded test-only soft deletions; public reads/export are ordinary endpoints.

### 7. Wrong vs Correct

#### Wrong

```python
# Semantic results use candidate_scope, but counts reapply lexical text.
facets = JobSearchFacets(db).build(request.scope)
```

#### Correct

```python
candidate_scope = build_semantic_candidate_scope(request.scope)
facets = JobSearchFacets(db).build(candidate_scope)
# Response still exposes applied_scope=request.scope.
```

Frontend lifecycle:

```javascript
const results = await search({ include_facets: false });
commitJobsAndScope(results);
void refreshFacetsForLatestScope(results.applied_scope);
```

Do not put the facet request back inside the result-loading promise or enable
stale selectors while that independent refresh is pending.

Description-only predicate:

```python
# Wrong: display metadata broadens the text corpus.
or_(Job.description.ilike(pattern), Company.ai_description.ilike(pattern))

# Correct: every text syntax targets Description; governed fields use filters.
Job.description.ilike(pattern)
```

Embedding provenance:

```python
# Wrong: all historical vectors are rankable.
query.join(JobEmbedding, JobEmbedding.job_id == Job.id)

# Correct: serve only the current explicit document contract.
query.join(
    JobEmbedding,
    (JobEmbedding.job_id == Job.id)
    & (JobEmbedding.document_contract == EMBEDDING_DOCUMENT_CONTRACT),
)
```

## Laptop presentation and failed application

- Job Browser places compact search/actions above an explicit Filters disclosure
  and a full-width result list. The filter editor initially collapses at every
  width; its named expansion control and supported dimensions stay visible.
  At 1366×768, 1440×900 and760×900, a populated initial result row must be visible
  without scrolling. Secondary advisory controls must not precede the primary list.
- Draft edits require explicit submission. Keep replace, refine, and edit
  semantics distinct; an unapplied draft never changes the export scope.
- Disable export during result submission and cancel an earlier export when
  requesting replacement results. The complete CSV download has a 60-second
  deadline with explicit error/retry feedback. Failed searches keep the prior
  committed scope exportable, subject to an existing export-limit rejection.
  See `../frontend/page-loading.md`.
- A failed apply renders an accessible error alongside prior successful rows.
  Keeping rows in state while an error conditional hides them is insufficient.
- `frontend/e2e/usability.spec.js` verifies viewport geometry, explicit apply,
  failed-apply row retention, and export availability against an isolated API.

## CSV limit and actual prepared rows

- `app/search/export_query.py:prepare_csv_export_query` adds export-only
  `undefer(Job.source_site)` before Job rows are materialized. Lexical and empty
  ranked fallback use it through `_build_export_rows`; nonempty semantic/hybrid
  exports prepare their candidate query before `fetch_embedding_rows`. Original
  URL resolution otherwise triggers one deferred source SELECT per exported Job.
  Keep model-level deferral for ordinary queries and minimal fixtures; CSV does
  not read `source_job_id`, so leave that field deferred. Do not repair this with
  per-row loads, a global model change or a second post-materialization fetch.
  `test_csv_source_identity_reads.py` verifies actual public/internal PG exports,
  complete byte/URL parity across origins and zero per-Job source reads.
- `app/search/csv_export.py` owns the 10,000-row cap and CSV filename. Search
  responses expose `export_max_rows`; do not duplicate the cap in frontend code.
  A known oversized applied result count disables Export and explains the cap
  before a request. Open export filters expands and focuses an enabled field,
  preserving draft/edit/applied state and making no search request. If facets
  are loading, a date/experience field remains reachable.
- The server checks both its initial count and materialized export rows. Exactly
  10,000 is accepted; 10,001 returns HTTP422 with code
  `job_search_export_too_large` and `details={max_rows:10000,total:actual}`.
  Serialize the complete matching lexical set in existing deterministic order;
  semantic/hybrid retain the 1,000-result ranked bound and lexical fallback.
- Successful CSV carries `X-Export-Row-Count` from the actual serialized row
  list. `JobSearchCsvExport` carries body/count through internal retrieval and
  public gateway. Export error forwarding unwraps the standard FastAPI detail
  envelope once so the governed code/details reach the UI. CORS exposes both
  the public count header and `X-Request-ID` without changing origins or
  credential policy, so read failures remain diagnosable cross-origin.
- CSV keeps UTF-8 and standard quoting for Unicode, commas, quotes and embedded
  newlines. Do not count text lines or reuse the earlier search total. Missing
  upstream count headers remain compatible; the UI gives count-free success.
- A server limit rejection retains rows and blocks another export of that
  rejected scope until a successful result read reevaluates eligibility. Failed
  searches retain the rejection. Preparing CSV is indeterminate; success says
  CSV prepared and download requested, not saved to disk or a frozen snapshot.
- CSV `REQUEST_TIMEOUT` explicitly overrides the generic normalized message
  with `Export timed out after 60 seconds. Try again.` while retaining the
  request ID. Passing this text as a fallback alone cannot override a nonempty
  generic error message. Preserve actual server failure/limit messages and the
  existing download cancellation/retry ownership.
- `test_manual_job_search_lifecycle.py` covers actual PostgreSQL public HTTP
  10,000/10,001 across all modes, growth/shrink after a list read and multiline
  fields. Its materialized-growth race seam is controlled. Transport tests cover
  proxy metadata/errors and absent/invalid headers. `jobExportFeedback.spec.js`
  covers real API/browser boundary downloads, rejection/recovery, all-page31
  rows versus list30, and actual ranked model exports at1366/760. Large cohorts
  are direct read fixtures in the guarded test DB; representative embedded rows
  use production intake/outbox/worker. Do not claim 10,001 intake/embedding jobs.


## Browser draft editor and responsive disclosure

- Visible labels map Keyword→`lexical`, Meaning→`semantic`, Combined→`hybrid`.
  Keep capability gates and always-visible Job Description-only guidance. Mode
  changes alone count as unapplied; results/export show committed mode and scope.
- `New search` replaces all layers; `Narrow current results` explicitly appends
  an AND intersection layer and is disabled without an applied layer/nonempty
  draft. `Apply layer changes` replaces the existing client ID. Enter matches
  replacement or editing guidance. Terms within a text expression retain their
  parser semantics; the AND explanation concerns layers.
- The controlled Filters button exposes `aria-expanded`/`aria-controls` and
  retains its mounted hidden fields when closed. Collapse never submits or
  discards draft criteria. Editing a layer opens filters and focuses Description.
- Draft filter chips describe selected draft values, not applied result scope.
  Reset filters clears structured fields only, retaining text and edit identity.
  Discard draft exits editing and resets criteria and mode to committed mode
  without any read. Applied layers remain beside results with edit/remove/clear.
- Range validation, facet loading/failure and its explicit retry remain outside
  collapsed fields. Invalid ranges disable submission and point to Filters;
  retry uses committed scope/mode and never resubmits Jobs or applies draft mode.
- At320px, closed and expanded controls and validation reflow without document
  horizontal overflow; keyboard expansion/edit focus remain available. These
  checks do not constitute WCAG certification or a user usability study.
- `JobBrowser.test.jsx` covers disclosure retention/keyboard, text-preserving
  filter reset, mode-only discard, edit focus/guidance, visible collapsed errors
  and facet-only retry. Existing layered/lifecycle regressions explicitly open
  their filter editor. `scheduler/loadingWorkflow.spec.js` verifies1366/1440/760/
  320 geometry and range recovery with isolated HTTP fixtures.
- `collectedJobWorkflow.spec.js` adds actual guarded PostgreSQL/Redis/model/API/
  browser checks at1366/760: distinct Description vs title-only rows, last7days,
  inclusive experience overlap, refine/edit ID retention, remove/clear, tab reload,
  lexical/semantic/hybrid and committed CSV despite pending criteria/mode.
  Test harness optional posting/experience fields enter through production intake;
  test-only state exposes its UUID stream prefix for exact drain/cleanup.

- Search availability is an independent8-second capability read with caller
  cancellation on retry/unmount. Show loading, actual unavailable reasons and a
  local Retry search availability action next to the mode explanation. Known
  `retrieval_api_url_not_configured` means the search service is not configured;
  do not send users to AI provider settings for this retrieval configuration.
  Keyword remains available. Retry never searches/applies criteria or relabels
  existing results. Keep the draft mode through loading, unavailability and read
  failures; disable submission/Enter for unverified draft modes until the user
  chooses Keyword or a recheck succeeds. Retain committed mode/scope. A missing
  retrieval URL requires backend deployment configuration before rechecking;
  configured URL availability is not a service health probe.
  Tests cover initial failure/retry, partial runtime reason, applied Meaning
  preservation after failed retry and actual signal cancellation on unmount.

## Browser page ORM projection

### Scope / Trigger

The Job Browser card and ranked candidate reads use a query-local ORM projection
because `Job.raw_data`, `Job.ai_summary`, `Job.experience_summary` and
`Company.ai_description` can be large and are not read by the card response or
hybrid ranker. This is a materialized database-result optimization, not a wire
compression or universal latency claim.

### Contract

`app.search.browser_page_query.prepare_browser_page_query(query)` may be applied
only to lexical page materialization and nonempty semantic/hybrid candidate
queries. It selects the card fields, full `Job.description`, `posted_date`, and
the mapped experience evidence, plus `Company.id/name`. Existing Source
classification and Employment Type select-in options remain on the query.
Omitted scalar fields use query-local `raiseload` so an accidental new card
consumer fails loudly rather than creating one SELECT per row.

CSV/export queries, Job Detail reads, legacy GET lists, facets and independent
intelligence-state reads keep their existing wide/deferred ownership. Export
must still materialize AI summaries, experience summaries, raw URL evidence and
Company AI description. The projection does not alter predicates, stable order,
window totals, embedding contract, ranked limits, Session ownership or response
schemas. A query sentinel used by ranking unit tests may pass through unchanged.

### Validation

The guarded `test_browser_page_projection.py` compares public and internal
lexical/semantic/hybrid responses with and without the projection on a fresh
PostgreSQL `_test` Session. It asserts selected columns, statement counts,
response bytes, complete long-field CSV/detail parity, Source relationships,
out-of-range/zero behavior, hybrid candidate order, and full current-table
digests. Its controlled vectors prove query/ranking mechanics only. Native
browser evidence and any selected-cell-byte measurements do not establish live
provider relevance, fresh-install collection, screen-reader coverage or
production p95 performance.

### Wrong vs Correct

```python
# Wrong: narrow the shared query and make export/detail lose their evidence.
query = _build_query_from_scope(db, scope).options(load_only(Job.title))

# Correct: apply the projection at the page/candidate boundary only.
page_query = prepare_browser_page_query(_build_query_from_scope(db, scope))
```
