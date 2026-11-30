# Company read efficiency audit — 2026-10-08

## Decision

Keep the current Company read implementation. This bounded measurement found
constant business SQL counts at the supported 25- and 100-row page sizes, correct
counts at the actual last/out-of-range pages, and low local response times. It
does not establish a Company N+1 defect or justify an index, cache, schema, or
transport change. This is an investigation outcome under recommendations 13.4 and
14.1–14.4, not a nineteenth code delivery or completion of the broader goal.

The accepted recommendation source remains 851 lines, SHA-256
`f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20`.
The ignored source file was not modified or force-added. Baseline revision is
`7e9e7479`; exact full revision and six source hashes are in
`company-read-audit-metadata.json`.

## Current owner and method

- `backend/app/api/companies.py:304`: the production route selects a bounded
  page, uses the non-deleted population and shared usable-description predicate,
  preserves Pending-first/created-at/UUID order, and performs a count only when
  the short-page shortcut cannot establish the total. An empty page after page 1
  still performs the count, preserving a nonzero total for out-of-range recovery.
- `backend/app/api/companies.py:338` calls the bulk Company product reader.
  `backend/app/job_intelligence/product_read_model.py:161` currently returns
  empty Company projection payloads without another query. Schema serialization
  does not read the deferred Company source fields or the Jobs relationship.
- `backend/app/services/company_enrichment_run_service.py:71` selects the current
  active-or-terminal run in one query. Active serialization may make one separate
  current-item query (`backend/app/api/companies.py:111`); the shared database has
  no runs, so this audit measures only the empty current state.
- `backend/app/services/company_enrichment_run_service.py:108` uses one outer
  join to distinguish nonexistent run 404 from existing zero-item runs. Only the
  nonexistent case is measured here; populated-run scaling is not established.

Root personally inspected these owners, schemas, models, CONTEXT.md,
database/Company/Dashboard contracts and relevant UI recovery. The Companies UI
already clamps out-of-range pages at
`frontend/src/components/companies/CompaniesPage.jsx:57`; this audit does not
claim a new collection-shrink defect or new browser regression results.

`audit_company_reads.py` runs inside the existing backend-api container. It
mounts the actual Company router in a minimal FastAPI app, without invoking the
production startup/recovery lifecycle, and overrides only the database dependency
to use actual shared PostgreSQL under REPEATABLE READ / READ ONLY. Every connection
verifies `transaction_read_only=on`; statements are bounded by a 10-second
transaction-local timeout. Business SELECT counts exclude that instrumentation
setup query. No fixtures or mocked payloads are used. The named target check
happens before opening the audit engine.

There are 15 cases, each with one excluded warm-up plus six measured sequential
HTTP requests: 105 instrumented HTTP reads, 90 measured samples. Captured business
statements are replayed only as SELECT under
`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`: 23 plans. Seven selected cases also
make three requests each to the already-running API on 8000: 21 real network HTTP
reads. Each case asserts an unchanged complete response digest across rounds;
selected running-API responses must exactly match the instrumented route.
Output omits Company names, descriptions, parameter values, query predicates,
connection URLs and runtime setting values.

## Results

Actual retained Companies: 4,237 = 777 Pending + 3,460 Ready. There are zero shared
Company Enrichment runs/items. PostgreSQL version is in the raw JSON.

| Read | Returned rows / total | Business SQL | Instrumented HTTP median ms | Running API median ms |
| --- | --- | --- | --- | --- |
| All,25 | 25 /4,237 | 2 | 8.65 | 11.11 |
| All,100 | 100 /4,237 | 2 | 10.84 | 13.42 |
| Pending,25 | 25 /777 | 2 | 12.48 | — |
| Pending,100 | 100 /777 | 2 | 13.90 | — |
| Ready,25 | 25 /3,460 | 2 | 19.29 | — |
| Ready,100 | 100 /3,460 | 2 | 19.77 | — |
| All,page 2 | 25 /4,237 | 2 | 8.79 | — |
| All,last page 170 | 12 /4,237 | 1 | 11.42 | 14.50 |
| All,past-last page 171 | 0 /4,237 | 2 | 13.43 | 17.41 |
| Actual Company name prefix | 5 /5 | 1 | 5.34 | 5.45 |
| Unmatched name search | 0 /0 | 1 | 5.92 | — |
| Actual Company detail | 1 | 1 | 2.40 | 2.11 |
| Empty current run | null | 1 | 1.97 | 2.04 |
| Missing run | 404 | 1 | 1.70 | — |
| Missing run items | 404 | 1 | 2.00 | — |

Raw medians/maxima, exact counts, response hashes, deployed indexes and plan
trees are in `company-read-audit-results.json`. A single local run does not
provide throughput, P95, concurrent-load or future-scale benchmarks. Instrumented
HTTP includes its additional read-only transaction setup; the separate running
API numbers use ordinary production dependencies.

List plans scan the actual 4,237-row relation, then sort under the existing
Pending-first expression. First-page 25/100 use top-N heapsort. Actual last and
past-last pages sort 4,237 rows with quicksort and 3,062 kB sort space. Captured
list plans have 258 shared-hit blocks, zero shared-read blocks and zero temporary
read/write blocks. List SELECT plan execution ranges from 2.63 ms for the
selective name search to 10.66 ms for the past-last page; counts add 0.46–5.04 ms
where required. Detail uses the existing Company ID index; its plan execution
is 0.014 ms. These are warm-cache local observations, not evidence that a sequential
scan is intrinsically defective or an index would improve the full workload.

## Preservation, validation and remaining scope

Before/after READ ONLY snapshots compare row counts and sorted full-row digests
for Companies, Company runs/items, runtime settings and event outbox. All five
are exactly unchanged: 4,237 / 0 / 0 / 1 / 22,793 rows. This is scoped preservation,
not a whole-database invariant. Six local/container owner source hashes match.
All 12 existing Compose owner IDs/images/StartedAt/states/health are unchanged;
11 are running, health-checked running owners healthy, frontend and backend
health endpoints return 200. Existing one-shot db-bootstrap exited 1 is recorded
separately and retained. Runtime snapshots and metadata are adjacent.

Python syntax and container Ruff pass. Root reviewed the script's read-only
target/transaction/statement guards, query accounting, pagination/count assertions,
actual-vs-instrumented hashes and plan redaction. The one-shot read-only scout
request was rejected by the cumulative thread limit; no independent review is
claimed. The bounded audit completed successfully on its first execution. No new
schema, database, container, model cache, provider call, Redis mutation or service
restart was created. No new product code or full frontend/backend suite result
is claimed.

Populated Company active/terminal runs, large unbounded item cohorts, cold-cache
or concurrent reads, other product endpoints, write/index-storage costs and
cache invalidation remain unmeasured here. Prior actual guarded PostgreSQL 23 and
generation/retry/browser evidence stays in the archived Company child; it is not
a fresh performance measurement. Revisit infrastructure after a named slower
workload or rising cardinality is reproduced. Keep broader hierarchy,
accessibility, recovery and validated efficiency audits active, with security
excluded and ten unrelated tasks preserved.

## Reproduction

From the repository root, with the existing local backend-api/API running:

```bash
docker exec -i backend-api python - \
  < .trellis/tasks/10-07-ui-ux-improvement-program/research/audit_company_reads.py
```

The script prints JSON and disposes its engine. Captured counts and timings are
observations; do not edit data to force a future run to match. Empty corpora or
changed/shared-running data require adjusting the bounded cases rather than
interpreting an assertion failure as a product regression. The saved raw report
remains the evidence for this run.
