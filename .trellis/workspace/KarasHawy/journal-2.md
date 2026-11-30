# Journal - karashawy (Part 2)

> Continuation from `journal-1.md` (archived at ~2000 lines)
> Started: 2026-08-04

---



## Session 57: Review OfferToday keyword coverage

**Date**: 2026-08-04
**Task**: Review OfferToday keyword coverage
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Built a PostgreSQL-read-only OfferToday Job Detail keyword analyzer, completed a bounded 214-request no-write live probe, and recorded an insufficient-coverage verdict with 15 additions, pentest retirement, and angular deferral. Verified 30 focused/listing tests, Ruff, compileall, deterministic rendering, sanitized artifacts, and exact catalog snapshot parity.

### Main Changes

- Detailed change bullets were not supplied; see the summary above.

### Git Commits

| Hash | Message |
|------|---------|
| `1e18f3bd` | (see git log) |
| `0d9b8d6a` | (see git log) |

### Testing

- Validation was not recorded for this session.

### Status

[OK] **Completed**

### Next Steps

- None - task complete


## Session 58: Extend OfferToday keyword review with cross-source evidence

**Date**: 2026-08-04
**Task**: Extend OfferToday keyword review with cross-source evidence
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Reviewed 6,737 JobsDB/CTGoodJobs IT Job Details, completed a 16-request OfferToday no-write probe, and added five supported terms plus two variant/replacement candidates.

### Main Changes

- Detailed change bullets were not supplied; see the summary above.

### Git Commits

| Hash | Message |
|------|---------|
| `4c666b79` | (see git log) |
| `539d626f` | (see git log) |

### Testing

- Validation was not recorded for this session.

### Status

[OK] **Completed**

### Next Steps

- None - task complete


## Session 59: Apply OfferToday keyword pack recommendations

**Date**: 2026-08-04
**Task**: Apply OfferToday keyword pack recommendations
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Applied seven reviewed OfferToday keyword additions and disabled pentest through audited CSV preview/confirm, resulting in 133 enabled terms without launching a crawl or changing Jobs.

### Main Changes

- Detailed change bullets were not supplied; see the summary above.

### Git Commits

| Hash | Message |
|------|---------|
| `e887fc2e` | (see git log) |

### Testing

- Validation was not recorded for this session.

### Status

[OK] **Completed**

### Next Steps

- None - task complete


## Session 60: Skip published jobs during listing crawls

**Date**: 2026-08-04
**Task**: Skip published jobs during listing crawls
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Made JobsDB, CTGoodJobs, and OfferToday listing crawls fail-closed when published job identities already exist; hard-deleted approved historical duplicate listings and obsolete dispatch plans; preserved surviving-row metrics; added a strict removed-dispatch-plan tombstone projection so task board and crawl task APIs remain available.

### Main Changes

- Detailed change bullets were not supplied; see the summary above.

### Git Commits

| Hash | Message |
|------|---------|
| `3b0d7431` | (see git log) |

### Testing

- Validation was not recorded for this session.

### Status

[OK] **Completed**

### Next Steps

- None - task complete


## Session 61: Prevent JobsDB zero-work listing completion

**Date**: 2026-08-05
**Task**: Prevent JobsDB zero-work listing completion
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Preserved the cached JobsDB first-page response when unstable totalCount values produce empty reverse-pagination tails, and made contradictory non-zero advertised scope with zero Job identities fail with bounded evidence instead of completing successfully.

### Main Changes

- Detailed change bullets were not supplied; see the summary above.

### Git Commits

| Hash | Message |
|------|---------|
| `4dd20f42` | (see git log) |

### Testing

- Validation was not recorded for this session.

### Status

[OK] **Completed**

### Next Steps

- None - task complete


## Session 62: Skip historical manual listing identities

**Date**: 2026-08-05
**Task**: Skip historical manual listing identities
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Manual JobsDB, CTGoodJobs, and OfferToday listing staging now skips source identities owned by earlier crawl runs while preserving scheduled and OfferToday identity-conflict behavior. Added cross-source regression coverage and specs, then hard-deleted 993 CTGoodJobs and 1,112 JobsDB redundant pending rows under guarded zero-reference checks.

### Main Changes

- Detailed change bullets were not supplied; see the summary above.

### Git Commits

| Hash | Message |
|------|---------|
| `993de45b` | (see git log) |

### Testing

- Validation was not recorded for this session.

### Status

[OK] **Completed**

### Next Steps

- None - task complete


## Session 63: Retry transient JobsDB listing disconnects

**Date**: 2026-08-12
**Task**: Retry transient JobsDB listing disconnects
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Added bounded cancellation-aware retries for transient JobsDB listing transport failures, regression coverage, structured retry logging, and backend error-handling contracts. Focused 89 tests and broader 524-test backend suite passed.

### Main Changes

- Detailed change bullets were not supplied; see the summary above.

### Git Commits

| Hash | Message |
|------|---------|
| `84a68307` | (see git log) |

### Testing

- Validation was not recorded for this session.

### Status

[OK] **Completed**

### Next Steps

- None - task complete


## Session 64: Complete phased Jev research and offline evaluations

**Date**: 2026-09-23
**Task**: Research Jev use cases and prioritize JOB_SCRAPER integration
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Completed the Jev roadmap from the 640-entry ecosystem screening through native
OpenRouter System One integration, UI-adjustable settings and cumulative budget
accounting, bounded Skill/duplicate/crawl/search/incident evaluations, and an
isolated browser E2E. Phase 2 Skill review was intentionally not implemented
because its independent bilingual reference gate was not met. Canonical GitHub
issues were closed with that distinction preserved, and duplicate sync issues
were closed as duplicates.

### Main Changes

- Added native typed Jev requests, strict receipts, provider-cost settlement,
  persistent microdollar reservations, frozen runs, and secret-safe failures.
- Added Settings UI controls for model, endpoint, masked key, allowance, sample
  limits, concurrency, retries, timeouts, and evidence/recommendation thresholds.
- Added controlled fixtures, read-only export contracts, full-denominator
  metrics, and reports for Skill, duplicate, crawl-quality, search, and incident
  evaluation slices without product writes.
- Added Playwright Settings-to-loopback-provider E2E and excluded `e2e/**` from
  Vitest so unit and browser runners remain isolated.
- Archived the parent and all child tasks. Phase 2 is recorded as not proceeding;
  completed evaluation tasks do not imply production rollout authorization.

### Git Commits

No commit was created in this session. The shared branch has extensive unrelated
uncommitted work, so Jev changes were left uncommitted rather than bundling other
tasks into an unsafe commit.

### Testing

- Backend Jev-focused regression: 80 passed, 1 skipped.
- Ruff, Black check, and Python compileall: passed for Jev-owned Python scope.
- Settings component test: 20 passed.
- Frontend build: passed. ESLint: 0 errors, 1 unrelated warning.
- Playwright Jev browser E2E: 1 passed.
- Full frontend Vitest after runner-boundary fix: 205 passed, 16 unrelated
  Company Industry/current-taxonomy failures.
- Full backend collection remains blocked by seven unrelated OfferToday/current-
  taxonomy collection errors, including an import-time stress script.
- `git diff --check`, JSON validation, and scoped secret scan: passed.

### Status

[OK] **Completed with rollout gates enforced**

### Next Steps

- Commit the Jev scope separately after disentangling shared-file changes from
  the other active worktree tasks.
- Reopen Phase 2 only through a new authorized task after independent English
  and Traditional-Chinese real-case references exist.


## Session 64: Complete Jev adoption and reconcile task portfolio

**Date**: 2026-09-23
**Task**: Complete Jev adoption and reconcile task portfolio
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Committed the authorized repository checkpoint; completed Jev production adoption with PostgreSQL, frontend, Playwright, and real OpenRouter evidence; reconciled manual-QA and superseded Company Industry work; archived seven completed tasks and closed GitHub issues #32, #34, #36, #37, #38, #59, and #62.

### Main Changes

- Detailed change bullets were not supplied; see the summary above.

### Git Commits

| Hash | Message |
|------|---------|
| `4c00a745` | (see git log) |

### Testing

- Validation was not recorded for this session.

### Status

[OK] **Completed**

### Next Steps

- None - task complete


## Session 65: UI usability and data-preserving service replacement

**Date**: 2026-09-23
**Task**: UI usability and data-preserving service replacement
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Completed English laptop UI improvements and recovery-state regressions; frontend lint/build, 232 unit tests and 22 E2E tests pass; rebuilt backend 689 passed/59 skipped. Replaced old Docker app stack using rehearsed retention cutover: 15,537 jobs, 3,460 companies and all 20 retained tables verified by counts/hashes before and after startup. Regenerated all embeddings, finalization passed, live 10-page/two-viewport audit clean. Idle semantic search 5.66s and hybrid 15.93s, both 200/full corpus; related jobs passed. Full restricted old-DB backup preserved under ~/.local/share/job-scraper/backups/2026-09-23-uiux. Runtime history/settings reset, .env retained. No manual QA or GitHub issue closure claimed.

### Main Changes

- Detailed change bullets were not supplied; see the summary above.

### Git Commits

| Hash | Message |
|------|---------|
| `6d686d00` | (see git log) |
| `406400ec` | (see git log) |

### Testing

- Validation was not recorded for this session.

### Status

[OK] **Completed**

### Next Steps

- None - task complete


## Session 66: Scheduler workflow UX implementation and verification

**Date**: 2026-09-23
**Task**: Scheduler workflow UX implementation and verification
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Created parent issue #74 and workflow children #75/#76/#77. Implemented approved Scheduler responsive board, direct editing, review correction, draft preservation, detail scope validation, source-preserving navigation and accurate receipts. Validation: 242 frontend tests, 46 taskControl tests, frontend lint/build and five isolated Playwright journeys passed. Scheduler archived after work commits; #75 remains open for manual QA. No push or deployment; Crawl Tasks and AI Enrichment remain planning.

### Main Changes

- Detailed change bullets were not supplied; see the summary above.

### Git Commits

| Hash | Message |
|------|---------|
| `d09ec64b` | (see git log) |
| `43b245e1` | (see git log) |

### Testing

- Validation was not recorded for this session.

### Status

[OK] **Completed**

### Next Steps

- None - task complete


## Session 67: Complete operational UX workflows and Settings delivery

**Date**: 2026-09-23
**Task**: Complete operational UX workflows and Settings delivery
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Completed Crawl Tasks context-preserving monitoring/events/recovery, AI preview authority and exact-run history/outcomes, and Settings draft/save/test/navigation/return workflows. Scheduler previously delivered as 43b245e1. User approved two work commits and archive of three children plus parent. Verification: frontend 260 tests; lint/build; all 748 backend cases across isolated PostgreSQL/Redis runs; 15 isolated browser and 22 fake-provider integration tests. Screenshot evidence and verification archived with tasks. GitHub issues 74-78 remain open for manual QA. No push, live crawl, or real provider call.

### Main Changes

- Detailed change bullets were not supplied; see the summary above.

### Git Commits

| Hash | Message |
|------|---------|
| `3b460795` | (see git log) |
| `5c4bd0c0` | (see git log) |

### Testing

- Validation was not recorded for this session.

### Status

[OK] **Completed**

### Next Steps

- None - task complete


## Session 68: Unified manual Jev operations and experience search

**Date**: 2026-09-24
**Task**: Unified manual Jev operations and experience search
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Unified all Jev execution under explicit manual controls, removed local Jev monetary limits, preserved provider cost as audit-only telemetry, separated AI Skill extraction from Jev correction, added persisted Related Jobs, compact experience display/search consistency, and verified backend/frontend/PostgreSQL/browser E2E coverage.

### Main Changes

- Detailed change bullets were not supplied; see the summary above.

### Git Commits

| Hash | Message |
|------|---------|
| `4d3e7270` | (see git log) |

### Testing

- Validation was not recorded for this session.

### Status

[OK] **Completed**

### Next Steps

- None - task complete


## Session 69: Scale manual Jev batch operations

**Date**: 2026-09-25
**Task**: Scale manual Jev batch operations
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Completed the Manual Jev batch orchestration follow-up: unified Skills correction, suspected-duplicate, and Related Jobs work behind one explicit confirmation; added date, all-or-bounded Job scope, execution batch size and starting batch; removed mandatory large-scope Preview in favor of fast durable freezing and deferred per-Job eligibility; preserved sticky Stop/manual Resume/idempotent retry; removed local Jev monetary/count ceilings; hardened provider timeout handling and Settings testing; compacted history payloads; clarified Job-versus-operation progress; and changed active-history polling to silent, non-overlapping 60-second reads. Updated issue #82 and left it open only for explicit manual QA acceptance. Quality gate: backend 34 passed/8 skipped, frontend 47 passed, Ruff, ESLint, build, and diff checks passed.

### Main Changes

- Detailed change bullets were not supplied; see the summary above.

### Git Commits

| Hash | Message |
|------|---------|
| `1b8ae7d4` | (see git log) |

### Testing

- Validation was not recorded for this session.

### Status

[OK] **Completed**

### Next Steps

- None - task complete


## Session 70: Constrain and optimize Job Browser search

**Date**: 2026-09-29
**Task**: Constrain and optimize Job Browser search
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Restricted all Job Browser text retrieval modes to Job Description, versioned and rebuilt Description-only embeddings, made semantic and hybrid results honest bounded rankings, corrected committed search-mode UI behavior, added safe schema/index upgrade paths, and verified correctness plus live latency budgets.

### Main Changes

- Detailed change bullets were not supplied; see the summary above.

### Git Commits

| Hash | Message |
|------|---------|
| `3e15c680` | (see git log) |

### Testing

- Validation was not recorded for this session.

### Status

[OK] **Completed**

### Next Steps

- None - task complete


## Session 71: Retire Jev and unify Job AI Enrichment

**Date**: 2026-09-30
**Task**: Retire Jev and unify Job AI Enrichment
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Removed Jev and manual Classification product surfaces end to end; restored Skills and Related Jobs to one validated, atomic AI Enrichment transaction; completed and verified the destructive database cutover with a recoverable local backup.

### Main Changes

- Detailed change bullets were not supplied; see the summary above.

### Git Commits

| Hash | Message |
|------|---------|
| `cacb8a7a` | (see git log) |

### Testing

- Validation was not recorded for this session.

### Status

[OK] **Completed**

### Next Steps

- None - task complete


## Session 72: Fix page loading stalls

**Date**: 2026-10-07
**Task**: Fix page loading stalls
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Offloaded synchronous ORM reads; consolidated queue counts into one SQL snapshot; bounded and cancelled page reads; prevented overlapping cancellation polls; added lightweight Manual Job metadata. Verified 616 backend tests with isolated PostgreSQL/Redis, 263 frontend tests, 27 browser cases, lint/build, and localhost:3000 acceptance. Concurrent overview latency improved from 1.7 seconds to 49-83 ms with unchanged corpus counts. Report: docs/reports/page-loading-2026-10-07.md. No Trellis task created.

### Main Changes

- Moved synchronous ORM reads off the event loop and replaced six queue-count queries with one consistent SQL snapshot.
- Added JSON request deadlines, caller cancellation, current-response guards, and non-overlapping cancellation polls.
- Added lightweight Manual Job filter metadata, regression coverage, and executable page-loading specifications.

### Git Commits

| Hash | Message |
|------|---------|
| `6fc791f9` | (see git log) |

### Testing

- Backend: 616 passed with isolated PostgreSQL and disposable Redis; no skips.
- Frontend: 263 tests passed; ESLint and production build passed.
- Browser: 20 isolated workflows and 7 local service/navigation cases passed; desktop/narrow live reads were rechecked after strengthening assertions.
- Runtime: overview 49–83 ms, AI overview 52–81 ms under concurrent reads; retained corpus counts unchanged. See the diagnostic report for measurements and test boundaries.

### Status

[OK] **Completed**

### Next Steps

- None - task complete


## Session 73: Complete Manual Job search and projection lifecycle

**Date**: 2026-10-07
**Task**: Complete Manual Job search and projection lifecycle
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Completed Manual Entry filtering and original URL contracts, atomic embedding invalidation/outbox events, stale Related Jobs fallback, and edit refresh. Verified 624 backend tests (6 skipped), 263 frontend tests, lint/build, real PostgreSQL/Redis failure and locking regressions, real-model browser canary, and two live navigation checks. Independent standards/spec reviews passed. Refreshed local API, embedding/retrieval/recommendation services and cleaned isolated test databases. Deferred Crawl Tasks page clamping and whitespace-only Company AI eligibility are recorded in the archived task.

### Main Changes

- Unified original URLs and Manual Entry filtering across detail, search, facets, and CSV.
- Added transactional embedding invalidation/outbox work and worker retry/locking guarantees.
- Prevented stale Manual Related Jobs snapshots and refreshed modal/list reads after edits.

### Git Commits

| Hash | Message |
|------|---------|
| `7ceecf0f` | (see git log) |

### Testing

- Backend: 624 passed, 6 skipped; frontend: 263 passed in 36 files.
- Frontend lint/build, changed-Python Ruff, whitespace checks, and independent standards/spec reviews passed.
- Isolated real-model Manual Job browser workflow: 1 passed; shared-app desktop/narrow navigation: 2 passed.
- PostgreSQL/Redis tests cover rollback, duplicate events, empty descriptions, failure reclaim, and observed worker/edit lock contention.
- Refreshed services are healthy; all three retrieval modes accept Manual Entry. Isolated databases and smoke service cleaned up.

### Status

[OK] **Completed**

### Next Steps

- This Manual Job task is complete. The broader exploration goal remains active.
- Investigate Crawl Tasks page clamping and whitespace-only Company AI eligibility; references are in the archived task's exploration-findings.md.


## Session 74: Align Company descriptions and recover Crawl pagination

**Date**: 2026-10-07
**Task**: Align Company descriptions and recover Crawl pagination
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Unified Company list, run eligibility, generation skip, output normalization and UI fallback using ECMAScript trim semantics. Added route-aware Crawl last-page recovery with synchronous request invalidation and current context. Verified 640 backend tests (6 skipped), 272 frontend tests, lint/build/Ruff, 8 isolated browser flows and 2 live desktop/narrow reads. Independent reviews led to tested normalization and route-boundary fixes. Restarted the local API; Pending 777 plus Ready 3460 exactly matches All 4237. Cleaned the three isolated test databases.

### Main Changes

- Shared NULL-safe SQL/Python Company description predicates, normalization and UI fallback; retained stored text and run semantics.
- Canonical Crawl pagination preserves hash/filter/task/audit context and invalidates superseded requests synchronously.
- Guarded real-PostgreSQL Company fixtures and deterministic-LLM browser canary; documented contracts and review outcomes.

### Git Commits

| Hash | Message |
|------|---------|
| `eb990aaf` | (see git log) |

### Testing

- Backend full suite: 640 passed, 6 skipped; frontend full suite: 272 passed in 36 files.
- Frontend lint/build, Python Ruff and whitespace checks passed.
- Isolated browser: Company workflow 1 passed and Crawl workflows 7 passed; shared-app desktop/narrow navigation 2 passed.
- Regression evidence includes whitespace/normalization failures, missing-detail fallback, shrinking pages and synchronous route cancellation; independent review findings were addressed.
- Local API healthy; Pending 777 + Ready 3460 = All 4237. Temporary API and three test databases removed; no external provider/search calls or schema changes.

### Status

[OK] **Completed**

### Next Steps

- This operator consistency task is complete; the broader autonomous exploration goal remains active.
- Reassess other opportunities from authoritative state; Company soft-deletion visibility remains an unconfirmed candidate, requiring contract evidence before a change.


## Session 75: Guard Manual AI publication against concurrent edits

**Date**: 2026-10-07
**Task**: Guard Manual AI publication against concurrent edits
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Manual AI captures coherent facts under a short Job lock, releases before provider await, then rechecks current evidence/authority under the same lock through atomic commit. Superseded responses fail job_evidence_changed, preserving operator edits and prior intelligence; actual run retry publishes current facts. Backend 648 passed/6 skipped, frontend 272 passed, post-review focused45 passed, deterministic-provider real API/PostgreSQL/Redis/worker browser1 passed, live reads2 passed, Ruff/ESLint/build passed. Rebuilt enrichment-worker and restarted API; removed both owned test databases and canary. Next confirmed candidate: Job Browser export lacks deadline and allows export during search submission. Company deletion visibility unconfirmed because no runtime writer. Autonomous goal remains active.

### Main Changes

- Manual AI refreshes coherent facts/evidence under a short Job row lock, releases before provider await, and rejects superseded responses before any intelligence mutation.
- Existing failed-run handling exposes job_evidence_changed and Retry Failed publishes current facts without overwriting operator experience.
- Real PostgreSQL/HTTP concurrency regressions and an isolated real Redis/enrichment-worker browser flow cover both compare/write boundaries.
- Updated executable specs; rebuilt the enrichment worker and restarted the mounted API.

### Git Commits

| Hash | Message |
|------|---------|
| `41d31199` | (see git log) |

### Testing

- Complete backend: 648 passed, 6 skipped; frontend: 272 passed in 36 files.
- Post-review focused suites: 45 passed after strengthening retained projection and identical-facts assertions.
- Isolated real API/PostgreSQL/Redis/worker browser: 1 passed; shared-app read-only navigation at two widths: 2 passed.
- Ruff, ESLint, build and git diff checks passed. Independent Standards review passed; Spec review assertion gaps addressed.
- Both owned test databases and canary removed. Shared jobsdb was not reset; no external AI/search calls or schema changes.

### Status

[OK] **Completed**

### Next Steps

- This concurrency task is complete; the autonomous exploration goal remains active.
- Implement the confirmed Job Browser export deadline/submission-state gap next. Company soft-delete visibility is unconfirmed because no runtime writer exists; do not change its semantics without evidence.


## Session 76: Bound CSV downloads and guard export scope

**Date**: 2026-10-07
**Task**: Bound CSV downloads and guard export scope
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Job Browser CSV uses shared monitored Blob transport, 60s fetch/body/error-body deadline, caller cancellation and current controller guards. Abort on result replacement/unmount, disable export while search commits, retain committed scope/mode for drafts and failed applies, show recoverable timeout alert. Full frontend284 tests36files; focused51; isolated browser2 actualdownloads; existingloading/live7; lint/build passed. Standards/Spec reviews pass. No backend/schema/security changes, no shared data writes. Autonomous exploration goal remains active; review further concrete product boundaries next.

### Main Changes

- Shared monitored apiFetch loop supports JSON and Blob while retaining JSON behavior and structured error metadata.
- CSV has a complete 60-second deadline, abort-on-replacement/unmount, current-controller publication guard and recoverable error alert.
- Export waits for result submission; drafts and failed applies retain committed scope/mode.
- Client/component races and desktop/narrow actual browser downloads verify scope, retry and cancellation; executable specs updated.

### Git Commits

| Hash | Message |
|------|---------|
| `b4df3c90` | (see git log) |

### Testing

- Full frontend: 284 passed in 36 files; focused client/component: 51 passed.
- Isolated export browser: 2 passed with CSV file-content checks; existing loading fixtures and live read-only navigation: 7 passed.
- ESLint, production build, whitespace checks and independent Standards/Spec reviews passed.
- Frontend source mount updated; API/frontend healthy, enrichment-worker running. No backend/schema/security changes or shared data writes.

### Status

[OK] **Completed**

### Next Steps

- This export task is complete; the broader autonomous exploration goal remains active.
- Continue evidence-based exploration of product boundaries; Company deletion visibility remains unconfirmed because no runtime writer exists.


## Session 77: Collected description search lifecycle

**Date**: 2026-10-07
**Task**: Collected description search lifecycle
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Closed collected source description projection gaps across upsert and JobsDB repair with atomic invalidation and durable reconstruction, retained Manual/ingest semantics, retired generic update bypass, and verified PostgreSQL/Redis plus real-model browse/export.

### Main Changes

- Shared JobDescriptionProjection atomically invalidates Description vectors and enqueues durable rebuild for collected upserts, JobsDB repair, and Manual intake.
- Collected writers lock/reload before comparison; queued events read current facts; blanks, identical descriptions and metadata-only edits retain correct projection behavior.
- Retained normal job.ingested crawl/AI metadata and Manual lifecycle event names. Retired unused generic update_job after independent Spec review exposed a bypass; Standards review found no actionable violations.
- Added real PostgreSQL/Redis concurrency, rollback, stale Session, redelivery/reclaim and real-ingest single-encoding regressions, plus real-model browse/detail/ranked-search/CSV workflow.
- Rebuilt ingest/embedding images and restarted backend; verified running source hashes and health. Compose start triggered non-empty bootstrap refusal before DDL, then corrected using up -d --no-deps. All owned test resources cleaned.

### Git Commits

| Hash | Message |
|------|---------|
| `c8a21f4b` | (see git log) |

### Testing

- Final full backend: 677 passed, 6 external-integration skips in 45.10s.
- Frontend: 284 passed across 36 files; ESLint, build, changed Python Ruff and diff whitespace checks passed.
- Final focused lifecycle/Source/isolation suite: 68 passed in 17.80s before the generic-writer review fix; the final complete suite includes that fix.
- Real-model collected workflow: 1 passed in 6.8s; desktop/narrow live navigation: 2 passed in 14.0s.
- Verification: .trellis/tasks/archive/2026-10/10-07-collected-job-search-lifecycle/verification.md.

### Status

[OK] **Completed**

### Next Steps

- This collected Description search task is complete; the broader autonomous exploration goal remains active.
- Next confirmed gap: collected Source AI can publish old Description/title outputs after concurrent repair; Source attribute hashes omit those prompt facts and collected related snapshots bypass freshness checks.
- Separate follow-up: Manual forms lose pending mutation idempotency keys across unmount/remount after a committed response is lost.


## Session 78: Source AI current-input fencing and snapshot freshness

**Date**: 2026-10-07
**Task**: Source AI current-input fencing and snapshot freshness
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Fenced Source AI publication and current related reads; backend709/6skip, frontend284, focused 67, real worker/model browser 1, live2, independent reviews and current local services verified. Isolated resources cleaned; broader autonomous goal remains active.

### Main Changes

Completed Source AI capture/publication and saved-related freshness. A real
JobsDB repair previously committed new Description with unchanged attribute hash
while an old response still returned success. Source AI now captures versioned
full-input fingerprints, releases its read transaction before provider await,
then re-locks/reloads facts and evidence before the single atomic output commit.
Changed/missing/deleted input fails `job_evidence_changed`, retaining every prior
Summary, experience, Skill assignment/mention and Related snapshot.

- Attribute projection hashing is unchanged. Source full fingerprints include
  identity, title, untruncated Description and role-relevant legacy labels;
  Manual evidence/operator authority stays compatible.
- Source Related snapshots require current Source facts/projection hash read in
  one SQL statement. Historical attribute-only hashes fall back to deterministic
  similarity without AI calls, data reset or automatic historical regeneration.
- Real PostgreSQL proves all three Sources, complete output retention, full
  Description tail changes, same facts/metadata-only success, missing/deleted
  evidence, stale preloaded ORM objects and observed final publication locks.
- Backend full 709 passed/6 skipped (48.53s); final focused 67 passed (18.56s);
  frontend 284 across 36 files (11.81s); Ruff/ESLint/build/diff passed.
- Real Redis enrichment worker + real cached model browser 1 passed (9.9s),
  including source repair while extraction waits, failed monitor, failed-only
  retry and visible current Summary/Kubernetes Skill/AI-ranked target and reason.
  Only external insight extraction was controlled. Root inspected screenshot.
- Independent Standards and Spec reviews both reported no actionable findings.
- Rebuilt/recreated enrichment-worker and recommendation-api with up --no-deps,
  restarted API, confirmed 12 runtime module SHA-256 matches. Healthy APIs and
  desktop/narrow production navigation 2 passed (13.9s).
- Both owned test databases, canary container, scoped Redis keys and temporary
  model cache removed. No shared jobsdb reset/drop, schema migration, paid call,
  Source recrawl or push.

Authoritative task evidence: `.trellis/tasks/archive/2026-10/10-07-source-ai-freshness/`
contains PRD/design, verification, independent review and runtime hashes. Work
commit 61abaf1b; archive commit recorded in this session's commit list. Broader
unlimited autonomous exploration goal remains ACTIVE; this task completion does
not complete that goal.

Confirmed follow-up candidates:

1. Prior Manual mutation recovery finding remains: response lost after commit,
   then form/page remount drops keyRef and cannot replay the original receipt;
   create can lead through duplicate warning/Add anyway to a duplicate Job. Root
   must choose persistent pending-command recovery, not merely rotate keys.
2. Source Jobs without classification paths are eligible but absent from Origins
   choices. Canary overview pending 1/eligible 1 while pending/filter-options returns
   sources[]. Browser used existing acknowledged all-pending Start for this task.
3. Current detail screenshot shows `0%` on AI-ranked Related Jobs despite no
   similarity score in saved AI rows, plus adjacent Employment Types/reason text.
   Inspect presentation by result_source; source freshness change did not add UI.


### Git Commits

| Hash | Message |
|------|---------|
| `61abaf1b` | fix(ai): fence Source results against current input facts |
| `104b646c` | chore(task): archive 10-07-source-ai-freshness |

### Testing

- Full backend: 709 passed, 6 external-integration skips in 48.53s.
- Final focused Source/Manual lifecycle, unified output, reader and isolation: 67 passed in 18.56s.
- Frontend: 284 passed across 36 files; Ruff, ESLint, build and diff checks passed.
- Real worker/model browser: 1 passed in 9.9s; production desktop/narrow navigation: 2 passed in 13.9s.
- Independent Standards/Spec reviews passed; 12 runtime source hashes match workspace.
- Evidence: .trellis/tasks/archive/2026-10/10-07-source-ai-freshness/verification.md.

### Status

[OK] **Completed**

### Next Steps

- This Source AI task is complete; the broader autonomous exploration goal remains active.
- Next confirmed data-integrity candidate: preserve Manual pending-command identity across form/page remount after a committed response is lost.
- Other confirmed candidates: classification-free Source Origin filter choices, and AI-ranked Related Jobs score/reason presentation. See evidence above.


## Session 79: Recover Manual Job saves after lost responses

**Date**: 2026-10-07
**Task**: Recover Manual Job saves after lost responses
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Completed same-tab recovery for submitted Manual create/edit after response loss,
remount, navigation and reload. Verified exact command replay and stable durable
counts through real PostgreSQL, Redis, worker/model and browser flows.

### Main Changes

- Retain normalized payload, Idempotency-Key and Company label before sending,
  scoped by API URL/method/Job. Restore explicit Retry previous save and lock
  unresolved fields. Replay previously approved duplicates without new identity.
- Preserve unknown outcomes on timeout, network/body failure and unmount. Ignore
  stale callbacks and duplicate synchronous submissions. Definitive rejection
  permits correction; storage errors preserve recovery or prevent dispatch.
- Added regression coverage and project contract. Independent Standards and Spec
  reviews found no actionable issue. Production server receipt/schema unchanged.

### Git Commits

| Hash | Message |
|------|---------|
| `23297b33` | fix(manual-jobs): recover saves after lost responses |
| `ce90d5fc` | chore(task): archive 10-07-manual-job-command-recovery |

### Testing

- Regression failed before the fix and passes now; focused 38 passed.
- Frontend: 299 passed across 37 files in 9.01s. Backend with owned real PG/Redis:
  709 passed, 6 skipped in 54.63s. ESLint, build, Ruff and whitespace checks passed.
- Real browser/model: 1 passed in 19.6s. Committed create/PATCH/approved duplicate
  responses were dropped, then remount/reload/replay returned the same Jobs with
  stable Company, receipt and outbox counts. Detail, CSV and text/semantic/hybrid
  search show current edited Description after real all-MiniLM-L6-v2 indexing.
- Local frontend restarted; 3 source/runtime SHA checks match. Live desktop/narrow
  reads: 2 passed in 13.5s. Canary removed; both owned *_test databases dropped
  after zero sessions; UUID Redis keys and temporary model cache removed.
- Shared jobsdb never reset/dropped; no schema/security change, paid AI or crawl.
- Evidence: .trellis/tasks/archive/2026-10/10-07-manual-job-command-recovery/verification.md.

### Status

[OK] **Completed**

### Next Steps

- The broad autonomous exploration goal remains active.
- Investigate Origin choices for eligible Source Jobs without classification paths,
  already confirmed in the previous Source AI canary.
- Preserve the ten unrelated active Trellis tasks.


## Session 80: Pending AI Origin availability without classification paths

**Date**: 2026-10-07
**Task**: Pending AI Origin availability without classification paths
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Completed pending Origin availability for eligible Source Jobs with empty or
missing classification paths. Public options now match the same pending Job
population as preview; real scoped browser submission completes enrichment.

### Main Changes

- Start filter options with the shared pending candidate subquery and outer join
  optional path/node evidence. Preserve Source-qualified populated paths and
  Manual readiness; remove the separate Manual compensation query.
- Retain explicit source-only options with empty taxonomy, without legacy scalar
  promotion, invented paths or all-pending acknowledgement. Production formatter
  and frontend already support this shape and need no behavioral modification.
- Add 18 real PostgreSQL HTTP cases, three frontend cases and a real API/Redis
  worker browser test. Update backend/frontend contracts. Independent Standards
  and Spec reviews returned no findings.

### Git Commits

| Hash | Message |
|------|---------|
| `13fccb4d` | fix(ai): include pathless origins in pending filters |
| `2f318f20` | chore(task): archive 10-07-ai-origin-filter-options |

### Testing

- Red: all three Source-only options regressions failed against the old query;
  preview reported one effective Job while options omitted its Origin.
- Full backend: 727 passed, 6 skipped in 77.21s with owned real PG/Redis enabled.
  Frontend: 302 passed across 37 files in 13.02s. ESLint, build (5.59s), changed
  Ruff and whitespace checks passed.
- Real worker/model browser: 1 passed in 17.2s; explicit JobsDB scope creates the
  exact seeded run without acknowledgement, completes one extraction, publishes
  Summary/Skills/Related Jobs and leaves pending options. Root inspected images.
- Rebuilt/recreated only enrichment worker with --no-deps and restarted API.
  Both module SHA hashes match; backend/frontend healthy and worker running.
  Live options and scoped preview match candidate counts (CTgoodjobs728,
  JobsDB329). Read-only desktop/narrow navigation: 2 passed in 13.6s.
- Drained/removed canary, verified zero exact-prefix Redis keys, dropped only both
  owned *_test databases after zero active sessions, and removed cached model
  copy. Shared jobsdb OID preserved; no schema/security change or paid AI/crawl.
- Evidence: .trellis/tasks/archive/2026-10/10-07-ai-origin-filter-options/verification.md.

### Status

[OK] **Completed**

### Next Steps

- The standing autonomous exploration goal remains active.
- Revalidate persisted stale/unknown AI Origin filters that can become invisible
  while retaining scope; this task deliberately preserves filter persistence.
- Inspect AI-ranked Related Jobs score/reason presentation against authoritative
  current API/browser behavior before choosing another implementation.
- Preserve the ten unrelated active Trellis tasks.


## Session 81: Retained AI filter visibility and exact removal

**Date**: 2026-10-07
**Task**: Retained AI filter visibility and exact removal
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Completed visible, individually removable retained AI selections without silently
changing explicit run scope when pending metadata changes. Real worker flow proves
stored conditions constrain preview until deliberately removed and remain visible
after completion/reload with no pending Origin choice.

### Main Changes

- Add an always-visible Selected filters summary for Origins and both Source
  classification levels, independent of search and Manual-only hidden controls.
  Current full-hierarchy labels win; raw IDs remain visible when absent.
- Treat pending choices as metadata rather than explicit-scope authority. Show
  absence only after successful reads; loading/error/retry retain all conditions.
- Exact per-value removal preserves other predicates/dates/limit and clears
  transient acknowledgement. Final removal cannot preview global pending scope
  until fresh acknowledgement; old preview identity invalidates immediately.
- Independent Standards review clean. Spec review found cross-Origin label lookup
  used scoped options. Root reproduced red, fixed complete-hierarchy normalization
  and retained selector cascades; fresh focused reviewer confirms resolution.

### Git Commits

| Hash | Message |
|------|---------|
| `5ad42d56` | fix(ai): keep retained filter selections visible |
| `f2856885` | chore(task): archive 10-07-ai-filter-selection-visibility |

### Testing

- Original missing-summary regression and review-discovered label regression both
  failed before their fixes. Six meaningful added component cases cover absent/
  unknown/mixed conditions, search, Manual hiding, metadata load/error/retry,
  exact payload/storage preservation and acknowledgement reset.
- Final frontend: 308 passed across37 files in20.85s. ESLint, build7.32s and
  whitespace passed. Relevant real PostgreSQL public HTTP/queue:20 passed23.60s.
  Backend production unchanged; prior full backend727/6skip remains baseline.
- Real PG/Redis/enrichment+embedding worker browser:1 passed14.9s. Missing parent/
  child IDs constrain preview0; explicit removals allow exact JobsDB run1, current
  Summary/Skills/Related snapshot and one success event. Reload retains absent
  JobsDB scope0; final removal produces no unacknowledged global preview.
- Root inspected desktop/narrow images. Post-label-fix live real HTTP/browser
  verifies qualified cross-Origin labels and unchanged Manual hiding/zero scope.
  Final live navigation desktop/narrow:2 passed15.8s.
- Source-mounted frontend restarted; JSX/CSS hashes match and API/frontend healthy.
  Canary drained/removed; both owned *_test databases dropped after zero sessions;
  exact UUID Redis prefix empty and model cache copy removed. Shared jobsdb OID
  preserved. No schema/security change, paid AI or Source crawl.
- Evidence: .trellis/tasks/archive/2026-10/10-07-ai-filter-selection-visibility/verification.md.

### Status

[OK] **Completed**

### Next Steps

- The standing broad autonomous exploration goal remains active.
- Fix confirmed Related Jobs presentation mismatch: AI snapshot has ordered
  reasons without a numeric score; schema serializes combined_score:null and UI
  Number(null) displays0%. Revalidate exact code and fix ordinal/score rendering.
- Preserve the ten unrelated active Trellis tasks.


## Session 82: Truthful Related Jobs scores and readable reasons

**Date**: 2026-10-07
**Task**: Truthful Related Jobs scores and readable reasons
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Saved AI ranking now retains its order and readable reasons without invented
percentages. Similarity presentation accepts only finite numbers, preserving true
zero and ordinary rounding while clearly indicating missing scores. The complete
HTTP, worker/model and browser lifecycle is verified and the frontend is deployed.

### Main Changes

- JobDetailModal uses result_source to hide score badges for saved AI ranking;
  optional AI numeric fields do not turn ordinal ordering into a percentage.
- Similarity accepts finite numeric scores only; omitted/null/blank/boolean/string
  inputs show Score unavailable. Actual zero remains 0% and 0.976 rounds to 98%.
- Each recommendation reason has a separate paragraph and metadata wraps with
  spacing. Root screenshot inspection caught and corrected joined reason text.
- Existing PostgreSQL snapshot test now checks real HTTP null serialization,
  exact target order and reasons. Existing Source canary browser flow verifies
  successful AI ranking and then input repair/current embedding similarity.
- Product-surface specs record the score/source authority and regression contract.

### Git Commits

| Hash | Message |
|------|---------|
| `c7d3e9d8` | fix(jobs): separate AI ranking from similarity scores |
| `092e645c` | chore(task): archive 10-07-related-jobs-score-presentation |

### Testing

- Original AI null-score rendering failed the regression before the fix; final
  focused Job Detail suite 23 passed. Full frontend 314 passed across 37 files in 20.34s;
  ESLint, production build 7.71s, changed backend test Ruff and whitespace passed.
- Full real PostgreSQL/Redis-enabled backend 727 passed, 6 skipped in 85.58s, including
  serialized ordered AI reasons with explicit null score fields.
- Actual enrichment/embedding worker, cached model, PG/Redis and browser flow:
  1 passed in 7.9s. Source Python success returns saved AI reasons/null scores;
  repair to Kubernetes makes that snapshot stale and actual embedding publication
  yields deterministic similarity. Observed 0.6689 renders 67% at 1366/760px; expected
  UI score derives from the API rather than hardcoded model output. Exactly one
  extractor invocation and one enrichment success event; no page errors.
- Independent Standards and Spec scouts returned no actionable findings. Root
  personally inspected all four final AI/similarity desktop/narrow screenshots.
- Source-mounted frontend restarted; runtime JSX/CSS SHA-256 hashes match and
  frontend/API healthy. Final live desktop/narrow navigation 2 passed in 16.9s.
- Canary drained/removed; both owned *_test databases dropped after zero sessions;
  both exact UUID Redis prefixes empty and owned model cache removed. Shared jobsdb
  OID 16384 preserved. Production backend/schema/ranking unchanged.
- Evidence: .trellis/tasks/archive/2026-10/10-07-related-jobs-score-presentation/verification.md.

### Status

[OK] **Completed**

### Next Steps

- The standing broad autonomous exploration goal remains active.
- Revalidate Source AI freshness: after Description repair to Kubernetes, related
  snapshot is stale and similarity correctly takes over, but public detail still
  reports job_intelligence_freshness:current and retains Python Summary/Skills
  without a visible stale warning. Exact observation is saved in task research.
  Retention is intentional; investigate the authority for communicating freshness.
- Preserve the ten unrelated active Trellis tasks. Linked issue #95 has no manual
  QA verdict from the user; task archival does not close that issue.


## Session 83: Truthful Source AI freshness and explicit stale refresh

**Date**: 2026-10-07
**Task**: Truthful Source AI freshness and explicit stale refresh
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Retained Source AI outputs now communicate complete-input freshness. Source facts
repair preserves old Summary/Experience/Skills and success time, while marking
these outputs stale. Eligible stale Sources can be explicitly refreshed using
existing filtered runs; successful replacement restores current. The full
API/database/worker/UI lifecycle is verified and affected services are deployed.

### Main Changes

- Detail reads Job, saved snapshot and current Source/Manual hashes coherently;
  refreshes preloaded ORM facts and undeferred Source identity. Source currentness
  requires a verifiable full-input marker, including full Description and Source
  attributes. Missing/historical marker or missing evidence reports stale.
- Pending selection compares the same complete input inside PostgreSQL before
  count/limit/options/frozen selections. Python publication and SQL share the
  canonical field inventory. Verified current success stays excluded; absent
  Source evidence stays ineligible. Reads never reset outputs or enqueue work.
- Job Detail uses neutral stale refresh copy for Source and Manual while retaining
  old intelligence. No new public schema, migration or refresh operation.
- Existing selection tests now use guarded PostgreSQL; fixtures encode matching
  success fingerprints, real parent foreign keys and coherent-read table needs.
- Existing real-worker browser flow extends through current -> Source repair ->
  retained stale -> explicit filtered refresh -> current, without a second harness.
- Product-surface and AI-run specs retain the complete-input/refresh contract.

### Git Commits

| Hash | Message |
|------|---------|
| `62ee80fa` | fix(ai): expose stale Source intelligence and allow explicit refresh |

### Testing

- Public PG Detail regression failed twice before the fix (current vs stale), then
  passed. A second public pending-preview regression failed at 0 vs 1; SQL selection
  fixed that independent lifecycle gap. Source/Manual stale modal regressions were
  red before neutral copy and all 25 modal cases then passed.
- Final backend with guarded PostgreSQL and actual scoped Redis enabled:
  750 passed, 6 skipped in 93.11s. Full frontend: 316 passed across 37 files in
  14.83s. ESLint, production build 4.35s, changed Python Ruff and whitespace passed.
- Complete Source input matrix: 22 passed, covering three Sources, full Description
  tail, Unicode/escaping, title/role/attributes, metadata stability, absent/history
  markers, missing evidence, preloaded ORM and successful replacement.
- Actual enrichment/embedding workers, cached real model, PostgreSQL/Redis and
  browser: 1 passed in 11.2s. Python retained intelligence becomes stale after
  Kubernetes repair; explicit Run refresh replaces it and returns current.
  Exactly two extractor calls and two success events; intermediate reads caused
  no work. Saved/current hashes match. Root inspected readable 1366/760px screens.
- Independent Standards and Spec reviews found no actionable findings or material
  acceptance gap. Runtime-owner scout identified recommendation-api as a shared
  fingerprint consumer in addition to the API/enrichment worker/frontend.
- Rebuilt/recreated enrichment-worker/recommendation-api with --no-deps, restarted
  mounted API/frontend. All changed runtime hashes match; health checks passed.
  Embedding/retrieval/bootstrap containers and start times were preserved.
- Current 22,772-Job corpus queue query took 0.223s; deployed public stats/options/
  preview/detail all returned 200 within 0.429s. These are local observations.
  Final actual live desktop/narrow navigation: 2 passed in 16.0s.
- Canary drained and exited 0; both owned *_test databases dropped only after zero
  connections. Successful UUID Redis prefix empty; failed-startup UUID had only two
  empty/no-consumer streams, removed explicitly. Canary/exact owned cache removed.
  Shared jobsdb OID 16384 preserved; no reset, paid provider work or crawl.
- Evidence: .trellis/tasks/archive/2026-10/10-07-source-ai-product-freshness/verification.md.

### Status

[OK] **Completed**

### Next Steps

- The standing broad autonomous exploration goal remains active; continue finding
  and revalidating product-state and cross-layer lifecycle gaps before implementing.
- Historical Source success without a verifiable marker is now stale and explicitly
  selectable; no automatic backfill or run. Keep retained output until replacement.
- Preserve ten unrelated active Trellis tasks. Linked issue #96 has no user manual
  QA verdict; task archival does not close that issue.


## Session 84: Company retry lifecycle and UI/UX goal extension

**Date**: 2026-10-07
**Task**: Company retry lifecycle and UI/UX goal extension
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Completed Company retry readiness and run-owned UI outcomes; real PG/API/browser and full gates passed; added UI/UX recommendations to the active goal program.

### Main Changes

Completed Company AI retry lifecycle from baseline c303313c. Current retries retain active-run authority, validate current ordinary/search readiness before creating work, surface actionable 409, preserve original mode/limit/failed IDs/search intent and retain saved descriptions until successful replacement. UI projections belong to run IDs; new retries discard old failures immediately and late old reads cannot commit. Root implemented and ran final checks; one-shot scouts explored and reviewed only.

Verification: real guarded PostgreSQL HTTP23 passed (10.95s), Company component34 passed, official backend759 passed/6 skipped (93.39s), frontend319 passed/37 files (13.07s), actual existing PG/API/browser2 passed (10.6s), post-rollout live desktop/narrow browser2 passed (17.1s), full lint/build/Ruff/whitespace passed. Causal capability, item ownership and rejection-reason red/green evidence recorded. Initial unscoped pytest collection imported an unrelated old temporary script; corrected to the official tests directory. Browser harness locator/held-route cleanup issues were isolated and corrected before final pass.

Both independent Standards/Spec reviewers returned zero actionable findings. Restarted only source-mounted backend-api/frontend-ui; matching hashes, healthy services and actual public reads confirmed. Embedding/enrichment/retrieval/recommendation/bootstrap container/image/start times unchanged. Released and drained canary (exit0), removed container and two owned company_retry_*_test databases after zero connections; manual UUID test Redis keys0, no canary Redis/model cache, shared jobsdb OID16384 retained. Linked issue97 remains open without a user manual-QA verdict. Ten unrelated tasks preserved.

Latest explicit user instruction adds docs/UI_UX_IMPROVEMENT_RECOMMENDATIONS.md to the ongoing autonomous goal. Root read all2867 lines and recorded durable coverage/dispositions in .trellis/tasks/10-07-ui-ux-improvement-program/prd.md, created --no-start so the active Company work continued. Goal tools cannot edit an active objective's text; additive scope is preserved in project artifacts without falsely completing/replacing the goal. Security/rate-limiting recommendations remain excluded under standing instruction. Document old claims/examples require current evidence. Program remains planning and broad goal ACTIVE.

Next priority: freshly verify/implement Job Browser collection-shrink recovery using existing applied scope/mode request ownership and real PG/API/browser seams; no false empty page for nonzero totals. Then audit terminology/loading/error recovery, Detail organization/focus, Dashboard metrics and accessibility, including observed Company terminal failure summary using green success styling. Crawl collection-shrink recovery is already reported complete; do not duplicate it. Database/index/cache/architecture changes require real query/latency/freshness evidence before selection. Full UI/UX coverage and remaining selected deliveries are unfinished.

Work commits: 1370f346 Company lifecycle; b5b09d7c additive UI/UX goal program. Archived only .trellis/tasks/10-07-company-ai-retry-lifecycle. No push.


### Git Commits

| Hash | Message |
|------|---------|
| `1370f346` | (see git log) |
| `b5b09d7c` | (see git log) |

### Testing

- Real PostgreSQL Company HTTP: 23 passed; Company components: 34 passed.
- Official backend: 759 passed, 6 skipped (93.39s).
- Frontend: 319 passed across 37 files (13.07s); lint/build/Ruff/whitespace pass.
- Actual database/API/browser Company lifecycle: 2 passed (10.6s).
- Post-rollout actual corpus navigation at desktop/narrow widths: 2 passed (17.1s).
- Standards/Spec independent reviews: zero actionable findings.
- Runtime hashes and health match; unaffected owners preserved; owned resources
  removed after drain and zero connections, shared jobsdb OID 16384 retained.

### Status

[OK] **Company retry task completed and archived; UI/UX program planning; broad goal active.**

### Next Steps

- Follow `.trellis/tasks/10-07-ui-ux-improvement-program/prd.md` as the explicit
  UI/UX goal extension; keep security recommendations excluded.
- Reconfirm and implement Job Browser collection-shrink recovery under existing
  applied-scope/mode and request ownership; verify full public lifecycle.
- Audit current feedback/terminology, Detail organization/focus, Dashboard and
  accessibility; require measured evidence before database/architecture changes.
- Preserve ten unrelated tasks; issue #97 awaits a user manual-QA verdict.


## Session 85: Job Browser page recovery under UI UX goal

**Date**: 2026-10-07
**Task**: Job Browser page recovery under UI UX goal
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Completed applied-scope page recovery, real PG/API/browser and full gates, frontend rollout/cleanup; UI UX program and broad goal remain active.

### Main Changes

Completed Job Browser page recovery from baseline c16a9612. Empty nonzero out-of-range reads strictly descend to the latest last page under the original generation/controller, same captured applied scope/mode/size, no intermediate empty commit. True zero normalizes to page1 without extra read; unchanged drafts/facets/export intent; failure/deadline retains successful rows and actionable errors; route/unmount cancels the full chain and late responses cannot change current state. Offset reads remain ordinary concurrent reads, without snapshot claims. Root implemented and ran final checks; one-shot scouts explored/reviewed only.

Causal first regression failed on expected corrective call3 versus actual2, then passed with the minimal production fix. Existing component suite41 passed (3.77s), including all retrieval modes, repeated4→3→2 shrink, truezero, drafts/facets/applied export, failure/change/deadline and route/unmount races. Real guarded PG public HTTP suite21 passed (7.47s): oldpage2 becomes empty with survivor total1, correctedpage1/CSV, then truezero. Existing collected harness extended with owned cohort/removal controls; actual PG/Redis/offline MiniLM/API/browser3 passed (12.2s), desktop1366/narrow760 page3→2 after49→25, page2→1 after25→1, deferred loading/export ownership and actual25-row CSV, truezero; prior actual semantic/hybrid repair/CSV retained.

Official full backend760 passed/6skipped (87.12s), frontend330 passed/37files (10.87s), lint/build3.18s/Ruff/whitespace and validated JSONL contexts pass. Independent Standards/Spec reviews both zero findings. Updated search/loading executable contracts and parent UI/UX program delivery matrix; corrected older query-test attribution (SQLite lower query versus actual public PG HTTP).

Restarted only frontend-ui. Matching host/container SHA256 and served recovery code, healthy frontend/API, unchanged IDs/images/start times of all eleven other Compose owners. Loaded-frontend actual live navigation2 passed at desktop/narrow (16.7s), no browser errors. Owned canary drained0 unpublished/pending/lag, exit0; exact UUID Redis keys0 and lifecycle-test keys0; owned job_page_lifecycle_test/job_page_browser_test removed after0connections; canary and exact model cache copy removed. Shared jobsdb OID16384/model caches retained.

Work commit ee3474f4; archive0432070e only this child. Issue98 remains open without user manual-QA verdict. No push. Parent .trellis/tasks/10-07-ui-ux-improvement-program remains planning with user document as explicit input to the ongoing broad goal; ten unrelated tasks preserved. Security/rate-limiting excluded. Next: audit current terminology/loading/error recovery, Detail organization/focus, Dashboard metrics/accessibility, including Company terminal failure color. Require current query/latency/freshness evidence before database/cache/architecture changes. Parent coverage and broad autonomous goal remain unfinished.


### Git Commits

| Hash | Message |
|------|---------|
| `ee3474f4` | (see git log) |

### Testing

- Causal focused red/green; Job Browser components41 passed; public PG HTTP21 passed.
- Official backend760 passed/6 skipped (87.12s); frontend330 passed/37 files (10.87s).
- Actual PG/Redis/model/API/browser3 passed at1366/760 (12.2s), including CSV.
- Loaded frontend read-only live navigation2 passed (16.7s), no browser errors.
- Lint/build/Ruff/whitespace/context validation pass; both independent reviews0 findings.
- Runtime hash/health and unchanged other owners verified; owned resources cleaned
  after drain/0 connections, shared jobsdb OID16384 retained.

### Status

[OK] **Page recovery completed and archived; UI/UX program planning; broad goal active.**

### Next Steps

- Continue `.trellis/tasks/10-07-ui-ux-improvement-program/prd.md` coverage audit.
- Audit feedback/terminology, Detail organization/focus, Dashboard/accessibility,
  including Company terminal failure styling; validate actual gaps before selection.
- Require measured query/latency/freshness evidence for database/cache/architecture work.
- Preserve ten unrelated tasks; issue98 awaits explicit user manual-QA verdict.


## Session 86: Related Job navigation and keyboard continuity under UI UX goal

**Date**: 2026-10-07
**Task**: Related Job navigation and keyboard continuity under UI UX goal
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Delivered current Related navigation and recoverable reads with keyboard/edit continuity; full suites, real PG/API/browser and loaded runtime checks passed; parent/broad goal remain active.

### Main Changes

Delivered the Related Job navigation child under the active UI/UX program and
standing autonomous goal. The recommendation document remains the additive goal
reference; security changes remain excluded. Baseline e2a89ab0, work 64990158.

- Related cards now open current public details in one keyed dialog, support
  multiple hops and Back/current rereads, preserve Browser scope/mode/page/drafts/
  route/export, and abort/clear obsolete reads before each navigation.
- Added actionable target and recommendation-only error recovery. Current detail
  and recommendation reads retry together; deadlines/capability/late responses
  stay owned. Native names, editing focus/exit, non-stealing returned focus and
  removed/replaced/loading opener fallback retain a usable keyboard workflow.
- Extended existing component tests and Source AI canary/browser, using guarded
  own PostgreSQL, UUID Redis, real enrichment/embedding workers and an offline
  COPY of the existing cache. Only external extraction is controlled. Real
  public Manual create/PATCH, target removal/404, saved AI/similarity and actual
  returned detail are covered at desktop/narrow widths.
- Causal action/focus/delayed-focus regressions failed before corresponding fixes.
  Independent Standards found recommendation-only missing retry; both 503 and
  deadline regressions failed then passed with the fix. A fresh reviewer confirmed
  0 final findings; Spec review had 0. Root owns changes and final verification.
- Updated executable contracts and the parent coverage/delivery/candidate matrix.
  Only frontend restarted, source hashes/served code/health verified, eleven
  other owners unchanged. Test resources drained and removed; shared jobsdb OID
  16384 and running model services/caches preserved.

Validation: frontend347/37 files (10.61s), backend760 passed/6 skipped (112.37s),
real PG/Redis/offline-model/public-API/browser3 (19.1s), directly loaded UI/real
canary navigation2 (4.7s), existing shared-backend live page reads2 (13.7s),
lint/build3.33s/Ruff/whitespace/context and independent review passed. The initial
loaded test proxy captured /src/api modules; corrected the API URL boundary in
that test only, then both loaded tests passed. Both canaries exit0 after zero
unpublished/pending/lag; DB connections0, both owned DBs absent, UUID keys0,
canary and own cache copy removed. Evidence in the archived child verification.

This child is complete and archived. Issue99 remains OPEN pending explicit user
manual-QA verdict. The UI/UX parent is planning/unfinished, broad goal ACTIVE;
ten unrelated task metadata files are unchanged. Next root audit candidates:
Dashboard Manual readiness and displayed-vs-returned Skill count semantics,
Company terminal failure feedback, and remaining recommendation coverage. Treat
scout observations as candidates and verify the intended populations/current
contracts before selecting another task; do not reopen stale findings.


### Git Commits

| Hash | Message |
|------|---------|
| `64990158` | feat(jobs): navigate Related details with recoverable reads and keyboard focus |

### Testing

- Frontend: 347 passed / 37 files; backend: 760 passed, 6 skipped.
- Real PostgreSQL/Redis/offline-model/API/browser: 3 passed at desktop/narrow.
- Loaded frontend with actual canary API: 2 passed; shared-backend live pages: 2 passed.
- Lint, build, Ruff, whitespace, task context and independent reviews passed.
- Eleven other runtime owners unchanged; owned resources drained/removed; shared jobsdb retained.

### Status

[OK] **Related Job child completed and archived**. UI/UX parent unfinished;
broad autonomous goal remains **ACTIVE**. Issue #99 awaits explicit user manual QA.

### Next Steps

- Continue the UI/UX program coverage audit against current contracts.
- Validate Dashboard Manual readiness and displayed/returned Skill semantics before selecting a change.
- Audit Company terminal failure feedback and remaining detail/accessibility proposals.
- Preserve ten unrelated tasks and the existing security exclusion.


## Session 87: Dashboard Manual readiness and revised UI UX goal

**Date**: 2026-10-07
**Task**: Dashboard Manual readiness and revised UI UX goal
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Delivered Manual readiness/repair navigation, updated 851-line recommendations and Section 19 goal coverage, full quality/real browser/runtime/owned cleanup; parent goal remains active.

### Main Changes

Completed the Dashboard Manual readiness child under the active UI/UX goal.
Root owns scope, implementation, independent-review disposition and final checks.
User updated the recommendation document during work; root reread all 851 lines,
synchronized the tracked parent source hash/version boundary/coverage1–19, and
prioritized Browser sections 2/19 clarity/prototype audit. The source remains user-owned
and ignored by docs/*; no force-add/overwrite. Security exclusion persists.

Delivered actual independently loaded Manual pending/needs-description metrics,
loading/unavailable/stale/zero feedback and isolated retry/timestamp even stats
fails; honest all-Manual repair entry; one normalized supported source contract
across URL, UI submit, session, combined Skills and CSV export. Updated Section 1.1 pending
copy distinguishes candidates from scheduled work and explicitly directs preview.
No new production backend/schema/query, automatic AI or Manual replay behavior.

Causal red/green at Dashboard region, source hash, Browser route/session precedence
and updated pending copy. Final frontend 355/37 passed10.24s; official backend
pytest tests -q: 761 passed/6 skipped in 103.58s; actual PG HTTP/snapshot: 21 passed in 40.14s. Lint/Ruff/
whitespace/context pass; build 2.38s. Original fresh Standards 0/Spec 0 and fresh
revision alignment Standards 0/Spec 0; root performed final validation.

Existing real PG/Redis/EnrichmentWorker canary: 3 passed in 31.4s: original generation
race/retry plus blank description -> Dashboard -> Manual-only browse/reload/CSV
-> keyboard edit/save/close -> new counts -> explicit AI run -> current saved
summary/Skills/hashes at1366/760. Source excluded, reads preserve input/events,
no run POST before explicit action, save alone leaves AI timestamp null.
Only external extraction controlled; ordinary HTTP/persistence/worker are real.

Only frontend restarted. Six host/container hashes and served readiness/pending
copy match; frontend/API healthy, eleven other owner IDs/images/start times
unchanged. Loaded frontend3000 fresh real canary repair: 2 passed in 12.6s (only API
paths forwarded); shared backend live page reads: 2 passed in 14.3s with no interception/
writes. Actual-data laptop checks 1366x768/1440x900 show accessible repair action,
settled metrics/no overflow and Browser initial row above fold. No blanket WCAG
or unmeasured usage/performance improvement claimed.

Three canary incarnations drained with 0 unpublished and all existing consumer groups
pending/lag 0. Graceful exit 0; own canary removed; own contract/browser databases
absent with 0 prior connections; exact UUID/lifecycle keys 0; own offline cache
copy removed. Shared jobsdb OID 16384 and model caches retained.

Child archived, issue 100 OPEN awaiting explicit user manual QA. Parent planning/
broad goal active, ten unrelated tasks unchanged. Next: evidence/prototype of
Browser sections 2/19 action hierarchy, applied/export scope and supported mode/preset
clarity; continue residual outcome/edit-exit/Settings/export/accessibility audits.


### Git Commits

| Hash | Message |
|------|---------|
| `a3325405` | (see git log) |

### Testing

- Frontend: 355 passed / 37 files; backend: 761 passed, 6 skipped.
- Real PostgreSQL HTTP/snapshot: 21 passed; real worker/API/browser: 3 passed.
- Loaded Manual repair: 2 passed; live shared-backend reads: 2 passed.
- Actual-data laptop geometry: 1366x768 / 1440x900 passed.
- ESLint, Ruff, build, whitespace/context and independent Standards/Spec reviews passed.
- Eleven runtime owners preserved; exact owned resources drained/removed.

### Status

[OK] **Dashboard Manual child completed and archived**. UI/UX program remains
unfinished; broad autonomous goal is **ACTIVE**. Issue #100 remains open pending
explicit user manual QA. Ten unrelated tasks preserved.

### Next Steps

- Continue revised Browser sections 2/19 evidence and prototype work before selecting broad UI changes.
- Preserve layered search, Description-only text, three retrieval modes and committed export scope.
- Audit remaining outcome feedback, dirty edit exits, Settings readiness, export and accessibility candidates.
- Keep source revision tracking current and the standing security exclusion in force.


## Session 88: Browser clarity and responsive results under revised UI UX goal

**Date**: 2026-10-07
**Task**: Browser clarity and responsive results under revised UI UX goal
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Delivered Browser search/draft clarity, responsive filters, capability recovery, actual PG/model/browser and loaded frontend verification; broad goal remains active.

### Main Changes

Completed Browser clarity child under the revised UI/UX autonomous goal. Root
owns design, implementation, review dispositions and final checks. Parent tracks
851-line source SHA256f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20
and Sections1–19, with security excluded and broad goal ACTIVE. User source stays
ignored/unmodified. Ten unrelated tasks preserved.

Three actual-data same-route prototypes captured on separate local branch at
f04be908; root chose compact editor/explicit Filters disclosure/full-width results.
New search replaces, Narrow intersects, Apply edits existing layer; Enter agrees,
reset filters preserves text, discard resets draft mode without query. Mode-only
changes are unapplied; results/export use committed scope/mode. Keyboard filter
retention/edit focus and collapsed range/facet recovery remain reachable.

Independent Standards0; original Spec found missing mode explanation. Focused
revision found draft-mode loss and wrong URL recovery; root fixed both and fresh
focused review confirms0. Availability is a cancellable8-second independent read;
failed/unavailable checks preserve chosen draft and results, block unverified
apply/Enter and explain actual missing URL/deployment configuration. No health
probe or provider-settings recovery claim; no production backend/schema change.

Final frontend361/37 files13.51s; Browser53; official backend pytest tests -q in
backend-api761+6 skipped181.27s; guarded PG HTTP21 in22.06s. Lint/build3.17s/
Ruff/whitespace/context pass. Actual PG/Redis/offline-model/worker/API browser5:
new criteria2 plus collection-shrink2/repair1. New1366/760 checks Description-only,
dates/experience, layered refine/edit/remove/clear/reload, all three modes and
Unicode/quoted CSV/committed export despite pending draft/mode. Final controlled
HTTP timeout/race/export/geometry11 passed15.4s; earlier failed fixture assumptions
are explicitly not passing evidence. Owned test DB recycled only after drain.

Only frontend restarted; five host/container hashes and served Browser copy match,
frontend/API healthy; eleven other owner IDs/images/start times unchanged. Loaded
frontend3000 + actual isolated API: criteria/modes/CSV2 passed10.4s, Manual intake/
browse/CSV/edit/Description refresh/reload/ranked1 passed4.1s. Root visual and shared
read actual-data geometry: desktop1366/1440 first-card497.6 vs521.3 baseline;
760 first-card584.8 vs1828.2;320 first-card883.5 and no document overflow. Initial,
expanded and collapsed-invalid reflow all widths pass, no page errors. No user
study, blanket WCAG or unmeasured engagement/performance claims.

Two canary incarnations drained0 unpublished and all existing groups pending/lag0;
graceful exit0; owned canary removed; both own *_test databases absent with0 prior
connections; exact UUID/lifecycle keys0; offline cache copy removed. Shared jobsdb
OID16384/model caches retained. Task-owned ports5187/5188 stopped and temporary
prototype worktree removed; captured branch retained. Runtime/cleanup/geometry
JSON and review/verification retained in archived task.

Local work923e27d8, child archive then session record; issue101 remains OPEN for
explicit user manual QA. Parent planning/broad goal ACTIVE. Next audit oversized
export recovery/copy: actual initial22772 scope exceeds10000 cap; then residual
Company outcomes, dirty Manual exits, Settings readiness/provenance/accessibility.


### Git Commits

| Hash | Message |
|------|---------|
| `923e27d8` | (see git log) |

### Testing

- Frontend: 361 passed / 37 files; focused Browser: 53 passed.
- Official backend: 761 passed, 6 skipped; actual PostgreSQL HTTP: 21 passed.
- Actual collected PG/Redis/model/API/browser: 5 passed.
- Loaded frontend + real isolated API: criteria/modes/CSV 2 and Manual workflow 1 passed.
- Controlled HTTP timeout/race/export/geometry: 11 passed.
- Actual-data geometry: 1366x768 / 1440x900 / 760x900 / 320x900, no overflow/errors.
- ESLint, Ruff, build, whitespace/context and final independent review passed.
- Eleven runtime owners preserved; exact owned resources drained/removed.

### Status

[OK] **Browser clarity child completed and archived**. UI/UX parent remains
planning; broad autonomous goal is **ACTIVE**. Issue #101 is OPEN pending explicit
user manual QA. Ten unrelated tasks preserved.

### Next Steps

- Audit oversized export recovery/copy against the current 10,000-row cap.
- Continue Company outcome, dirty Manual exits, Settings readiness/provenance and accessibility evidence.
- Preserve Description-only layered search, three modes and committed export ownership.
- Keep recommendation revision tracking current and security implementation excluded.


## Session 89: Actionable CSV export under revised UI UX goal

**Date**: 2026-10-07
**Task**: Actionable CSV export under revised UI UX goal
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Deliver server-owned CSV cap, actionable narrowing and actual prepared count with full-flow verification and isolated rollout/cleanup.

### Main Changes

Recommendation2.5 delivered under the active autonomous UI/UX goal. The updated
851-line source remains accepted at SHA256f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20;
parent coverage/execution tracking updated without editing the ignored user doc.

Actual baseline22,772 scope allowed a doomed export click with no upfront cap or
recovery. Search now carries one server-owned10,000 cap; materialized rows are
rechecked after the initial count. Internal/public retrieval preserve CSV body,
actual count and structured limit details. Browser blocks known oversize, opens
and focuses an enabled filter without applying/discarding draft, keeps rejection
through failed search and reevaluates on successful read. Preparing status is
indeterminate; CSV prepared/download requested reports actual serialized count
or no count when metadata is missing/invalid/unsafe. Zero remains valid. Filename,
Unicode/CSV quoting/newlines, every-page scope and ranked bounds are retained.

Final frontend369/37 files, Browser60/client22; official backend full770+6skip
in103.81s before the later test-only zero-count case; final real PG/export and
transport31 in23.15s and paired actual product contracts17. Actual isolated
PG/Redis/model/API/browser2 and loaded frontend/actual canary2 verify10000/10001,
growth rejection, narrowing, all-page actual31 vs list30 and real ranked exports.
Large cohorts are direct read fixtures; representative rows use real production
intake/outbox/worker. Controlled HTTP regression browser16 covers timeout/retry,
late cancellation/scope, navigation, geometry and usability. Loaded read-only
shared CSV3 modes4639/1000/1000 and direct different-origin browser calls expose
and read the actual count through the shipped client/preflight/CORS. Root source
review plus independent implementation0 and spec/test coverage gaps fixed; fresh
revision review confirms no remaining source-design finding, not test execution.

ESLint/Vite build/scoped Ruff/whitespace/context pass. Unscoped Ruff148 diagnostics
in22 baseline-identical files remain documented. Existing deprecation warnings
remain. No latency/engagement/WCAG/disk-save/snapshot claims. Initial authoring
corrected existing filename, focus during busy facets and full error text. CORS
checks account for dev proxy and JSON Content-Type. Stalled temporary runner was
closed with only its owned child tree and replaced by bounded persisted tests.

Only backend-api/retrieval-api/frontend-ui updated; retrieval rebuilt/replaced
with--no-deps and existing cache restored from a task copy. All3 healthy,16 source
hashes and served copy match;9 other owner IDs/images/start times retained. Actual
initial-data first card y642.95/642.95/752.53 at1366×768/1440×900/760×900 while
facets refresh;320 initial/expanded/invalid no overflow, no first-fold320 claim.
Root visually inspected760. Two drains0 unpublished/pending/lag; gracefulcanary
exit0;2 own*_test DBs dropped after0 connections; exactUUID/lifecycle keys0;
canary/cache/transfer copies and temporary runner removed. SharedjobsdbOID16384
preserved. Cleanup helper output-path error corrected with post-removal recheck.

Local work3182bcc4 followed by child archive and session record. Issue102 stays
OPEN pending explicit user manual QA. Parent planning/broad goalACTIVE,10 unrelated
tasks retained; next audit Company outcomes, dirty Manual exits, Settings
readiness/provenance/accessibility with evidence and security exclusion retained.


### Git Commits

| Hash | Message |
|------|---------|
| `3182bcc4` | (see git log) |

### Testing

- Frontend final: 369 passed / 37 files; Browser 60 and client 22.
- Official backend full: 770 passed, 6 skipped; subsequent changed export tests: 31 passed; paired actual PG product contracts: 17 passed.
- Actual isolated PG/Redis/model/API/browser: 2 passed; loaded frontend with actual canary: 2 passed.
- Loaded shared read-only exports and true cross-origin client metadata: 3 passed, CSV 4639/1000/1000 rows.
- Controlled browser regression/geometry/usability: 16 passed.
- ESLint, Vite build, changed-file Ruff, whitespace/context and independent revision source review passed; unscoped Ruff 148 baseline diagnostics documented.
- Three affected owners healthy; nine other owners retained; exact owned DB/stream/cache/runner resources removed.

### Status

[OK] **CSV export feedback child completed and archived**. UI/UX parent remains
planning; broad autonomous goal is **ACTIVE**. Issue #102 is OPEN pending explicit
user manual QA. Ten unrelated tasks preserved.

### Next Steps

- Audit Company outcome styling, dirty Manual exits, Settings readiness, detail provenance and accessibility against actual user flows.
- Preserve actual CSV count, layered Description-only search, three modes and committed export ownership.
- Keep recommendation revision tracking current and security implementation excluded.


## Session 90: Protect unsaved Manual Job input and preserve save recovery

**Date**: 2026-10-07
**Task**: Protect unsaved Manual Job input and preserve save recovery
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Verified all Manual unsent exits and actual recovery/read outcomes; frontend384/backend771+6skip, actual recovery1/unsent2/loaded2/shared1; only frontend restarted, owned cleanup, broader UI UX goal remains active.

### Main Changes

Delivered recommendation3.5/7.1/7.4 from the accepted851-line UI/UX revision
(SHA256 f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20).
Loaded baseline lost an unsent Chinese Add Job title on Dashboard/return.

Implemented Manual input snapshots and native discard protection for Cancel,
edit toggle, Escape, backdrop/close, Sidebar/hash/Back and refresh. Refusal keeps
fields/editor/URL, reverted or untouched input exits directly. Submitted unknown
commands retain the same payload/key and explicit retry; acknowledged saves mark
clean before owner callbacks. No production API/database/storage changes.

Verification: focused67; full frontend384/39, final App2, lint/build; official
backend771+6 skipped in backend-api against an owned test DB; changed harness
Ruff passed. Actual PG/Redis/offline-model response-loss create/edit/approved
replay1 passed with stable counts/events. Final actual unsent desktop/narrow2
and loaded UI2 passed, including native Back acceptance once/Forward, declined
Back/hash/refresh, all detail exits, long multilingual input, focus/Tab, current
embedding/retrieval/CSV and preserved unapplied Browser text. Shared-backend
fresh-browser check1 retained input/URL with zero Manual saves.

Independent read-only review found no implementation defect; an accepted Back/
Forward evidence gap was concretely covered. Root handled test-runner hangs from
native navigation waits and confirmation ordering; final bounded runs passed.
Only owned hung runner/four captured descendants were forcibly stopped; no
shared owner was killed. Detailed verification records skipped/interrupted probes.

Only frontend-ui restarted with --no-deps: healthy, four hashes match; eleven
other owner IDs/images/start times retained. Three drains have zero unpublished/
pending/lag. Canary exited0, both owned test DBs dropped at zero connections,
exact UUID keys remaining0, offline cache copy removed; shared jobsdbOID16384
preserved. Ten unrelated tasks untouched.

Implementation365382e4, archived child10-07-manual-job-unsaved-exit.
Issue103 OPEN pending explicit user manual QA. GitHub sync returned transport
errors; read-after-write confirms one matching archive comment, without duplicates. Parent records seven selected
local deliveries and remains planning; autonomous goal ACTIVE/unbounded.
Remaining priorities: Company outcome styling, Settings readiness, detail
provenance and accessibility, chosen from actual user-flow evidence. Security
excluded. Ordinary drafts are not autosaved; native prompts are platform-dependent
and cancelled Back replaces its visited history entry.


### Git Commits

| Hash | Message |
|------|---------|
| `365382e4` | (see git log) |

### Testing

- Frontend384/39; focused67 and final App2; lint/build and changed Ruff passed.
- Backend771 passed/6 skipped; actual PG/Redis/model recovery1 and exits2.
- Loaded1366/760 browser2, shared no-mutation check1; runtime/owned cleanup verified.

### Status

[OK] **Manual unsaved-exit child completed and archived**. Issue103 OPEN pending
explicit manual QA. UI/UX parent planning; broad autonomous goal ACTIVE.

### Next Steps

- Continue Company outcome styling, Settings readiness, provenance and accessibility audits.
- Preserve existing Manual recovery and search/export contracts; security remains excluded.


## Session 91: Company outcomes and read recovery

**Date**: 2026-10-07
**Task**: Company outcomes and read recovery
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Truthful Company execution feedback and GET recovery; frontend393/backend771, real PG and actual/loaded browser verified; UI UX goal remains active.

### Main Changes

Delivered updated UI/UX Sections4.1/15.1 as Company outcome/read-recovery feedback. Initial and polled terminal runs now use one persistent success/warning/danger panel, unknown stays neutral, and action/read errors are separate. Explicit GET refresh retains same-run item results, clears old run membership on accepted retry and rejects late old errors. Saved descriptions remain visible during running/failed replacement, with separate failure explanation.

Evidence: original 7 new tests failed; final focused43 and frontend393/40, lint/build, isolated real PostgreSQL Company lifecycle23, official backend771+6 skipped, actual production-service/browser3 and loaded-owner read recovery1 passed. Partial run persisted2success/1failure; controlled delivery failures recovered with zeroPOST and exact run/item/Company snapshot equality at1366/760. No live provider call. Runtime four source hashes/served module/health match; only frontend restarted and11 other owners retained. Shared Company list/current GETs read only. Owned canary3companies/4runs/7items/7extractions, active0, graceful exit0, two guarded DBs dropped with0connections, no model-copy, read-only scans0test streams and cleanup0Redis deletes. A fresh independent final review spawn failed at thread limit; root final review/fixes are recorded without claiming independent signoff.

Archived only the current Company child; issue106 stays open pending user manual QA. Updated parent program to eight selected deliveries/seven completed linked children. Accepted851-line source hash unchanged. Broad autonomous goal and UI/UX parent remain active/unfinished; next audit Settings readiness, detail provenance and accessibility from reproducible workflow evidence. Security excluded; ten unrelated tasks retained. Local work commit db28d840; no push.


### Git Commits

| Hash | Message |
|------|---------|
| `db28d840` | (see git log) |

### Testing

- Frontend393/40 and focused Company43; ESLint/build/Ruff passed.
- Backend official771 passed/6 skipped; actual PostgreSQL Company lifecycle23 passed.
- Actual production-service/browser3 and loaded frontend read recovery1 passed at1366/760; zero refreshPOST and unchanged persisted snapshots.
- Only frontend restarted/11 owners retained; served source hashes/health match. Canary exit0 and owned database/stream cleanup verified.

### Status

[OK] **Company child completed; manual QA pending. UI/UX parent and autonomous goal remain active and unfinished.**

### Next Steps

- Audit Settings readiness, detail provenance and accessibility using actual workflow evidence.
- Keep issue106 open until explicit user manual QA; preserve ten unrelated tasks.
- Continue the accepted updated UI/UX input within the autonomous goal; security remains excluded.


## Session 92: Settings saved readiness and draft test recovery

**Date**: 2026-10-08
**Task**: Settings saved readiness and draft test recovery
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Updated UI UX goal records Settings delivery: independent saved/draft/test readiness, GET recovery and correct probe times; frontend406/backend778 and actual PG/loaded browser verified.

### Main Changes

Delivered revised UI/UX15.2 as independent saved provider/readiness, recorded test status and local draft/result applicability for Jobs/Companies. All probe outcomes reread authoritative metadata; GET-only refresh preserves every draft/credential, Company Web Search stays separate, and missing/stale/unconfirmed views remain truthful. Bound read/save/probe ownership without automatic mutation retry; cancel on unmount. Actual narrow inspection found and corrected timezone-free UTC probe rendering, with explicit-offset behavior preserved.

Evidence: original6 regressions red, timestamp regression red; final Settings35/frontend406/41, ESLint/build/Ruff, official backend778+6 skipped and dedicated actual PostgreSQL7 passed. Actual final loaded frontend/production API/PG browser2 at1366/760 verified edit/test/save, failed probe execution blocking/retest, Company search warning, genuine executed probe with lost reply, GET503 recovery, no refresh mutations, unchanged snapshots/call lists, draft/secret retention, focus and reload. Existing controlled Settings navigation/pacing/return3 passed at1366/1440/760. Final read-only profile panels1366/760/320 showed no page/region overflow, no writes/probes and correct Hong Kong timestamps. An intermediate full-suite test attempted focus before controls re-enabled; root synchronized the test to the actual action lifecycle, final complete suite green. No live provider calls or usage/active-run snapshot guarantees.

Only frontend restarted,11 other compose owners preserved exactly; final source hashes/served module and health match. First owned verification cycle20 deterministic canary model probes, final fresh cycle10; both ordinary profiles ready/search unsupported. Each cycle removed its canary after exit0, dropped exactly two guarded owned DBs with0connections, preserved jobsdb OID16384; no model copy/Redis cleanup deletion and read-only scans0test streams. Cleanup/runtime/geometry JSON and verification are archived with the child. Independent final review unavailable at thread limit; root reviewed exact changes, tests, contracts and loaded screenshots without claiming independent signoff.

User-updated851-line recommendation SHA f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20 rechecked unchanged; Sections1–18 plus appended19 are accepted and reconciled with actual contracts/unmeasured targets. Parent records9 selected deliveries/8 completed linked children, remains planning/unfinished. Child only archived; issue108 OPEN pending explicit user manual QA. Work commit18b1f6ea, archive203763d0, parent37775e08; no push. Broad autonomous goal ACTIVE, security excluded, ten unrelated tasks preserved. Next audit detail provenance/accessibility and valid efficiency workflows from actual evidence.


### Git Commits

| Hash | Message |
|------|---------|
| `18b1f6ea` | (see git log) |
| `203763d0` | (see git log) |
| `37775e08` | (see git log) |

### Testing

- Settings35 and complete frontend406/41; ESLint/build and targeted backend Ruff passed.
- Official backend778 passed/6 skipped; dedicated actual PostgreSQL Settings7 passed.
- Final loaded production API/PG browser2 at1366/760, existing controlled browser3, and6 read-only panels at1366/760/320 passed with no overflow/refresh mutation.
- UTC timestamp red/green and actual non-UTC browser persisted-time check passed; source/served UI/health matched,11 other owners retained and owned cleanup verified.

### Status

[OK] **Settings child completed and archived; manual QA pending. UI/UX parent and autonomous goal remain active and unfinished.**

### Next Steps

- Audit detail provenance, accessibility and valid efficiency workflows using actual evidence.
- Keep issue108 open until explicit user manual QA; preserve ten unrelated tasks.
- Continue the accepted updated UI/UX input and Section19 contract/measurement reconciliation; security remains excluded.


## Session 93: Job Detail evidence and Manual field ownership

**Date**: 2026-10-08
**Task**: Job Detail evidence and Manual field ownership
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Updated UI UX goal: posting-first detail evidence, honest field recovery and preserved Manual types/salary; frontend420/backend782 and actual PG/loaded browser verified.

### Main Changes

Delivered revised UI/UX3.1–3.3/7/11: saved posting/Manual facts and Description now precede governed Skills/AI/shared Company content. Named native section jumps move focus without reads/routes; bounded explicit current refresh preserves hop path/Browser draft and stays disabled while editing. Empty governed Skills no longer claim no technical extraction; unavailable Source/Skills states remain distinct, candidates hidden and stale saved outputs retained. Missing Description/salary/location have concrete field copy.

Actual owned PostgreSQL/public Manual POST reproduced persisted types being overwritten by the unavailable Source detail payload. Production composition now preserves Manual-owned Employment Types across create/GET/PATCH, with no fake Source projection. Manual Source classification/labels are explicitly not applicable. Structured salary preserves numeric zero, actual currency and one-sided/equal bounds without fabricated periods; genuine Source salary text/units remain exact. Browser/Related/Manual experience field ownership is recorded as the next audit, not claimed complete.

Causal original component10+Manual1 and actual PG1 failures; final complete frontend420/42 (evidence14), ESLint/build/Ruff/diff checks, official backend782+6skip and dedicated real PostgreSQL4 passed. Actual API/PG browser2 and final loaded browser2 at1366/760 plus320px long multilingual reflow passed. Exact sixteen-table rows remain unchanged across pure jumps/GET refresh/Related reads; actual Manual PATCH preserves types/zero/currency, Description, Back focus and unapplied Browser draft. Controlled GET503/retry and explicit owned Source projection recovery distinguish failure from available empty. Initial browser selector used the wrong existing Related accessible name; corrected test and terminated only its owned run/dev server. Root inspected exact implementation/specs and 320px screenshot; independent scout unavailable at thread limit, no independent signoff claimed.

Only backend-api/frontend-ui restarted with --no-deps; ten other compose IDs/images/start times preserved. Three source hashes, served controls and health matched. Owned canary exit0/removed and exactly two guarded DBs dropped with0connections; shared jobsdb OID16384 retained. Final owned browser5Jobs/2Companies/1 internal candidate/3snapshots/11receipts/11outbox; no provider/model/Redis worker or publishing, no externally drained claim. No cache copy/Redis cleanup delete; zero test streams after fixture cleanup. Runtime/cleanup JSON and verification archived with child.

Accepted851-line updated recommendation SHA f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20 rechecked unchanged, including Section19 reconciliation. Parent records10 local deliveries/9 completed linked children and remains planning/unfinished. Only current child archived; issue109 OPEN with one updated evidence comment6043019025, awaiting explicit manual QA. Work344bbd74, archive3f9bb419, parent277581e7; no push. Broad autonomous goal ACTIVE; security excluded; ten unrelated tasks preserved. Next Manual Browser/Related/experience ownership, accessibility and validated efficiency workflows.


### Git Commits

| Hash | Message |
|------|---------|
| `344bbd74` | (see git log) |
| `277581e7` | (see git log) |

### Testing

- Complete frontend420/42 (evidence14), ESLint/build and targeted backend Ruff passed.
- Official backend782 passed/6 skipped; dedicated actual PostgreSQL4 passed.
- Actual API/PG browser2 and final loaded browser2 at1366/760 plus320px reflow passed.
- Exact16-table read-only snapshots, Manual save/Back/draft and GET503 retry passed.
- Loaded source/health, ten retained owners and exact owned cleanup verified.

### Status

[OK] **Job Detail child completed and archived; manual QA pending. UI/UX parent and autonomous goal remain active and unfinished.**

### Next Steps

- Audit Manual Browser/Related/experience field ownership, accessibility and validated efficiency flows.
- Keep issue109 open until explicit user manual QA; preserve ten unrelated tasks.
- Continue accepted updated UI/UX recommendations and Section19 reconciliation; security excluded.


## Session 94: Manual product fields across Browser and Related Jobs

**Date**: 2026-10-08
**Task**: Manual product fields across Browser and Related Jobs
**Branch**: `codex/offertoday-it-coverage-20260702`

### Summary

Preserved Manual types/origin, numeric salary and pending experience; frontend425/backend786 and actual PG/loaded browser verified, export GET405 audit pending.

### Main Changes

Delivered revised UI/UX3/11/19 Manual field consistency: both Related paths expose real target origin/types without pretending Manual has Source projections; schema still rejects Source conflicts. Browser/search include structured salary and reuse detail formatter preserving zero/currency/genuine units. Pending Manual experience is entered facts before AI; numeric bounds override not_specified while existing AI operator protections remain. No DB schema/security work or new provenance/cost system.

Causal public PG3 failures, pending experience/numeric-level2 and corrected Related label2 red regressions. Final frontend425/42 (evidence17/Browser61/experience8), lint/build/Ruff/diff; official backend786+6skip and final actual PG7 pass. Initial full assertions retained numeric experience despite empty-state intent and expected old recommendation fields; updated fixtures/expected metadata. Original Related mock timing corrected before causal old-guard verification. Actual API/PG browser2 and final loaded2 at1366/760 plus320 multilingual reflow pass: both recommendation types, actual pay0–10000->0–20000/experience0–2->1–3 edit, filter/CSV/reload, draft/Back/focus, GET503 recovery and exact16-table read snapshots. Fixed vector fixtures exercise actual pgvector metadata only, no model/quality claim; owned reset restores only controlled vectors, real save invalidates changed embeddings.

Loaded verification caught old worker image code after restart; retrieval/recommendation rebuilt/recreated --no-deps, backend/frontend restarted. Final20 source hashes/four health checks match, eight other owners retained. Shared read-only public lexical salary fields and five similarity targets with explicit real origins verified. Final canary exit0 and two guarded DBs dropped with0connections; jobsdb OID16384 preserved/no provider/model/Redis worker/cache copies/Redis cleanup deletes/test streams. First owned browser cycle separately exited0/recreated only its DB with0connections after fixture/selector correction. Final5Jobs/2Companies/1candidate/3snapshots/9receipts/11unpublished outbox/1fixture vector, no external-drain claim. Root review/screenshot; scout thread limit, no independent signoff.

Correct CSV downloaded, extra canary GET search/export405 observed: recorded for actual request-initiator investigation, not claimed fixed/live defect. Final staged check found salary formatter blank EOF; corrected in61e32257 and reran clean diff/loaded hashes. Main workce71c31c, archive8eb83ecd, parentddb2a207; no push. Accepted851-line source SHA f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20 unchanged. Parent eleven local deliveries/ten completed linked children, planning/unfinished; only child archived, issue110 OPEN with one evidence comment6043542464 for manual QA. Broad goal ACTIVE/security excluded/ten unrelated tasks preserved. Next extra export GET405 investigation, accessibility and validated efficiency workflows.


### Git Commits

| Hash | Message |
|------|---------|
| `ce71c31c` | (see git log) |
| `61e32257` | (see git log) |
| `ddb2a207` | (see git log) |

### Testing

- Frontend425/42, ESLint/build, targeted Ruff and final diff/context checks pass.
- Official backend786 passed/6 skipped; actual PostgreSQL/public API7 pass.
- Actual browser2 and loaded browser2 at1366/760 plus320 reflow pass.
- Real edit/filter/CSV/reload, both Related paths and exact16-table reads verified.
- Four owners/20 loaded hashes/health, eight retained owners and owned cleanup pass.

### Status

[OK] **Manual field child completed and archived; manual QA pending. UI/UX parent and autonomous goal remain active and unfinished.**

### Next Steps

- Trace the extra canary export GET405 request, then accessibility/validated efficiency.
- Keep issue110 open until explicit manual QA; preserve ten unrelated tasks.
- Continue accepted UI/UX/Section19 reconciliation; security remains excluded.
