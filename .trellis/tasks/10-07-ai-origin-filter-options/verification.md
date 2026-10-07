# Verification

Baseline: `544a12b59c3b8b4d7e9f040ef74f43600c5aaa00`.

## Regression and public contracts

- Red: all three supported Source cases failed before the owner-query fix.
  Public preview reported one effective Job but filter options returned no
  Origins for the same valid empty Source evidence projection.
- Green: 18 guarded real-PostgreSQL HTTP cases cover pathless JobsDB,
  CTgoodjobs and OfferToday, Manual readiness, empty-node paths, mixed multi-path
  identities and Source-qualified classification selection, missing projection,
  enriched/deleted Jobs, active and terminal reservations and unknown Origin.
- Three frontend cases submit exact Source-only filters, empty classification
  IDs and `all_pending_acknowledged: false` without a global-scope confirmation.
- No schema, evidence eligibility, reservation, scheduling or filter storage
  behavior changed. The API formatter and production UI already support
  source-only option metadata; only the backend query owner needed correction.

## Complete gates

- Backend: **727 passed, 6 skipped**, 77.21s, with real PostgreSQL and scoped Redis
  enabled. Log: `/tmp/ai-origin-backend-full.log`.
- Frontend: **302 passed, 37 files**, 13.02s.
  Log: `/tmp/ai-origin-frontend-full.log`.
- ESLint, production build (5.59s), changed-file Ruff and `git diff --check`
  passed. Build log: `/tmp/ai-origin-build.log`.
- Real browser: `aiOriginWorkflow.spec.js`, **1 passed**, 17.2s.
  Public filter options expose JobsDB with empty taxonomy; the browser selects
  it and launches exactly the seeded Job without all-pending acknowledgement.
  The actual Redis enrichment worker completes one controlled extraction,
  publishes current Summary/Skills/Related Jobs and exactly one success event.
  Completed work leaves pending options and scoped preview becomes zero.
- Root inspected screenshots `/tmp/job-scraper-ai-origin-selection.png` and
  `/tmp/job-scraper-ai-origin-completed.png`; no browser page errors occurred.

## Isolation, reviews and rollout

The browser reuses the Source AI canary, actual enrichment/embedding workers and
cached real model weights. Only external extraction is controlled. Guarded owned
databases are `ai_origin_lifecycle_test` and `ai_origin_browser_test`; the canary
uses a UUID `source-ai-browser-test:` Redis prefix and container
`ai-origin-canary`. No paid provider call or Source crawl is performed.

- Independent Standards and Spec reviews both returned **no findings**; see
  `reviews.md`. No additional code changes were required after the full gates.
- Rebuilt/recreated only the baked enrichment worker with `--no-deps` and
  restarted the source-mounted API. Both running module hashes match root's
  `8ee94f1b380566705ee4685055a4e4650ee1b0ff44cbc4615bd7a74434489c8b`.
  Backend and frontend are healthy; enrichment worker is running.
- Read-only live verification found identical Origin membership in options and
  the authoritative candidate query. Scoped preview matched CTgoodjobs **728**
  and JobsDB **329** pending Jobs; each bounded preview selected 10. Counts are
  an observation at the recorded verification time, not a fixed invariant.
  See `runtime-verification.json`.
- Live desktop (1366px) and narrow (760px) navigation passed **2 tests**, 13.6s,
  including Dashboard, Job/Company details, Scheduler, Crawl Tasks, AI,
  Manual Company suggestions and Settings. No page errors or mutation requests
  were introduced by these checks. Log: `/tmp/ai-origin-live-browser.log`.
- Gracefully stopped/drained and removed `ai-origin-canary`; its exact UUID
  Redis prefix has **zero** keys. Dropped only the two owned `_test` databases
  after verifying zero active connections and parsed-name guards. Shared jobsdb
  OID remains 16384. Removed `/tmp/ai-origin-model-cache`.
  See `cleanup-verification.json`.

Implementation, archive and journal commit references are retained in archived
`task.json` and the developer journal. The standing exploratory goal continues;
this task completes the pending Origin availability defect only.
