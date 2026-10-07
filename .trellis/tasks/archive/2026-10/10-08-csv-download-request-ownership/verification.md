# CSV tracing ownership verification

## Result

The logged extra GET405 is the local Playwright tracing response-body fallback
after a cross-URL route.continue relay, not a duplicate product export command.
The shared actual-response fetch/fulfill relay removes it without changing public
POST-only export, product download behavior or dependencies. Both original relay
consumers are updated. Detailed distinguishing probes and initiator stack are in
research/request-initiator.md; causal-red.txt records the formal failure.

## Final checks

| Check | Final result |
| --- | --- |
| Frontend full Vitest |425 passed across42 files |
| Frontend ESLint/build |pass; final lint repeated after new failure/reset coverage |
| Official backend `pytest tests -q` in backend-api |786 passed,6 skipped;105.33s |
| Dedicated actual PostgreSQL evidence lifecycle |7 passed |
| Changed private harness Ruff check/format check |pass |
| Actual CSV ownership browser1366/760 |2 passed; explicit tracing flushed, valid ZIPs |
| Original actual Job Detail browser1366/760 plus320 reflow |2 passed |
| Original actual Manual unsent-exit/browser1366/760 |2 passed |
| Final combined CSV+Detail |4 passed in12.5s |
| Final Manual original consumer |2 passed in17.6s |
| Original helper causal substitution |fails exactly on POST200 plus tracing GET405 |

Final actual frontend is the already loaded localhost3000. A temporary config
uses workers1/baseURL3000, no webServer, original retain-on-failure for full flows.
CSV test overrides runner tracing off and explicitly starts/stops its own trace.
Commands: VITE_PROXY_TARGET=owned8015, MANUAL_PRODUCT_EVIDENCE=1 and
LIVE_BROWSER_CANARY=1 with Playwright CSV+Detail; owned8011 and LIVE_BROWSER_CANARY
for the existing Manual test. MANUAL_PRODUCT_EVIDENCE=1 is also set on8015 canary
to exercise original Detail similarity fixtures. No production owner restart.

## Actual data and failure boundaries

- Public production search/export/manual/detail/similar routes execute against
  parsed guarded *_test PostgreSQL, not mocked successful endpoint payloads.
- Final CSV regression downloads actual file bytes, checks name/zero salary/HKD/
  serialized count, and compares exact rows in sixteen tables around read-only
  export. API counters show one POST200 per traced export after trace flush.
- Actual Manual POST preserves payload/types/zero salary and Idempotency-Key,
  produces one receipt; invalid empty command preserves actual422 detail/status,
  issues one POST and leaves persisted snapshot unchanged. Reset of the editable
  seed is intentional setup, before read snapshot ownership begins.
- Original Detail additionally verifies native PATCH, field state/Related Back/
  focus/draft, controlled GET503/retry, filter/CSV/reload and320px layout. Fixed
  persisted vectors exercise actual pgvector metadata, not model/fit quality.
- Original Manual additionally uses actual offline model/worker/UUID-prefixed
  Redis: refused/accepted dirty exits/native reload/Back/Forward, real create/
  update/receipts/events/current embeddings, semantic/hybrid retrieval and CSV.
  Before cleanup:5 jobs/5 companies/8 receipts/4 embeddings/16 published outbox.
  Four lifetime exports are POST200, zero GET, including completed bodies from
  interrupted forced-trace experiments; only final2 passing tests are counted.
- Original tracing experiments, controlled red GET405 and setup/write probes are
  recorded separately. They are not remaining final-green requests. No security,
  provider, model-ranking-quality or snapshot/disk-save guarantees added.

## Interrupted experiments and disposition

Forced runner trace:on hangs at archive teardown after completed body hooks:
Detail120s timeouts and Manual180s timeout/owned runner termination. Debug original
retain-on-failure completes Detail in5.4s; final original suites pass. The general
trace archive cause is not established. Keep original retention and explicit
CSV trace flushing; both final CSV archives are valid. A repeated CSV suite also
exposed an editable-seed dependency, fixed by explicit owned fixture reset before
each test. Neither failed/interrupted experiment is counted as a green result.

## Preservation and cleanup

cleanup-verification.json proves both canaries stopped with exit0, four owned
databases dropped only with zero connections, jobsdb OID16384 retained, exact
canary UUID keys absent and read-only test-prefix scans zero. Manual worker/outbox
drained with pending/lag/unpublished0. Root performs zero Redis cleanup deletions;
harness removes only its exact UUID topic keys. Owned offline cache copy removed;
original model cache untouched. All twelve compose owners retain exact container
ID/image/start time. Product backend/app and frontend/src have no diff. Temporary
loaded-browser config removed; diagnostic artifacts remain outside the repo.

## Review / follow-on

Root read/edited/reviewed exact seams, applicable request/database contracts,
task design, final tests and final evidence. Root review has no unresolved
implementation finding; review.md states practical limits. Independent scout
unavailable at cumulative thread limit. User recommendation851/SHA unchanged.
Child archived locally; issue111 remains OPEN for explicit manual QA. Parent and broad
autonomous goal remain unfinished; accessibility and validated efficiency audits
are subsequent candidates. Local commit/archive/journal do not constitute push,
issue closure or completion of the full UI/UX program.

Recorded commits: implementation132b6da8, archive15af73bb and parent progress
d947cddd. Session95 recorded in journal-3.md. Existing archive evidence comment
6044283663 updated with final causal/green/cleanup evidence, without duplication.
