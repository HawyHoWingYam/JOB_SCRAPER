# Native read workflow measurements

## Scope and signatures

Use reproducible measurements before claiming a new search/detail/export cost,
N+1, cache requirement or production SLO. Task-owned baseline factory/run/audit
live in the `10-12-lexical-read-workflow-baseline` task; the stable native consumer
is `frontend/e2e/lexicalReadBaseline.spec.js`.

```python
measure_http.run(api_url, output) -> report
percentile(values, fraction) -> nearest_rank_value
```

The factory validates exact `jobs_read_baseline_<12hex>_test` before importing the
database engine or bootstrapping. The owned runner refuses occupied loopback
ports8014/5174/5175 and reused evidence labels. Only production Jobs/capabilities
routers execute; it imports `seed_catalog(repeats=240|2400)` and current bootstrap.
No application orchestration, mutation, provider or worker runs.

## Dataset and instrumentation contract

Two synthetic corpora contain247/2407 saved Jobs, one deleted Job, four Companies,
four origins and current Source paths/Employment assignments. Actual selected
Python/jobsdb scope contains243/2403 Jobs. Fixed2026-10-01 posting/row times and
long multilingual quoted/multiline source/AI/Company facts are recorded. Generated
run-local Job UUIDs are pinned in fixture reports; independently owned databases
are not asserted to have equal row hashes. Complete44table digests must remain
equal within each accepted read phase.
The fixture has no governed Skill assignments/mentions or embedding rows; empty
governed reads do not establish nonempty Skill/ranked transfer costs. Saved AI
text is legacy evidence, not freshly generated or asserted current analysis.

Harness-only middleware sets a mutable ContextVar receipt propagated through
framework threadpool ownership. SQL cursor hooks record statement/count/rowcount/
duration; headers correlate measured HTTP responses with receipts. They do not
alter production API code or add a production telemetry system. Cursor duration
excludes fetch/materialization; measured HTTP includes hook overhead. Non-SELECT
receipts fail the accepted read audit. All recorded inputs are synthetic.

Every API workload records first observed,3prewarm and30warm requests with fresh
request Sessions. Full-body HTTPX perf_counter timings exclude later validation;
nearest-rank p50/p95 derives only from raw warm samples. Setup ANALYZE and full
table audits already touch caches. A first observed request is not a cold PG,
OS, TCP or application measurement. Keep loopback, unthrottled network, single
API worker, sequential client, device/runtime versions and host load recorded.
Never interpret a named synthetic local percentile as a production percentile.

Workloads cover page-size1/24/100, facet on/off/separate, truezero/out-of-range,
saved detail and whole-scope CSV. Validate normalized Pydantic scope defaults;
CSV description_text uses documented HTML/whitespace normalization while detail
keeps raw Description and AI/Company CSV fields preserve actual newlines/quotes.
Keep exact bytes/hash/count throughout repeated reads; do not time a changed or
incorrect response as a valid baseline.

## Native consumer and validation

Direct owned Vite proxy, actual Chromium1280x900/native zoom1 and no intercepted
responses exercise six search/detail/CSV/empty workflows per corpus/owner. Each
iteration explicitly selects Source because New search resets unapplied draft
criteria. Use accessible combobox lookup and reveal Filters before selection.
Retain later unapplied text across detail close/opener and whole-scope export.
Compare parsed CSV IDs/fields/bytes/hash with actual HTTP scope, including filename.
CSV parser subprocess output is bounded at64MiB for these declared corpora.

Browser action times are harness walltimes including Playwright auto-waits,
scrolling and assertion synchronization. Download includes reading the owned
temporary download; later CSV parsing/assertions are outside its timer. First
and five later flows stay separate. Six samples do not establish browser p95,
human completion time, mistakes, satisfaction or real assistive-technology use.

Final audit recalculates percentiles, joins SQL receipts, checks exact content
hashes/44tables/native PNGs and re-queries every owned database absence. It checks
exact profiles/output trees/ports, then compares a sealed artifact/source manifest.
Default audit rejects drift; reseal only explicitly after reviewed evidence or
archive metadata changes. Retain historical failures as failures, with their
actual cleanup and snapshot limits; do not silently rerun under the same label.
Write the exact profile receipt immediately after launch; an overall test
deadline can interrupt finally cleanup/reporting. Runner checks for absent live
process ownership before removing that exact profile. A separate real2s timeout
canary proves retained early receipt and runner fallback, and remains an expected
failed browser test rather than a passing user workflow. Historical pilot3's
missing receipt is documented by creation/lock-PID/exclusive-run evidence; only
that reviewed dead profile was removed, not a global temporary-directory sweep.
Close only owned API/browser owners, require zero DB sessions before DROP and
never terminate another process/session to make a test pass.

Security implementation, production startup/deployment, semantic/hybrid/live
providers, external collection, actual AT/mobile and human/workload acceptance
remain separately declared. This baseline advances bounded Section9/U043 and
Section14 investigation; it does not close the broader autonomous goal.

## Conditional contextual-facet comparison

Child `10-12-contextual-facet-count-snapshot` freezes the exact09d6cea4 facet
reader and compares old/experimental/current full functions on one READ ONLY /
REPEATABLE READ snapshot:3prewarm and15 alternating warm samples with fresh
Sessions, SQL/EXPLAIN ANALYZE/BUFFERS captured separately. Broad/no-common-filter
results remain visible; the production reader keeps that original query path.

Its owned `comparison_api.py` wraps the same baseline fixture factory and routes.
A test-only `X-Facet-Comparison=baseline|current` ContextVar selects the frozen
or current reader for both page-with-facets and separate facets. Compare exact
complete HTTP bodies on one unchanged fixture with first observed,3prewarm and
30 alternating warm samples, fresh request Sessions and nearest-rank p50/p95.
This header/wrapper is task-only; it must never enter production API code.
Instrumented HTTP includes the wrapper and existing cursor-hook overhead.
Retain every sample, including slower/noisy cases; no universal p95 improvement
or cold-cache/production/human SLO claim follows from these local measurements.
Accept both `SELECT` and read-only `WITH` SQL receipts. Keep44-table equality,
exact native content and owned profile/database/output/port absence checks.
Earlier Child242 measurements remain pinned to their original sources; they
must not be silently relabeled as the new implementation's baseline.
