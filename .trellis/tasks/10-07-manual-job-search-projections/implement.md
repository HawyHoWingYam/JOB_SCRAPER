# Execution

- [x] Regression test and fix original URL and Manual Entry filter contracts.
- [x] PostgreSQL mutation/outbox tests and projection lifecycle implementation.
- [x] Snapshot freshness regression and read fix.
- [x] Real Redis/worker integration with deterministic embedding provider.
- [x] Isolated live browser create/filter/export/edit flow and runtime ML canary.
- [x] Backend regression tests; frontend tests, eslint, build; independent review.
- [x] Spec update and work commit; archive and journal after verification.

Validation uses disposable PostgreSQL databases whose parsed name ends in _test
and an isolated Redis stream prefix. Never drop tables in the shared jobsdb.
HTTP and browser boundaries are primary; worker integration observes persisted
vectors and retrieval output as the asynchronous projection contract.

Commands: docker compose exec backend-api python -m pytest ...; npm test;
npm run lint; npm run build; npm run e2e -- e2e/manualJobWorkflow.spec.js
(with an isolated API URL). Full-suite checks are recorded with actual counts.

Fault-path coverage also includes reclaim after transient embedding failure and
a real PostgreSQL blocking-pid observation of worker/edit serialization.
