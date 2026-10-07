# Verification

Baseline `e2a89ab0`. Root implemented and performed final checks; one-shot scouts
were read-only. Linked issue #99 remains open pending an explicit user manual-QA
verdict. The parent UI/UX program and broad autonomous goal remain unfinished.

## Causal regressions and current components

The first existing-component test failed because Related cards had no named
View details action (1 failed/25 skipped, 1.84s). Minimal single-dialog navigation
passed the same test (1 passed/25 skipped, 875ms). Separate focused regressions
confirmed lost focus on Manual save/cancel and when a saved edit removed the
original Browser opener. These now pass through the actual shared client.

A delayed recommendation response after Back originally pulled focus from an
already entered Manual title field to Close. The added causal test failed on
that focus assertion, then passed after return focus was limited to an operator
still focused on Close. Independent Standards review also found that a successful
detail with failed recommendations had no retry action. The two actual-client
503/10-second deadline regressions failed because Retry related jobs was absent,
then both passed (231ms) with the common current-read retry and edit/capability
guards. Failed locator-only setup attempts were corrected before the respective
production fixes; they are not counted as causal evidence.

The final suite includes **38 JobDetailModal tests** and **45 JobBrowser tests**:
multihop/current rereads, one dialog, Enter/Space/Escape/Tab and original-opener
focus, Back during loading/error, 404/503 and complete explicit retry, 10/15-second
deadlines, late obsolete success/rejection, root replacement/unmount cancellation,
current Related Manual PATCH and edit-exit focus, disabled navigation/retry while
editing, delayed recommendations respecting active form focus, removed/replaced/
loading Browser fallback, applied mode/page/scope/hash/draft/export preservation
and no navigation-induced search/facet reads. Existing Manual save recovery
coverage runs in the full frontend suite.

## Real PostgreSQL, workers and public browser flow

Extended the existing source AI harness instead of creating another API server.
Its parsed `_test` guard executes before database engine imports and its lifespan
rejects nonempty schemas. The owned `related_detail_browser_test` uses actual
public Jobs/Companies/AI routes and production recommendation reads, real Redis
with UUID prefixes, real enrichment/embedding workers and an offline COPY of the
existing model cache. Only external extraction is controlled. New target
availability controls mutate only its stored fixture target; event aggregates
read actual outbox rows. Manual targets are created and edited through public
production endpoints, with their real embeddings and current detail.

Final `aiOriginWorkflow.spec.js`: **3 passed in 19.1s**. At 1366px/760px it opens
saved AI targets with real reasons/null scores and actual similarity targets with
finite numeric scores, returns through current reads, removes a target after the
recommendation read and observes its public 404, restores/retries it, and recovers
a one-shot 503 recommendation-delivery fault with real successful public reads.
It navigates Source → collected peer → Manual, checks edit/cancel/save focus,
actual target PATCH/current title, returns twice, preserves draft/export, and
checks narrow geometry and browser errors. Read-only windows preserve snapshot
marker, extraction inputs and all event-type counts. A first earlier browser run
passed 3 in 22.2s; after the recovery fix, its canary was drained/stopped with exit
0 and only that owned browser DB was recreated empty for the final run.

Screenshots include `/tmp/job-scraper-related-target-760.png` and
`/tmp/job-scraper-related-return-760.png`, personally inspected by root.

## Quality gates and independent review

- Official full backend `pytest tests -q`: **760 passed, 6 skipped in 112.37s**,
  against owned `related_detail_lifecycle_test` and actual UUID-scoped Redis.
- Final frontend: **347 passed across 37 files in 10.61s**.
- Frontend ESLint, production build (**3.33s**), backend Ruff for the changed
  harness, task context validation and `git diff --check` pass. This JavaScript
  frontend has no separate TypeScript compiler gate.
- Independent Standards initially reported one recovery finding, resolved with
  causal tests and independently confirmed by a fresh narrow reviewer (0 final
  findings). Independent Spec review reported 0 findings. Reports are separate.

## Loaded runtime and cleanup

Only frontend was restarted. All three changed production source hashes match
host/container, Vite serves the navigation/retry code, frontend and backend health
are healthy, and all eleven other Compose owners retain ID/image/start time.
See runtime-verification.json.

Post-load direct `http://127.0.0.1:3000` navigation checks: **2 passed in 4.7s** at
1366px/760px. They serve the actual loaded UI and forward only public API paths to
the owned real canary, verify multi-hop/real recommendation retry/edit cancel/
unsaved draft guard/close focus and unchanged inputs/snapshot/event counts. The
initial test proxy accidentally intercepted `/src/api` JavaScript modules; its
URL matcher was corrected to the actual `/api/` boundary. This was a validation
fixture error and required no production change. Separate existing live page
checks use the real shared backend with no interception: **2 passed in 13.7s**,
covering Dashboard, Browser/details, Companies/details, Scheduler, Crawl, AI,
Add Job reference reads and Settings at both widths; no browser page errors.

Both canary runs drained to 0 unpublished events and 0 pending/lag in all four
worker groups. Final canary shutdown exits 0; both owned DBs had 0 connections
before guarded DROP and are absent. Canary container, exact UUID Redis keys and
the owned offline model-cache copy are removed. Lifecycle test keys are 0. Shared
jobsdb remains OID **16384**; existing model caches/owners were preserved. No
wildcard Redis deletion or shared database reset occurred. See cleanup evidence.

## Limits and continuation

Session history is local to the open detail dialog; it does not persist Browser
history or add URL state. A successful Manual mutation retains the existing
Browser refresh behavior. Read-only navigation preserves applied search intent.
No production backend/schema/migration/security changes. Remaining UI/UX coverage
and audited candidates stay in the active parent program; this completed child
does not complete the broad goal. Only this child will be archived; ten unrelated
tasks are preserved. Final local work commit and session number are recorded in
the task metadata and developer journal.

Local work commit: `64990158`. Only this child is archived; Session **86**
records final verification and continuation in the developer journal.
