# Root evidence and feedback loop

Baseline706a0fa3; accepted source851/SHA recorded in PRD. Loaded Chromium1366
uses actual public Ready rows at3000/backend8000. Explicit same-query Search;
only the next list response is controlled503. Before25 cards, after0; no false
empty message. /tmp/company-list-recovery-baseline.{json,png}; failing assertion
`Failed list refresh must retain previously loaded Company cards`, 0 !== 25.

Ranked hypotheses shown before further probes:
1. Current failure clears successful rows: catch at CompaniesPage.jsx:74 calls
   setCompanies([]) and clears totalPages; retaining successful data predicts no
   loss after the exact current read fails.
2. Error/loading rendering hides even retained rows: JSX at390 selects loading or
   error instead of grid; retaining state alone predicts remaining blank results.
3. A superseded response causes the loss: existing controller isCurrent guard
   rejects obsolete results; deferred old-response tests can distinguish that
   race from a failure of the actually-current request. Initial baseline is a
   current503, so no superseded response is needed to reproduce.

useCompanyEnrichmentRun.js:270 reloads current Company list after a terminal run
read. A held actual terminal GET can finish while its Company dialog is open and
then drive a controlled list503, providing the reachable background-refresh seam.
CompaniesPage.test.jsx:244 has initial failure/empty recovery, :454 page shrink,
:545 currently clears list error on successful run POST without a list read.
CompanyDetailModal uses native dialog/useModalDialog and currently receives
Company rows only from the page; preserving that successful owner keeps it alive.

Existing real canary company_description_smoke_api.py and original Company browser
specs exercise production PostgreSQL/routes/services with deterministic external
LLM only. Prior reusable /tmp Company resource/runtime/cleanup helpers need exact
scope adaptation and guards, not blind execution. Root owns final verification;
read-only scout failed to spawn at cumulative thread limit.
