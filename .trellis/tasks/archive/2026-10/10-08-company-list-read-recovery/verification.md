# Company list read recovery verification — 2026-10-08

## Outcome and causal evidence

Loaded baseline706a0fa3 returned25 actual Ready cards; a controlled current
list503 after explicit same-query Search removed all25. Original loop assertion
failed0 !==25. Component baseline had7 failures: six exposed pending/failed row,
detail, scope or unknown-count behavior; one required the new named busy region
and is not evidence of an existing cancellation defect. Root source inspection
confirmed both clearing rows/counts and rendering error/loading instead of cards.
The old current-controller guard already excluded obsolete responses.

Successful Company rows/query/status/page/totalPages now commit together as one
view snapshot. Pending/failure retains it, with distinct shown/requested scope
and disabled mismatched pagination. Initial counts are unknown; successful zero
and retained prior zero remain distinct. Explicit list GET recovery is separate
from run reads/commands and can operate during an active run. A successful run
POST does not clear a list error. Selected native detail retains its identity and
saved text, with inside pending/stale/retry and normal success/exclusion handling.

The original loaded feedback loop now retains25/25 cards with no false-empty
message. `research/baseline.json` and `original-loop-after.json` preserve these
observations. Current-controller cancellation/supersession remains guarded; new
tests verify obsolete200/503 cannot replace data or clear newer loading.

## Quality and original flows

Final `npm test -- --reporter=dot`:446 passed /46 files, including10 new Company
read recovery tests. Earlier focused Company4-file group52 passed before adding
active-run/prior-empty/obsolete-success boundary coverage. ESLint passes for the
full frontend and the final edited test files. `npm run build` passes; the repo
has no separate frontend TypeScript-check command. There is no new full backend
suite claim for this frontend change.

Actual PostgreSQL `tests/test_company_description_lifecycle.py`:23 passed,
zero skipped. Exact owned `company_list_contract_test` URL is guarded before
connection/DDL. Vector/pg_trgm/current metadata fixtures run and drop their schema
per test; contract tables0 at cleanup is expected teardown, not an unused or
SQLite contract suite.

Original `companyDescriptionWorkflow.spec.js`:3 passed through owned Vite5178 /
actual API8012. Real PostgreSQL/routes/services verify Unicode/BOM blank→Generate
→Ready/timestamps; failed Regenerate keeps Description/timestamp; stale capability
returns409 without another extraction, explicit accepted retry has new-ID item
isolation and actual replacement; partial2success/1failure and item-read503 recover
without command replay or persisted snapshot loss. External LLM output is
deterministic:7 calls total,2 carry Web Search option but make no external search.
Exactly3 owned Company location fixtures were seeded for multilingual reflow
after those original mutation flows, before loaded read checks.

## Loaded browser and display

Loaded frontend3000 group10 passed: prior actual public Company browse/reflow3,
owned saved-failure/forced reflow1, original run-read recovery1, and new list-read
recovery5. Final new5 passed again after adding retry-label Range bounds and
representative stale-result/focused-retry screenshots. Product sources did not
change between these browser runs; repeated executions are not extra distinct
scenarios. Thirteen distinct browser cases across original3 and loaded10 pass.

New public3 cases use actual shared PostgreSQL/API rows at1366/760/320 and200%
text. Actual list response is read successfully, then selected delivery is503:
same-scope refresh preserves25 rows; failed page2 retains shown page1 and exposes
requested page2; explicit retry replaces with actual page2. Changed All/query
failure retains prior Ready/page2, draft can change independently, and Retry GET
uses the applied query/status/page rather than that unapplied draft. Current
detail/Close return and successful true-zero follow. Initial unavailable case
uses a real SELECT response followed by controlled503, shows unknown counts and
recovers only on an explicit GET. Browser traffic in recovery is GET only.

Owned saved-detail case holds a real terminal run GET while opening its Company,
then holds/fails the resulting real list response. It preserves the same dialog
DOM identity and saved Description/latest item failure. Inside Retry works;
Tab contains focus, background focus attempt fails, Escape returns to the same
card, actual Company/run/items/extraction-call snapshots remain equal. Modes:
1366/100%,760/200%,320/200%,320/200% forced colors. Main/modal scroll bounds fit,
retry-label Range bounds fit; root inspected retained-result and focused retry
screenshots, including forced colors. Prior browse tests additionally cover all
three widths at100%/200% and one-location/header/control clearance.

Selected response delivery failures are controlled; they do not reproduce actual
database/provider outages. No real external LLM/source crawl/model/whole-product
WCAG/assistive-technology/browser-zoom claim is made. Native focus evidence is
Chromium-scoped; the unchanged shared modal hook's prior AX contract is retained.

## Runtime, data and cleanup

Only frontend restarted. Three changed local/container/served source-map/CSS
sources match; public proxy is backend-api:8000. Other11 Compose IDs/images/
StartedAt retained, running health-checked owners healthy and frontendHTTP200.
Existing one-shot db-bootstrap exited1 is separately recorded and untouched.

Shared Company/run/item/runtime-settings/outbox five-table REPEATABLE READ /
READ ONLY counts and sorted full-row digests exactly match before/after all public
reads. This is scoped preservation, not a whole-database assertion.

Owned browser DB:44 tables,3 Companies,4 runs,7 items,active0. Contract DB:0 tables
after passing teardown. Canary exits0 and is removed; both exact `_test` DBs have
0 connections before DROP and are absent afterward. Shared jobsdb OID16384 stays.
Two exact temp configs removed; owned Vite5178 listener absent. No model cache
copy, provider request, root Redis mutation/deletion or unrelated runtime/task
change. `research/cleanup.json` records these actual cleanup results.

## Root review and limits

Root reviewed PRD/design/plan, exact modified source, applicable lifecycle/reflow/
modal/backend contracts, cancellation/data ownership, separate command errors,
true-zero/unknown scopes, source loading, screenshots and cleanup. The one-shot
read-only scout request failed at the cumulative thread limit; there is no
independent-review claim. No debugger/prototype product instrumentation remains.

The first temporary config-write attempt used the wrong working directory and
created no files or browser run; corrected before testing. An extra parenthesis
in the new browser helper was corrected before its first parse/test execution.
These harness edits and intermediate test counts are excluded from causal product
evidence and final positive gates. No failed product browser run occurred after
the correction. Full raw local logs remain under `/tmp/company-list-*`; durable
logs keep relevant outputs/results, with full-suite/red verbosity condensed.

Issue118 remains OPEN for explicit manual QA. Work24ec1253/archive720fe134;
one existing completion comment6048878404 was updated with scoped evidence,
without creating a duplicate. Session103 is recorded in `.trellis/workspace/KarasHawy/journal-3.md`
with work24ec1253 and parent41dec737. Source851-line SHA unchanged; parent now19 code deliveries/18 completed
linked children and broad goal remain unfinished, with security excluded and
ten unrelated tasks preserved. Branch has not been pushed.

## Commands used

```bash
npm test -- src/components/companies/CompanyListReadRecovery.test.jsx --reporter=dot
npm test -- --reporter=dot
npm run lint
npm run build
python3 /tmp/company_list_resources.py test
VITE_PROXY_TARGET=http://127.0.0.1:8012 LIVE_BROWSER_CANARY=1 \
  npx playwright test --config .playwright-company-list-host.config.mjs
VITE_PROXY_TARGET=http://127.0.0.1:8012 COMPANY_READ_API=http://127.0.0.1:8000 \
  LIVE_BROWSER_CANARY=1 npx playwright test --config .playwright-company-list-loaded.config.mjs
```

Temporary configs were deliberately removed after their controlled runs. Resource,
runtime and snapshot scripts and test source/results document the owned setup;
recreation must preserve exact `_test` guards and select the matching proxies.
