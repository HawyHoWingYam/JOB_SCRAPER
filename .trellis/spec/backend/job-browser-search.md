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

python -m scripts.upgrade_job_embedding_contract
python -m scripts.upgrade_job_search_indexes
python -m scripts.rebuild_job_description_embeddings \
  [--batch-size N] [--limit N]
```

Frontend applied state crosses these seams:

```javascript
normalizeScopeForSubmit(scope) -> { layers }
writeJobBrowserSession(sessionStorage, appliedScope)
readJobBrowserSession(sessionStorage) -> normalizedScope | null
```

### 3. Contracts

- A scope is an ordered list of layers. Fields are OR within one structured
  filter and layers/filter dimensions are ANDed. Editing replaces the same
  `client_id`; refinement appends a new unique `client_id`.
- Every text clause searches Job Description only. Broad, exact, and quoted
  lexical predicates must not read Job title, AI summary, Company name or AI
  description, source classification labels, governed Skill labels/aliases,
  or other display metadata. Structured filters remain independent and may
  constrain those governed dimensions only when explicitly selected.
- Semantic and hybrid compare query vectors only with Description-derived Job
  embeddings whose `document_contract` equals `job-description-v1`. The shared
  producer/query contract lives in `app.search.embedding_contract`; model name,
  dimensions, document contract, candidate bound, and ranked-result bound must
  not be redefined in workers, services, models, or scripts.
- Retrieval owns one concurrency-safe, lazily initialized query model per
  process. Keep request database sessions inside request-scoped services; never
  retain a SQLAlchemy session in the process-level model provider.
- Semantic returns at most 1,000 database-ranked rows. Hybrid fetches at most
  2,000 semantic candidates, reranks only that bounded window using Description
  text plus semantic/freshness signals, and returns at most 1,000 rows.
  Semantic/hybrid responses use `result_kind="ranked"`, `result_limit=1000`,
  and an observable `ranked_candidate_count`; their `total` is the bounded
  ranked-set size, not an exhaustive relevance claim. Lexical remains
  `result_kind="exhaustive"`.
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
- Source and Employment Type return complete active governed catalogs. Source
  Classification returns only source-qualified paths represented by retained
  searchable Jobs. Company Industry is not a current filter or facet.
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
- Fresh PostgreSQL bootstrap creates `vector` and `pg_trgm` plus the Description
  trigram GIN index. Existing sandboxes
  must run the two idempotent upgrade commands; `metadata.create_all()` is not
  an upgrade mechanism. The embedding schema upgrade labels all existing rows
  `legacy`, keeps the database default at `legacy` as a fail-safe against an
  old producer, and only current code explicitly writes `job-description-v1`.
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
- Persist only a normalized successful applied scope in versioned
  `sessionStorage`. Explicit route seeds take precedence; drafts, pagination,
  and URLs are not persisted. Normalization preserves supported hidden backend
  fields as well as visible FilterPanel fields.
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
| Experience `from > to` | HTTP 422 |
| Active experience filter with `not_specified` and null Job bounds | Treat the Job as inclusive `[0, 1]` |
| Stale or aborted frontend response | Must not replace Jobs, facets, scope, or session |
| Latest Jobs succeed but facets fail | Keep Jobs/scope; disable stale facet controls and offer local retry |
| Older facets finish after a newer scope | Ignore the older payload and loading/error transitions |
| Invalid/unknown session payload version | Ignore it and run the normal initial search |
| Explicit route seed plus saved session | Route scope wins |
| Empty successful scope | Load unfiltered Jobs and remove the session key |
| Text exists only in Company/title/AI/classification/Skill metadata | No lexical text match |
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
- `filterFacetUtils.test.js` and `FilterPanel.test.jsx`: Source Classification parent coverage,
  redundant-child removal, search, counts, selected-zero removal, and stable
  code payloads.
- `jobBrowserScopeUtils.test.js` and `jobBrowserSessionStorage.test.js`: in-place
  replacement, hidden-field preservation, versioned normalization, and invalid
  restoration fallback.
- `JobBrowser.test.jsx`: replace/refine/edit/remove/clear/discard requests,
  route precedence, page-one restoration, stale-response protection, and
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
  envelope once so the governed code/details reach the UI. Existing CORS exposes
  the public count header without changing origins or credential policy.
- CSV keeps UTF-8 and standard quoting for Unicode, commas, quotes and embedded
  newlines. Do not count text lines or reuse the earlier search total. Missing
  upstream count headers remain compatible; the UI gives count-free success.
- A server limit rejection retains rows and blocks another export of that
  rejected scope until a successful result read reevaluates eligibility. Failed
  searches retain the rejection. Preparing CSV is indeterminate; success says
  CSV prepared and download requested, not saved to disk or a frozen snapshot.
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
