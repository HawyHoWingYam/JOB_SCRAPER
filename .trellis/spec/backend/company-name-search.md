# Literal Company name search

## 1. Scope / trigger

Use this contract when changing `GET /api/companies?q=...`, CompaniesPage name
search or the Manual Job existing-Company picker. Both consumers offer ordinary
case-insensitive substring search. Percent, underscore and backslash in a name
must remain literal characters rather than SQL LIKE instructions.

## 2. Signatures

```python
escape_like_literal(value: str) -> str  # app.utils.sql_patterns
GET /api/companies?q=<str>&status=pending|ready|all&page=<int>&page_size=<int>&projection=full|lookup
# CompanyListResponse: items, total, page, page_size, total_pages
# CompanyLookupListResponse: same page metadata; items contain id/name/location
Company.name.ilike(f"%{escape_like_literal(q)}%", escape="\\")
```

The Job lexical module retains `_escape_like_fragment` as an import alias for
this escape-only utility. Its normalization, parser and raw/exact anchors remain
separate. Company search must not import Job expression parsing or normalization.

## 3. Contracts

- Escape backslash first, then percent and underscore. Preserve every other
  character, case and Unicode. SQLAlchemy still binds the resulting pattern;
  search callers supply plain text and never pre-escape it.
- Omitted or empty q adds no name predicate. Whitespace q remains an ordinary
  literal substring at the API; retain each consumer's existing trimming policy.
- Exclude deleted Companies; retain saved-description Pending/Ready/All filters,
  pending-first order followed by created_at DESC and id DESC, exact result totals
  and existing page behavior. Equal names with distinct IDs remain distinct rows.
- Manual lookup uses projection=lookup with status=all, page=1, page_size=10. Explicit selection and
  save must carry the persisted Company UUID, with existing payload/key ownership.
- This change adds no wildcard language, fuzzy matching, provider command or new
  Company duplicate-review policy. The existing status-list predicates have
  separately measured PostgreSQL planner indexes, installed by the narrow
  Company list index upgrade; other text predicates need their own contract
  before adopting this helper.

### Explicit lookup projection

Default/explicit `full` retains the complete original Company response, including
saved descriptions, website and timestamps. `lookup` intentionally omits detail
fields rather than inventing null values. It selects only Company.id/name/location
and bypasses product/detail serialization. Reuse all current literal predicates,
description status/order expressions, deleted exclusion, count inference, exact
totals and validated page offsets. Description-based sort work still exists;
a full page still needs its existing count statement. No query-count/production
latency reduction follows merely from selecting fewer columns.

Return explicit `CompanyListResponse` or `CompanyLookupListResponse` instances
from this union response route. Installed validation selected the smaller shape
when the full branch returned a dict containing nested product models, silently
discarding saved descriptions. The default HTTP regression must assert actual
description fields, not only equality with the also-broken explicit-full branch.
Shared CompanyPageResponse keeps both projections' pagination fields consistent.

## 4. Validation and error matrix

| Condition | Required outcome |
| --- | --- |
| q contains `%`, `_` or backslash | Only names containing that literal text match |
| q is absent or empty | Existing unrestricted name scope |
| Valid literal q with no match | Successful empty items/total=0/total_pages=0 |
| Repeated matching name, distinct UUIDs | Preserve both rows, order and count |
| Unsupported status | Existing422 `Unsupported company status filter` |
| Invalid page/size or unrepresentable OFFSET | Existing API validation; do not bypass it |
| GET delivery failure in either consumer | Existing query-scoped read recovery; no save replay |
| Unknown/empty projection | Normal422 query.projection, before application SQL |
| Explicit lookup with saved descriptions | Actual UUID/name/location only; unchanged order/count and no transferred descriptions |
| Default or explicit full | Original complete saved evidence fields, including ai_description |

## 5. Good / base / bad cases

Good: `Data_Science` matches that substring without accepting `Data Science` or
`DataXScience`. `100%` matches percent-bearing names, and `Path\Partners` retains
its literal backslash. Base: ordinary mixed-case and Unicode names keep ILIKE
substring behavior. Bad: using a display name to merge rows or choose a Manual
association when two Companies have different persisted UUIDs.

## 6. Required tests

`backend/tests/test_literal_company_search.py` uses guarded real PostgreSQL and
the production router:16 query variants x3 statuses, percent/underscore/backslash
decoys, Unicode/case, duplicate names, blank descriptions, deleted rows, all pages
and past-last pages. Assert exact IDs/names/order/count and unchanged44 whole-table
fingerprints. Run original Job literal and Company lifecycle contracts as well.
Lookup tests compare21 literal/status scenarios across every page with complete
default responses; independently check preserved default descriptions and invalid
projection before SQL. The long-description fixture records actual SELECTs,
response byte counts/hashes, identity/order/metadata and full-table equality for
both projections. Inspect selected columns before FROM separately from preserved
description status/order expressions. Report fixture measurements with scope.

`frontend/e2e/literalCompanySearch.spec.js` relays actual production API reads and
Manual creates through an exact owned test database. On development and production
builds verify unique matching card/suggestion, details/Escape/opener, absent-query
guidance, ArrowDown/Enter selection, one exact POST/key/Company UUID, persisted
association, Job details and reload. Six viewport/text layouts plus narrow forced
colors/reduced motion retain14/28px values and main bounds. Read windows preserve
all44 table fingerprints; each explicit create adds one row only to jobs,
manual_job_evidence and manual_job_mutation_receipts. Text scaling does not prove
OS zoom or assistive-technology conformance.
The same native flow now checks actual lookup-only fields, controlled503 GET
delivery, exact query/projection retry, retained title and keyboard focus/selection
before one Manual save with the original persisted UUID and idempotency key.

## 7. Wrong versus correct

Wrong: `Company.name.ilike(f"%{q}%")` treats user text as a LIKE pattern.
Correct: escape the literal fragment with `escape_like_literal(q)` and explicitly
pass the matching backslash escape to ILIKE. Keep substring wildcards outside
the escaped fragment and preserve the original status/order/pagination query.

## 8. Measured Pending/Ready list indexes

`GET /api/companies` keeps the pending-first expression for `status=all`. For
the `pending` and `ready` filters that expression is constant, so the route
orders directly by `created_at DESC, id DESC`. Fresh metadata and
`python -m scripts.upgrade_company_list_indexes` provide the matching partial
B-tree indexes:

- `ix_companies_pending_created` for non-deleted rows whose shared description
  predicate is empty;
- `ix_companies_ready_created` for non-deleted rows whose shared description
  predicate is present.

An isolated 90,000-row PostgreSQL corpus measured the status-specific ordered
query after removing that constant pending-first key. Pending page 1 improved
from 10.373 ms / 1,207 shared-hit blocks to 0.017 ms / 4 blocks with the
index; Pending page 400 improved from 15.348 ms / 1,453 blocks to 1.602 ms /
245 blocks. Ready page 1 improved from 1.380 ms / 404 blocks to 0.018 ms /
3 blocks; Ready page 400 improved from 6.659 ms / 671 blocks to 1.609 ms /
265 blocks. The two indexes occupied 1,835,008 and 1,228,800 bytes in this
fixture. These are controlled planner measurements, not universal production
latency or write-cost claims; the index changes no response fields,
membership, totals, deleted-row policy, or persisted Company facts.
