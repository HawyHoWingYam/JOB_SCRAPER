# Settings readiness verification — 2026-10-08

## Result and source

Selected UI/UX15.2 improvement is implemented, locally loaded and verified.
The broad goal and UI/UX parent remain unfinished. Accepted851-line source
SHA-256 remains `f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20`.
Issue108 stays OPEN pending explicit user manual QA; no push/security changes.

## Causal evidence and final behavior

Original six regression cases failed before implementation: failed probes did
not reread saved readiness; profiles lacked independent saved-state views;
there was no GET-only draft-preserving refresh; edited results remained
applicable; one global result replaced the other profile's result; read failure
could leave the aggregate Ready claim. Initial red log:
`/tmp/settings-readiness-red.log`.

The page now displays saved provider/readiness, recorded test status and current
draft separately. Every probe outcome rereads authoritative saved status.
Company search-only warnings stay separate from ordinary Company readiness.
Per-profile results bind to the actual tested request; editing invalidates
applicability and reverting preserves focus. Refresh retains typed fields and
credentials, performs GET only and does not repeat mutations. Saved-view
failures retain last-known data and remove fresh/Ready claims. Missing runtime
metadata is neutral; incomplete GET/PUT/probe acknowledgements do not establish
success. Deadline and unmount tests verify cancellation/action release.

Root's actual narrow-screen inspection found an additional timezone error:
`2026-10-07T16:30:00` rendered `07 Oct 2026, 04:30 pm HKT` instead of
`08 Oct 2026, 12:30 am HKT`. The new regression failed before the fix
(`/tmp/settings-readiness-time-red.log`). Only the Settings timestamp display
normalizes timezone-free UTC ISO values; explicit offsets remain intact.
Actual persisted timestamps now pass in a Hong Kong browser timezone.

## Quality gate

| Check | Final evidence |
| --- | --- |
| Settings component tests |35 passed:22 existing+13 readiness tests |
| Complete frontend suite |406 passed /41 files, final11.54s |
| Frontend ESLint/build | Passed after production timestamp fix; final lint also covers test synchronization |
| Official backend `pytest tests -q` |778 passed /6 skipped in208.52s, including new actual-PG7 |
| Dedicated actual-PG Settings contracts |7 passed in3.66s |
| Ruff | Passed on both new backend test/harness files |
| Final loaded actual API/PG browser |2 passed in7.4s at1366/760, Hong Kong timezone |
| Existing controlled Settings browser |3 passed in10.1s at1366/1440/760 |
| Read-only loaded panel/reflow inspection |6 profile panels at1366/760/320; no page/region overflow or mutations/probes |
| Diff whitespace | `git diff --check` passed |

Final logs are `/tmp/settings-readiness-{focused-final,frontend-full,backend-full,contract,lint-final,build,loaded-browser,existing-browser}.log`.
An intermediate full frontend run exposed a test synchronization race: the
test tried to focus a still-disabled field as soon as probe feedback appeared,
before its follow-up GET released controls. Root fixed the test to await enabled
controls before simulating edits/another probe; final complete suite passed.
The real browser flows already waited for usable controls and passed.

## Actual contracts and controlled boundaries

The PostgreSQL tests exercise production GET/PUT/POST routes, persistence,
fingerprints and execution gates for both profiles. Failed probes leave saved
configuration unchanged but persist failure metadata and block only their
profile. Changed-draft tests require explicit Save; saved tested fingerprints
become ready. Repeated GET does not probe. Invalid Save leaves the entire view
unchanged. Search failures and unsupported search leave ordinary readiness true.

Browser tests use production routes/services and actual owned PostgreSQL:
edit -> test -> needs-test -> save -> ready, failure -> blocked -> explicit
retest, independent profiles, Company search warning, edited/reverted result
focus, credentials retained during failed GET/recovery, reload persistence.
GET503 is a controlled response-delivery failure. Lost probe response executes
the real POST first and then aborts delivery; GET recovers persisted status,
with exactly one model probe and no automatic replay. Refresh compares complete
GET snapshots and sanitized call lists and observes zero POST/PUT.

Only the external provider boundary is deterministic; no live model/search
network calls or usage/cost/active-run snapshot guarantees are established.
GET/PUT deadlines are15s; probe660s accommodates existing retry budgets.
Response loss does not prove backend work stopped. Timeout/unmount/invalid-body
cases use component-level controlled boundaries.

## Runtime and cleanup

`runtime-verification.json` records original/final owner IDs, images and starts,
matching host/container hashes for both production Settings files, served
`ProfileReadiness`, saved-status copy, response validation, UTC formatting and
probe budget, healthy frontend/shared backend and unchanged accepted source.
Only `frontend-ui` restarted; all11 other compose owners retained exactly.

Two verification cycles each used the guarded owned databases
`settings_readiness_contract_test` and `settings_readiness_browser_test`.
First cycle's canary made20 deterministic model probes across dev2/loaded2;
after the timestamp fix the fresh final loaded2 cycle made10. The final canary
had both ordinary profiles ready and Company search unsupported. Each cycle
stopped gracefully(exit0), removed the owned canary, dropped exactly those two
DBs with0 connections and preserved shared jobsdb OID16384. No model cache
copy/Redis cleanup deletion. Read-only scans found0 remaining test-stream keys.
Final evidence is `cleanup-verification.json`; first-cycle evidence is retained
there alongside the final record. `geometry-verification.json` contains actual
rendered final panel text and dimensions, including corrected timestamps.

## Review and residual scope

Root reviewed changed code, public contracts, meaningful assertions, final
runtime evidence and screenshots. Fresh independent review was unavailable
because spawning hit the thread limit earlier in this session; no independent
signoff is claimed. Existing backend deprecation warnings remain, as do the
official suite's6 skipped tests. Scope does not include dirty-route protection
or durable recovery/replay for Settings saves, pricing, active-run snapshots,
new backend readiness policy, or comprehensive accessibility certification.
Further parent audits remain for detail provenance/accessibility and validated
efficiency features. Security stays excluded.
