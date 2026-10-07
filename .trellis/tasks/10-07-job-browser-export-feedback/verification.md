# CSV export feedback verification

## Delivered behavior

Recommendation2.5 of the accepted851-line updated UI/UX document is implemented.
Source SHA256 remains f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20.
Baselinea7061adf actual initial22,772-result scope allowed a doomed export click
and had no upfront cap/recovery or prepared status (baseline.json).

Search now exposes server-owned export_max_rows=10000. Browser explains complete
applied matching/ranked sets, every page and the cap; known oversize disables
Export and offers Open export filters. Recovery focuses an enabled filter,
including a date field while facets are busy, without applying/discarding draft
or modifying scope. A growth-triggered422 carries code/message/details, retains
rows and blocks blind retry; failed search retains rejection and successful
result read reevaluates it. Preparing CSV is indeterminate. Completion reports
CSV prepared/download requested, using only actual serialized count metadata.
Missing/invalid/unsafe count produces no invented count or disk-save claim.

Lexical initial-count and materialized-row checks share one10000 constant with
the schema. Retrieval DTO/service/client/public gateway preserve body/count,
structured errors and fixed filename. Public CORS exposes the existing public
count metadata; origins/auth/credentials remain governed as before. No database
migration, rank/search/domain/schema-model/security implementation changes.

## Test evidence

| Gate | Result and scope |
| --- | --- |
| Frontend final full suite |369 passed /37 files; Browser60 and client22; includes failed-search rejection retention, zero count and unsafe integer fallback |
| Backend official full suite |770 passed /6 skipped with guarded export_feedback_contract_test; subsequent test-only zero-count case was verified in the final31-case export run |
| Final public PG/export + transport |31 passed; actual10000/10001 public HTTP across lexical and retrieval fallback modes, post-list growth/shrink, multiline Unicode CSV, actual headers/errors; transport is MockTransport and materialized-growth race seam is controlled |
| Paired product contract fixtures |17 passed with dedicated test DB after additive export_max_rows synchronization |
| Actual isolated PG/Redis/model/API/browser |2 passed,1366/760, actual10000 CSV boundary download/standard CSV parse,10001 rejection/narrow recovery,24 visible/list30 versus actual31 exported; semantic/hybrid representative real embeddings and proxy metadata |
| Loaded frontend / actual isolated services |Same2 flows passed after affected-owner rollout; only API traffic forwarded to owned canary, no fixture result payloads |
| Loaded shared services, read only |3 persisted browser tests passed across lexical/semantic/hybrid; actual CSV4639/1000/1000 rows. Same shipped request client also called actual different-origin localhost:8000 without interception, exercising preflight/CORS and reading exposed count in browser JS |
| Controlled browser regressions |16 passed: export timeout/retry/committed scope/late cancellation, search/facets deadlines, navigation races,1366/1440/760/320 geometry and usability. All API results controlled; not real provider/data evidence |
| Lint/build |ESLint and Vite build passed. Scoped Ruff on every changed Python file passed; git diff --check passed |

Unscoped Ruff reports148 existing diagnostics in22 files; every diagnostic file
is byte-identical to baselineHEAD. See ruff-baseline.json. They were not changed
or represented as a passing full-repository lint check. Existing backend
datetime/FastAPI and Node deprecation warnings remain outside this task.

The10,001-row browser cohort is an explicitly bulk-inserted read fixture in the
guarded test DB; representative extra rows use production intake/outbox/model
worker and wait for real projections. This is not10,001 intake/embedding jobs.
The earlier list count and CSV need not share a snapshot. Success does not prove
a disk save, frozen dataset, user study or blanket accessibility certification.

Initial test authoring corrected the existing singular filename, focused an
enabled field rather than disabled Source during facet refresh, and used the
existing full error text. Cross-origin checks were adjusted for the dev proxy
and explicit JSON Content-Type; final direct client requests use real CORS.
An unbounded temporary read runner was closed with only its owned child tree;
persisted90-second Playwright checks replace that probe.

## Runtime and cleanup

Only backend-api/retrieval-api/frontend-ui changed. Backend/frontend source binds
restarted; retrieval image rebuilt and replaced with --no-deps and original
model cache restored from a task-owned copy. All three healthy. Sixteen deployed
source hashes match host; served module contains the new feedback. Nine other
owners retain exact IDs/images/start times. See runtime-verification.json.

Loaded shared-data geometry keeps first card visible at1366×768,1440×900 and
760×900 (captured y642.95/642.95/752.53 while facets refresh).320px initial,
expanded and invalid filters have no document overflow; first-card1096 at320
is not a first-fold claim. Root visually inspected760. These are fixed local
observations, not latency/usability targets (loaded-read-verification.json).

Both drain observations show outbox unpublished0 and all owned consumer-group
pending/lag0. Canary stopped gracefully(exit0) and removed; two owned*_test DBs
dropped only after zero connections; exact UUID streams absent. Offline model
copy, runtime-cache transfer copy and owned stalled runner removed. Sharedjobsdb
OID16384 remains. Adapted cleanup helper completed resource removal but had an
incorrect output-task path; its evidence was then independently reread and
written to the correct path. See cleanup-verification.json.

Root owns edits, choices and final validation. Independent implementation review
found0 defects. A separate spec/test review flagged CORS and zero/unsafe metadata
coverage; both have passing concrete regressions. See review.md for scope and
limits. Linked issue102 stays OPEN pending explicit user manual QA. Only this
child is archived; parent program and broad autonomous goal remain active, with
ten unrelated tasks preserved.
