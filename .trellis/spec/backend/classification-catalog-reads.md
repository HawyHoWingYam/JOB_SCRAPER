# Retained classification catalog reads

## 1. Scope / Trigger

Use this contract when changing retained classification metadata for contextual
facets or the compatibility filter directory. Display metadata comes from Job
evidence, not discovery catalogs. Repeated per-Job evidence must not turn a
small directory read into whole-corpus ORM materialization.

## 2. Signatures

```python
source_classification_catalog_query(db: Session) -> Query
get_filter_options(db: Session, include_source_classifications: bool = True)
JobSearchFacets(db).build(scope: JobSearchScopeSchema) -> JobSearchFacetsSchema
```

The shared module is `app.search.classification_catalog`. Its column rows expose
`id` (path UUID), `source_site`, `source_order`, `source_position`, `native_depth`,
`source_classification_id` and `label`.

## 3. Contracts

- Read retained Jobs only. Order by path Source, source order, UUID, then node
  position; the first occurrence owns an ID's display metadata.
- SQL selects complete paths containing at least one first occurrence. Keep
  every node on those paths. Earlier-emitted ancestors still supply local labels
  and parent IDs for a new leaf's breadcrumb.
- Return ordered columns in one SQL read. Both readers use this Query; no
  per-ID fetch, ORM path/node loading, new cache or discovery substitution.
- Facet count scope remains independent: self-dimension exclusion, distinct
  Jobs and retained zero-count options do not change.
- Facet candidates use `build_lexical_job_id_query(db, scope)` and project only
  `Job.id AS job_id`, with no Company join or ORM hydration. Both this builder
  and the `(Job, Company)` result builder call `_apply_scope_filters`; all
  retained/text/structured predicates and cross-layer intersections are shared.
  The non-null Company FK guarantees valid Job membership. If a future filter
  needs Company fields, update both query shapes explicitly.
- `GET /api/jobs/filters` returns classification `{id,label,source,path}` plus
  unchanged locations/regions/hierarchy, observed Employment Types
  `{code,label,order}` and industries. Full reads use three SQL statements.
- `include_source_classifications=false` skips classification SQL and returns
  `source_classifications=[]` with two statements. Manual uses this variant.
- Tied legacy GET paths formerly lacked a UUID winner; they now follow the
  facet policy. Do not promise old ambiguous label/order parity. Identity sets
  and nonclassification contracts remain stable.
- The next read sees committed label/deletion changes. No schema, settings or
  environment key is added. SQL still scans retained evidence to select paths;
  bounded result transfer is not constant database work.

## 4. Validation & Error Matrix

| Condition | Result |
| --- | --- |
| Omitted or true flag | Deterministic retained directory, three reads |
| False flag | Empty classifications, no classification SQL, two reads |
| Invalid boolean | Existing FastAPI 422 validation |
| Repeated paths increase from 10 to 250 | Same chosen metadata and eight transferred fixture nodes |
| Ambiguous labels / tied orders | Source/order/UUID/position first occurrence wins |
| Later leaf uses an earlier-emitted ancestor | Complete local breadcrumb remains intact |
| Deleted winner | Next read chooses the next retained occurrence |
| No retained evidence | Successful empty classifications; no fabricated nodes |

## 5. Good / Base / Bad Cases

- Good: a new leaf retains `Later root / Other child / Leaf`, even when the
  globally emitted shared child's label came from another path.
- Base: two retained Jobs repeat an identical path and produce one option per ID.
- Bad: collapse rows by ID before constructing path context, or rank only inside
  the active facet count scope; both corrupt display metadata.

## 6. Tests Required

`test_classification_facet_catalog.py` exercises actual PostgreSQL HTTP full/
light reads, response shape, query counts/result rows, zero ORM evidence loads,
label/deletion freshness and empty evidence. Existing facets/search/detail/CSV,
ranked candidate and pagination tests remain required. Source-attribute and
native `classificationFacetWorkflow.spec.js` tests verify the same qualified
selection through pagination, detail return, export and restored scope.
`test_lexical_company_query_work.py` compares full old/new facet payloads over
layered scopes and verifies three independent aggregate reads when no common
predicate remains, or one shared count statement when it does. Both paths avoid
Company joins/loads and preserve the independent global catalog. It also
compares complete pages and CSV bytes, and checks source
evidence remains preloaded in result tuples.

Performance evidence must compare complete functions in one READ ONLY /
REPEATABLE READ snapshot and state HTTP exclusions. Measure ORM-load counts
separately from timed samples to avoid observer overhead. Never benchmark with
shared writes, schema changes or provider calls.

## 7. Wrong vs Correct

```python
# Wrong: materialize every repeated Job's path and node objects.
db.query(JobSourceClassificationPath).options(joinedload(JobSourceClassificationPath.nodes)).all()

# Correct: reuse the retained, ordered, complete representative-path columns.
rows = source_classification_catalog_query(db).all()
```
