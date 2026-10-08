# AI run inspection recovery verification — 2026-10-08

## Causal gap and delivered behavior

Loaded baseline `8b124d72` used actual persisted run
`7cdf1e49-8b72-427e-be88-6f3bc29fb167` with272 failed items. Page2 displayed50;
Refresh history followed by controlled item503 displayed0 and removed pagination.
The successful same-scope item projection was cleared before every read. The
new implementation retains all50 through pending/failure with named feedback,
then retries only the item GET on explicit Retry run items. Run detail recovery
rereads selected run/items without history or mutation replay. Successful shrink
from272 to3 corrects page2 to1; successful zero renders the real empty state.
New run/outcome cannot show prior-scope rows/errors; late old responses are
aborted/ignored. Known pending/stale run details remain readable but Retry/Stop
are disabled until their selected GET recovers; exact callback identity remains.

Six new component regressions failed causally before the product change.
The existing fixed5-second selected poll replaced a pending item read; polling
now schedules5seconds after the current reads settle, pauses hidden and resumes
visible. Shared15-second body-inclusive deadlines remain unchanged.

Native320px200% select originally extended right325.8 beyond panel274.2; its
label/select now wrap and the value uses project rem text (14px at100%,28px at
200%, rather than fixed browser default13px). Strict main-width checking also
exposed title/metric/panel intrinsic minima after the select itself fit. Scoped
wrapping/zero minima/bounded padding/narrow metric value rows correct actual
main370/client320 to320/client320. No overflow hiding or enlarged-text reduction.

## Final quality and browser flows

- AIEnrichmentHistory component13 and full frontend **457 passed / 46 files**.
- ESLint and production build pass after the final CSS. JS unit suite is
  unchanged by the final native font-size rule; its exact final behavior is
  covered by computed font-size and browser geometry checks.
- Corpus-dependent cases opt in using `AI_RUN_INSPECTION_READ_API_URL`, set to
  `http://127.0.0.1:8000` for verification. Absent-variable skips are not passing
  evidence. This keeps ordinary fixture runs independent of shared history.
- Final host browser group **9 passed**: new actual-read flows6 at1366/760/320
  each100%/200% root text plus original controlled AI workflows3.
- Loaded frontend at `http://127.0.0.1:3000` repeats the same actual-read6:
  **6 passed**. This proves runtime loading and is not6 more distinct scenarios.
- Actual public history/run/items data; only selected item delivery503 and
  shrink/zero payloads are controlled. Saved membership is not changed.
- Each new flow verifies50 rows/page, exact retained page2 rows, pending/failure,
  item-only GET counts, Enter read retry, shrink/zero/restore, native typeahead,
  actual32px root and28px select at200%, main/panel/control bounds, Close/history
  reopen and reload. Every new browser flow observed0 non-GET API mutations.
- Original intercepted workflows preserve filtered preview, create receipt,
  exact selected Stop/failed-only retry and waiting-run crawl navigation at
 1366/760. These are controlled command flows, not real shared run mutations.
- Root inspected desktop/narrow screenshots and the native All outcomes value;
  its complete28px label and native arrow fit the210px control within228px panel.

## Database, runtime and cleanup

Owned exact `ai_run_inspection_contract_test` was absent before creation. The
parsed `_test` name guard runs before admin connection/DDL; admin PostgreSQL
uses autocommit. Queue snapshot/origin public contracts pass **21 tests** on
actual PostgreSQL (152 existing warnings). Fixture teardown finishes;0 connections
before DROP, owned database absent afterward; shared jobsdb unchanged.

Before/after the final browser groups, four-table REPEATABLE READ / READ ONLY
counts and full-row digests match:1 enrichment_run,1067 enrichment_run_items,
1 app_runtime_settings and22793 event_outbox rows. All12 Compose owners preserve
IDs/images/StartedAt/status and running health; existing bootstrap exit1 retained.
Three changed local/container source hashes match; loaded browser behavior,
computed text sizes and layout prove served implementation. No runtime restart,
canary, provider/model/cache copy or Redis mutation. Temporary Vite5174 listener
absent; generated loaded-test config removed after verification. Owned cleanup
records and readonly snapshot script are in research.

## Review, exclusions and tracking

Root reviewed exact product code/tests, read ownership, artifacts/contracts,
rendered screenshots and current runtime/data/cleanup. The one-shot scout request
was rejected by cumulative thread limit; no independent review claim.

Initial shell-path mistakes and native End/arrow select automation failures are
harness failures, not passing evidence. Plain native-select control reproduced
that keyboard adapter behavior; actual native letter typeahead succeeds. An early
init-script attempt did not preserve200% root size and is excluded. Final tests
assert computed32px root/28px select. The strict320200 overflow failure selected
the additional same-page layout correction; only final post-correction runs
support the quality claim.

No new full-backend-suite, external provider/outage, whole-product WCAG/AT or
browser-zoom claim. Root text resizing is scoped Chromium evidence. Security,
API/schema/query/worker/model/command protocol changes excluded. Ten unrelated
tasks preserved; recommendation source remains accepted851-line SHA
`f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20`.
Issue120 remains OPEN pending explicit manual QA; branch not pushed. Parent and
broad goal remain unfinished.

Implementation `bc6b7b0d`; archive `dab53605`. Existing issue120 completion
comment `6049455858` updated with evidence; issue remains OPEN for manual QA.
