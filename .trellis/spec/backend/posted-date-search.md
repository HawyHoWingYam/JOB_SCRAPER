# Posted-date calendar filters

## 1. Scope / Trigger

Use when changing Job Browser date filters, search/facets/export/retrieval
candidates, or AI pending-selection dates. Preserve the calendar date of the
value already stored in `jobs.posted_date`; intake normalization is a separate
contract. This column is nullable PostgreSQL `timestamp without time zone`.

## 2. Signatures

```python
apply_posted_date_filters(
    query, *, posted_date_from: date | None, posted_date_to: date | None
) -> Query
```

The shared implementation is `app.search.posted_date_filters`.
`JobSearchFiltersSchema` and `PendingJobFilters` retain optional date inputs.
No request/response field or schema object changes.

## 3. Contracts

- Optional from/to dates are inclusive calendar days. From maps to naive
  `datetime.combine(from_date, time.min)` with `>=`; ordinary to maps to
  next naive midnight with `<`. A same-day range includes midnight and the
  last microsecond, excluding the following midnight.
- `date.max` remains accepted; compare `<= datetime.max` instead of overflowing
  while adding a day. `date.min` is also supported. Do not constrain these
  accepted dates to simplify boundary construction.
- Bounds interpret stored calendar values, independent of database session or
  browser timezone. Do not apply UTC/Hong Kong conversion in this read helper or
  infer normalized original Source instants from a timezone-free column.
- Any bound naturally excludes NULL posting dates; an unbounded scope adds no
  posting-date condition. Existing deletion, eligibility, reservation, ordering
  and layered intersections stay with their current owners.
- `jobs._apply_structured_filters` shares the helper with
  `EnrichmentRunService._query_pending_candidates`. Lexical public GET/POST,
  facets, CSV and internal semantic/hybrid candidates reuse the scope builder.
- Ranked in-memory consumers share `app.utils.time.posted_date_sort_key` when
  comparing optional posting dates. The key treats stored naive calendar
  values and any aware boundary values as comparable UTC values, represents a
  missing date with an explicit absent-value flag plus a minimum UTC sentinel,
  and is used only for ordering. The presence flag keeps even `datetime.min`
  ahead of a missing value.
  Descending ranked keys therefore place missing dates after supplied dates
  without rewriting the database value or API evidence. Hybrid and similarity
  keys retain score/freshness/title precedence and finish with the exact Job ID
  for deterministic ties.
- Avoid `date(Job.posted_date)` for these range reads. Direct comparisons retain
  native timestamp statistics and can use a compatible index if one exists.
  No posted-date index is currently introduced; schema deployment still follows
  the [database contract](./database-guidelines.md).

## 4. Validation & Error Matrix

| Condition | Required result |
|---|---|
| From later than to | Existing HTTP/Pydantic 422 before query execution |
| Same day at 00:00 or 23:59:59.999999 | Include both |
| Following midnight | Exclude from the previous-day range |
| Only from / only to | Respect the one-sided calendar bound |
| NULL posted date with any bound | Exclude |
| NULL date without bounds | Keep unless another filter excludes it |
| Leap day, month/year transition | Preserve calendar endpoints |
| 9999-12-31 / 0001-01-01 | Successful query without overflow |
| Session UTC / Asia/Hong_Kong / America/New_York | Same stored-calendar IDs |

## 5. Good / Base / Bad Cases

- Good: 2024-02-29 through 2024-02-29 includes the whole leap day in
  public search, facet counts, CSV and pending selection.
- Base: no dates preserves ordinary undated and dated Jobs.
- Bad: `posted_date <= datetime.combine(to_date, time.min)` omits most of the
  final day; converting existing timestamps to a new timezone changes results.

## 6. Tests Required

`test_posted_date_search.py` bootstraps an empty, parsed-URL-guarded PostgreSQL
`*_test` database. It covers actual GET/POST search, Source facets, CSV rows
and count headers, pending IDs, extreme dates and exact comparison against
the previous date-extraction predicate across three session timezones.
Layered semantic/hybrid tests use real pgvector candidate ranking and controlled
query vectors, plus facets/CSV/pagination. Mixed stored/missing-date ranked
search and export use the internal HTTP routes with independent request
Sessions; these tests do not test model quality.

`collectedJobWorkflow.spec.js` uses an isolated production-route API, PostgreSQL,
scoped Redis, collected intake and the real SentenceTransformer model. It covers
last-seven-days refinement, detail inspect/return with preserved scope/draft,
layer edit/reload, lexical/semantic/hybrid reads and actual CSV downloads at
1366/760px. Record interception and model choices when using a different harness.

For performance, paired read-only `EXPLAIN (ANALYZE, BUFFERS)` must compare
identical ordered IDs, totals and representative facet populations. Report
warm/cold scope and sample count. Do not use timing thresholds as unit assertions
or claim full HTTP improvements from a core-query measurement.

## 7. Wrong vs Correct

```python
# Wrong: an inclusive date cannot become an inclusive midnight timestamp.
query.filter(Job.posted_date <= datetime.combine(to_date, time.min))

# Correct: keep inclusive days through the shared timestamp helper.
apply_posted_date_filters(
    query, posted_date_from=from_date, posted_date_to=to_date
)
```

The prior `date()` predicate included the full final day but hid timestamp
statistics. Keep its result semantics while comparing the timestamp directly.
