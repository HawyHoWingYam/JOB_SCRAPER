# Verification — Company outcome feedback

## Delivered behavior

Accepted recommendation source remains 851 lines, SHA256 f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20. Sections 4.1/15.1 drive this selected delivery. Completed, partial and failed initial/polled runs now share a persistent success/warning/danger panel. Unknown is neutral. Command rejection, run-read failure and item-read failure have independent state. Explicit GET refresh preserves known same-ID outcomes and ignores old-ID errors. Saved descriptions remain separate from latest attempt failures and visible during replacement.

## Causal regression evidence

- Original implementation: 7/7 new outcome/read/description tests failed (`/tmp/company-outcome-red.log`). Failures were missing truthful outcome panel, refresh recovery and retained saved content.
- Final focused Company checks: 43 passed (34 existing + 9 new), including saved content while running and a late failed manual read after accepted retry (`/tmp/company-outcome-focused-final.log`).
- Root reviewed the final hook/page/detail/test diff against run identity, controller cancellation, independent error channels and persistence contracts. Fixed old manual/queued-read errors contaminating a new run before final checks. A fresh independent review spawn was attempted but rejected by the agent thread limit; no independent final review is claimed. Earlier read-only Company exploration supplied verified anchors.

## Quality gate

- Final frontend: 393 passed / 40 files; ESLint and production build passed. No separate TypeScript command exists for this JavaScript package.
- Isolated PostgreSQL Company lifecycle: 23 passed, covering real production route/service persistence, failed regeneration, retry cohort/intent and capability rejection.
- Final official backend `pytest tests -q`, inside backend-api with guarded Company contract DB and UUID-scoped Redis fixture: 771 passed, 6 skipped. First broader run lacked the optional Redis fixture URL (760 passed/17 skipped); configured it and reran the official suite to cover those 11 tests. Fixture cleanup deletes only its exact UUID topic keys.
- Docker Ruff check of changed smoke harness and git diff whitespace checks passed. Existing deprecation warnings remain in backend dependencies/time helpers.

Logs: `/tmp/company-outcome-frontend-full-final.log`, `company-outcome-lint-final.log`, `company-outcome-build-final.log`, `company-outcome-contract.log`, `company-outcome-backend-full-final.log`.

## Actual database/API/browser evidence

`companyDescriptionWorkflow.spec.js`: 3 passed (14.0s) against production Company routers/services and real PostgreSQL, replacing only external LLM/profile boundaries with deterministic test responses.

1. Blank/BOM descriptions: Needs AI -> Generate -> completed green -> AI Ready/detail with atomic saved timestamp.
2. Failed Regenerate: failed red, retained saved description and timestamp; stale Web Search capability rejects retry without persistence/extraction; accepted retry creates a distinct frozen run, drops old UI item membership while its own response is held, and replaces description only after success. Original run/items remain unchanged.
3. Actual 3-company Regenerate: 2 succeeded/1 failed produces completed_with_failures amber. Controlled 503 delivery for item/run GET demonstrates last-known state, retained failure membership and explicit recovery. Refresh sends zero POST; exact API snapshots of run/items/failed Company remain equal. Reload renders the same terminal panel. Desktop1366 and narrow760 have no horizontal overflow.

Loaded frontend: `companyRunLoadedReadRecovery.spec.js` 1 passed (2.9s), forwarding only HTTP /api requests to the owned canary. Controlled failed initial discovery recovers through GET; failed item reread keeps failed card, actual saved description/error and retained-content explanation at1366/760; persisted snapshots unchanged and no POST/browser exceptions.

The controlled failures are browser response-delivery injections, not real database failures. Execution and persisted outcomes are actual production service results in the isolated database. No live provider call or shared database mutation was performed. Screenshots: `/tmp/company-outcome-read-failure-{1366,760}.png`, `/tmp/company-outcome-loaded-detail-{1366,760}.png`; root visually inspected the desktop partial/read-failure panel.

## Loaded runtime and cleanup

See `runtime-verification.json` and `cleanup-verification.json`.

- Only frontend-ui restarted. Eleven other owners retain exact container ID/image/start time. Frontend healthy; four changed source hashes match loaded owner and served module contains final action/error/outcome/refresh/detail code.
- Shared backend health and Company list/current-run GETs verified; 25 list rows returned and no current shared run. jobsdb OID16384 retained.
- Canary persisted 3 Companies, 4 runs, 7 items from 7 deterministic extractions; zero active runs. Contract fixture left zero tables.
- Canary stopped gracefully with exit0 and was removed. Both owned *_test databases had zero connections before drop and were removed.
- Read-only scans show zero remaining manual lifecycle/browser test stream keys; cleanup performed zero Redis deletes. No model cache copy was created.

## Boundaries

This delivery changes Company presentation/read recovery and the isolated test harness, not production backend statuses, retry selection, schema, cancellation or provider transport. Explicit refresh rereads the displayed run, discovering current only when none is known. The existing Company create POST remains outside the bounded-read change. General modal focus/Escape, Settings readiness, detail provenance and wider recommendation coverage remain candidates. Security excluded. Issue106 stays open pending explicit user manual QA. Parent program and broad autonomous goal remain unfinished.
