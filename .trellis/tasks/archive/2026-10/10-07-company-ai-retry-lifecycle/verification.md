# Verification

Baseline `c303313c`; root implemented and ran final checks inline. Scouts supplied
read-only discovery and independent evidence. No schema or security changes.

## Causal regressions

| Public seam | Baseline failure | Minimal fix and green |
| --- | --- | --- |
| PostgreSQL HTTP search-enabled failed retry | Actual retry 200 versus expected 409, while same-configuration creation rejected with 409; repeated causal failure | Shared current search gate plus readiness before retry creation; single regression passed |
| Companies deferred retry items | Old `Failed` item remained after the new run ID was accepted while its item request was pending | Clear item projection on ID change and enforce response ownership; regression passed |
| Companies rejected retry reason | UI showed generic `Failed to retry Company enrichment items` instead of the backend actionable reason | Existing bounded `apiFetchJson` POST/error parsing; regression passed, one explicit POST per click |

Evidence files: `/tmp/company-retry-capability-red.log`,
`/tmp/company-retry-capability-red-repeat.log` (0.96s),
`/tmp/company-retry-capability-green.log` (0.75s);
`/tmp/company-retry-items-red-final.log` (843ms) and
`/tmp/company-retry-items-green-final.log` (778ms);
`/tmp/company-retry-rejection-red.log` (903ms) and
`/tmp/company-retry-rejection-green.log` (1.02s).
Earlier item-test logs assumed description text appeared on cards and are invalid
setup evidence; only the corrected final red/green is causal evidence.

## Final gates

- Guarded real PostgreSQL Company HTTP suite: **23 passed**, 10.95s. Tests cover
  stale/missing/failed/unsupported search capability, changed/failed ordinary
  readiness, ordinary retry without search probe, explicit search retry, frozen
  original mode/limit/cohort, retained source results/descriptions/timestamps,
  successful replacement and existing active-run reuse. External extraction is
  controlled; actual persisted settings/fingerprint evaluation is used.
  `/tmp/company-retry-http-final.log`.
- Companies component suite: **34 passed**, 2.33s total. Deferred new items,
  backend rejection/recovery, same-ID retention and aborted late-old response
  ownership extend the existing production page tests.
  `/tmp/company-retry-companies-focused.log`.
- Official backend suite: **759 passed, 6 skipped**, 93.39s; command explicitly
  targets `pytest tests -q`, with guarded `company_retry_lifecycle_test` and actual
  UUID-scoped Redis integration environment. `/tmp/company-retry-backend-full.log`.
  An initial unscoped command collected a pre-existing temporary stress script
  outside `tests/`, which performs import-time requests and exits on 404. That
  collection error is not counted as a completed gate. It was corrected by
  targeting the official suite; the unrelated scratch file was not changed.
- Frontend suite: **319 passed / 37 files**, 13.07s.
  `/tmp/company-retry-frontend-full.log`.
- Frontend full lint and production build: pass; build 1.80s. No separate type
  checker is configured for this JavaScript project.
  `/tmp/company-retry-frontend-lint.log`, `/tmp/company-retry-frontend-build.log`.
- Container Ruff for API, PostgreSQL lifecycle tests and existing canary: pass.
  `git diff --check`: pass.

## Actual database/API/browser

Existing `companyDescriptionWorkflow.spec.js` plus its existing Company smoke API
were extended, not replaced with a mock browser-only simulation. A fresh owned
`company_retry_browser_test` uses actual schema, routes, run services, settings
metadata and Company writes; only profile execution and external LLM are controlled.
No shared profile settings or external provider calls.

Final browser: **2 passed**, 10.6s, `/tmp/company-retry-browser.log`:

1. Whitespace/BOM Needs AI -> Generate -> saved description/timestamp -> AI Ready.
2. Retained useful description -> failed searched Regenerate -> persisted stale
   search fingerprint -> public retry 409 and actionable UI reason -> unchanged
   source run/items/company -> restore current capability -> explicit new retry
   -> hold its real item response -> old failure disappears -> successful saved
   replacement. Mode, requested limit, frozen one-Company cohort and search intent
   remain the original values. Source failed run stays unchanged. No page errors.

Root inspected actual screenshots at 1366 and 760 widths:
`/tmp/job-scraper-company-retry-rejected-1366.png`,
`/tmp/job-scraper-company-retry-rejected-760.png`,
`/tmp/job-scraper-company-retry-completed-760.png`.
Final public state saved to `/tmp/company-retry-browser-state.json`: current run
and its item completed, `regenerate_existing`, `web_search_enabled=true`, saved
replacement timestamp non-null. Extraction call sequence was two ordinary
generations then failed searched generation and successful searched retry;
rejected retry created no extraction.

Browser development failures were test-harness issues and corrected: the exact
label locator did not resolve the Mode select (trace showed the retry API was
never reached); use its accessible combobox role. Removing a route while its held
real response was being fulfilled caused `Route is already handled`; retain the
handler after releasing its gate. Bounded direct cleanup can release canary work
even if Playwright's per-test request budget has expired. Owned browser DB resets
occurred only after release, exit 0 and zero connections.

## Runtime, review and cleanup

Read-only ownership audit found only source-mounted `backend-api` and `frontend-ui`
consume the changed production files. Company background execution is inside the
API process. Baked workers/retrieval/recommendation/bootstrap do not import this
Company API module; no model cache rebuild/replacement is needed.

Independent Standards/Spec reviews, runtime rollout/hash/health/live navigation
and final owned-resource cleanup are recorded below after completion.

## Completed closure evidence

Both independent review axes completed with zero actionable findings or material
acceptance gaps; see `reviews.md`. Root verified the important code points and
retains responsibility for final tests and runtime checks.

Restarted only source-mounted `backend-api` and `frontend-ui`, after verifying
there was no active shared Company run. No image rebuild or bootstrap. Runtime
hashes match the changed API module and hook; API/frontend are healthy, frontend
HTTP 200 and public Company list/current reads 200. Embedding-worker,
enrichment-worker, retrieval-api, recommendation-api and db-bootstrap retain
their container IDs, image IDs and start times. See `runtime-before.json` and
`runtime-verification.json`.

After rollout, actual corpus/API read-only desktop/narrow navigation passed:
**2 passed**, 17.1s, `/tmp/company-retry-live-browser.log`, covering Dashboard,
Browser/Detail, Companies/Detail, Scheduler, Crawl Tasks, AI, Add Job lookups and
Settings without writes or page errors. Final full frontend lint passes after
the last browser-harness correction. The backend/frontend suite results above
remain final; no production implementation changed after those gates.

Canary work was explicitly released before graceful shutdown; exit **0**. Owned
`company_retry_lifecycle_test` and `company_retry_browser_test` had **0 connections**
before guarded drop and are absent. Canary removed. Its harness created no Redis
keys or model cache; existing manual-lifecycle UUID test keys are **0** after
fixture cleanup. No wildcard deletion/flush. Shared `jobsdb` OID remains **16384**;
no shared reset/drop or profile mutation. See `cleanup-verification.json`.

All local acceptance is complete. Linked GitHub issue **97** remains open pending
a user manual-QA verdict; local task archival does not close it. The ten older
tasks are preserved, and the UI/UX program remains planning under the active goal.

## Goal extension

The user's explicit UI/UX document request is recorded in
`.trellis/tasks/10-07-ui-ux-improvement-program/prd.md`, with complete section coverage and
prioritized follow-up candidates. Its program remains planning and the broad goal
active. This Company retry task maps to recommendations 5.4/13.1/15.1 and does not
claim completion of the entire UI/UX program. Ten historical tasks are preserved.

Local work commits: Company lifecycle **1370f346**, additive goal program **b5b09d7c**. No push. Current task archival and Session84 retain final evidence.
