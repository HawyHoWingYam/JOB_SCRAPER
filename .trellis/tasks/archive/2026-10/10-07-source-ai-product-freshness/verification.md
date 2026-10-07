# Verification

Baseline: `71eb335c`. Root owns implementation, final validation and rollout.
No security/schema changes, provider charges, crawl or shared database reset.

## Causal regressions

- Public real-PostgreSQL Source repair/detail test failed twice: retained Python
  Summary/Skills after Kubernetes Description repair were reported current rather
  than stale (1.40s/1.17s). Complete input comparison made the original test pass
  (1.42s).
- After that repair, public filtered AI preview failed at pending count 0 vs 1
  (1.48s). SQL candidate fingerprint comparison restored explicit refresh
  eligibility and passed the same case (1.42s).
- Source/Manual stale modal cases failed before neutral wording (2 failures), then
  all 25 modal cases passed. Retained outputs remain visible.

## Final automated gates

- Backend: **750 passed, 6 skipped**, 93.11s, `/tmp/source-freshness-backend-final.log`.
  Guarded PostgreSQL test URL and the actual `MANUAL_JOB_TEST_REDIS_URL` were
  supplied. Existing warnings are recorded in the log.
- Frontend: **316 passed in 37 files**, 14.83s,
  `/tmp/source-freshness-frontend-full.log`.
- ESLint passed; frontend production build passed in 4.35s.
- Changed Python files pass Ruff; whitespace check passed.
- Complete Source input matrix: **22 passed**, 10.72s. Covers three Sources,
  full Description tail, Unicode/control characters, title/role/attributes,
  metadata stability, missing/historical markers, preloaded ORM and replacement.
- Existing selection tests now use guarded real PostgreSQL. Corrected historical
  fixtures represent verified current outputs; compact run tests use real Job
  parents rather than orphan foreign keys. Partial response fixtures include the
  tables needed by the coherent detail query.

## Actual worker/model/browser lifecycle

`frontend/e2e/aiOriginWorkflow.spec.js`: **1 passed**, 11.2s,
`/tmp/source-freshness-browser-final.log`. Uses the actual embedding-worker image,
PostgreSQL, UUID-scoped Redis, cached sentence-transformer model and offline flags.
Only external extraction is controlled. No duplicate browser harness.

The browser proves Python success/current -> actual Source repair -> retained
Python output/stale -> explicitly filtered refresh -> Kubernetes success/current.
Exactly two extraction inputs and two successful enrichments were observed;
intermediate product reads caused no work. Final saved/current input fingerprints
match. Related Jobs remains AI-ranked with reasons and nullable scores.
`canary-verification.json` retains the public API and state evidence.

Root inspected `/tmp/job-scraper-source-stale-1366.png` and
`/tmp/job-scraper-source-stale-760.png`: stale message, retained Python Summary,
new Kubernetes Description and existing related score presentation are readable.

Initial canary setup failures were environmental: wrong network, then a dev image
without sentence-transformers. Failed containers were terminal before their owned
browser database was recreated. The successful run used the actual ML image and
cache copied before startup. Shared jobsdb was never reset.

## Remaining closure evidence

Independent Standards/Spec reviews, runtime owner verification, deployed health/
live browser checks and owned cleanup are recorded below.

## Completed review, rollout and cleanup

Both independent Standards and Spec reviews completed with no actionable findings
or material acceptance gaps. See `reviews.md`. Root resolved the single final
Ruff unused test import; this has no runtime effect and required no suite repeat.

Rebuilt/recreated enrichment-worker and recommendation-api with Compose
`--profile workers up -d --no-deps`; restarted backend-api/frontend-ui. Runtime
SHA-256 checks match all changed modules in their actual owners. All services run;
API, frontend and recommendation-api are healthy. Embedding-worker, retrieval-api
and db-bootstrap retain the same container IDs and start times. No bootstrap or
model-service recreation occurred. See `runtime-before.json` and
`runtime-verification.json`.

The current corpus has 22,772 Jobs. Complete-input queue counts took 0.223s in a
read-only database check with an 8s statement limit. After rollout, public API
reads all returned 200: stats 0.030s, options 0.429s, explicitly filtered pending
preview 0.069s and historical Source Detail 0.014s. Historical retained successes
without a verifiable marker report stale; no automatic run was created. These
are local observed timings, not a general performance guarantee.

Final live desktop/narrow page navigation: **2 passed**, 16.0s,
`/tmp/source-freshness-live-browser.log`.

Canary exited 0 after application shutdown and actual worker drain. Both owned
`source_freshness_*_test` databases had zero connections before guarded drop and
are absent. Successful browser UUID prefix has zero keys after graceful cleanup;
the terminal failed ML startup's exact UUID contained only two empty streams with
zero consumers/pending, which were removed explicitly. No wildcard Redis deletion
or flush. Canary and the exact guarded owned model-cache directory were removed.
Shared jobsdb OID remains 16384; shared data was never reset or dropped.
See `cleanup-verification.json`.

Local work commit: `62ee80fa`. Current-task archival and Session83 journal retain
these completed verification results. The broad autonomous exploration goal stays
active. Linked GitHub issue #96 has no user manual-QA verdict; task archival does
not close that issue. Ten unrelated active tasks are preserved.
