# Dashboard telemetry read state verification — 2026-10-08

## Causal baseline and outcome

At loaded baseline commit `2b238ce6`, an actual `GET /api/ai/overview` returned
`active_runs: 0`, `last_completed_run: null`, and `failed_jobs: 272`. The browser
then received a controlled 503 for that same AI read while the actual overview
and Skills reads succeeded. The Dashboard displayed `Active runs 0` and `No
completed run yet`, making unavailable telemetry look like known empty state;
the top message only said that stale sections existed. The reproduction and
screenshot are in `research/baseline.mjs`, `baseline.json`, and `baseline.png`.

The Dashboard now keeps each read under its existing per-section controller and
renders a named `AI run telemetry` section independently of the operational
overview. Missing/null numeric fields are `Unavailable`; numeric zero remains
zero, and explicit `last_completed_run: null` means no completed run while an
absent field or id is unavailable. Active runs, completion history, failed Jobs,
and Manual readiness are committed from the same successful AI overview payload.
Only that section owns its error and GET retry. The header lists Operational
overview, AI run telemetry, and Skills with Loading/Refreshing/Current/Stale/
Unavailable and section-local timestamps. The summary now says the latest section
update instead of implying an atomic dashboard refresh.

## Quality and user flows

- Focused `Dashboard.test.jsx`: 12 passed, including missing-vs-zero/history,
  stats failure with readable AI data, stale retention/retry and late-read tests.
- Full frontend `npm test -- --reporter=dot`: **448 passed / 46 files**.
- `npm run lint`: pass.
- `npm run build`: pass; Vite transformed 1,827 modules.
- `npx playwright test e2e/dashboardTelemetryReadState.spec.js`: **4 passed**
  at 1366, 760 and 320px plus operational-overview failure recovery.
- Loaded browser check against the actual shared API at 1366 and 320px injected
  controlled AI delivery503 after `route.fetch`; status list/cards showed
  Unavailable, retry restored actual values, and document/telemetry widths fit.
  At 760px the actual AI telemetry remained visible while the stats read failed.
  Actual payloads, controlled statuses, text, and screenshots are in
  `research/loaded-browser.log` and `loaded-*-ai-failure.png`.
- Existing full-flow frontend consumers and governed Skill navigation remain in
  the full 448-test run. No AI command or mutation was triggered by retry.

## Backend/database and runtime evidence

Exact guarded database `dashboard_telemetry_contract_test` was absent before
creation, created through admin PostgreSQL autocommit, and used only through
`JOB_INTELLIGENCE_TEST_DATABASE_URL`. `tests/test_enrichment_queue_snapshot.py`
and `tests/test_ai_origin_filter_options.py` passed **21 tests** with the real
PostgreSQL bootstrap, one-SQL queue snapshot and public overview routes. The
post-test admin check found **0 connections** before DROP and verified the owned
database absent afterward; shared `jobsdb` was untouched. No schema, API, query,
provider, model, Redis or security change was made.

Only the host Vite/browser process was used for loaded UI verification; the
existing 12 Compose owners retained their IDs, images and StartedAt values, with
running health checks valid. Existing `db-bootstrap` exit code1 was retained.
Runtime snapshots are in `research/runtime-before.json` and `runtime-after.json`.
No owned canary, temporary config, model cache copy or Redis mutation remained.

Implementation commit: `a81ced3d`; archive commit: `3723fee9`. The existing
Issue119 completion comment `6049107256` records these outcomes. Research
component/frontend/PostgreSQL logs are concise result summaries; the loaded
browser log contains the actual observed payload/status/text records.

## Limits and review

Controlled 503/delivery failures prove UI recovery, not a real provider or
network outage. No external LLM/source crawl, AI command execution, whole-product
WCAG/assistive-technology/browser-zoom, or independent reviewer claim is made.
Root reviewed exact JSX/CSS/tests, task artifacts, Dashboard/backend contracts,
request ownership, loaded screenshots, runtime and cleanup; the one-shot scout
request was rejected by cumulative thread limit. Issue119 remains OPEN for
explicit manual QA; the branch has not been pushed. Parent and broad goal remain
unfinished, security is excluded, and ten unrelated tasks are preserved.

## Commands

```bash
npm test -- src/components/Dashboard.test.jsx --reporter=dot
npm test -- --reporter=dot
npm run lint
npm run build
npx playwright test e2e/dashboardTelemetryReadState.spec.js --reporter=line
# guarded backend test scope and result recorded in research/postgresql-contract.log
```
