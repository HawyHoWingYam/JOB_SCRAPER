# UI and UX improvements within the active autonomous goal

## Goal extension and authority

On 2026-10-07 the user asked:

> /Users/karashawy/Documents/github/JOB_SCRAPER/docs/UI_UX_IMPROVEMENT_RECOMMENDATIONS.md 可以参考一下这个, 把这个加入到goal中

The active goal continues to authorize autonomous exploration, implementation and
thorough full-flow verification across the database, backend and frontend, with
root deciding priorities and without additional routine approval questions.
The recommendation document is now an explicit input to that goal. Read its full
2,867 lines before creating this program; use its user problems and proposals to
find, compare and deliver improvements against the current product contracts.

The goal API exposes status updates only and cannot amend an active objective's
text. This durable program records the additive instruction without falsely
completing or replacing the unfinished goal. The Company retry task continued as
the execution task while this program was created with `--no-start`. Its completed
verification supplies the first recorded delivery.

Source: `docs/UI_UX_IMPROVEMENT_RECOMMENDATIONS.md`, document date 2025-01-07,
footer version 2.0. Its old-state claims, illustrative fields, code snippets,
effort estimates and proposed roadmap require current evidence. They are design
inputs, not proof that a defect exists or a mandated implementation choice.
The user's existing exclusion of security changes remains in force.

## Delivery principles

1. Prioritize a user being able to understand, complete and recover an actual
   workflow: honest state, actionable errors, loading feedback, navigation,
   search, detail review and saved results.
2. Inspect current contracts and code, reproduce a gap at the existing public
   seam, then choose the smallest coherent frontend/backend/database change.
   Record evidence and a concrete acceptance condition for each selected task.
3. Preserve the domain distinction between raw Source evidence, governed skills,
   saved intelligence and current/stale execution state. Do not invent metrics,
   match quality, trends, costs or progress that the system cannot substantiate.
4. Keep existing advanced controls usable. Introduce components or dependencies
   only when a validated need justifies them; reuse the existing design system.
5. Verify meaningful behavior through component tests and actual PostgreSQL/API/
   browser flows as appropriate, including failure, recovery, narrow layouts,
   late requests and retained saved data. Run applicable quality gates.
6. Use owned `*_test` databases and scoped temporary resources; preserve shared
   jobsdb and unrelated tasks. Roll out only affected runtime owners, check
   loaded code and health, drain and remove owned resources, record local commits
   and session progress. Root owns edits and final checks; scouts are read-only.

## Recommendation coverage and initial disposition

`To audit` means the recommendation is accepted for investigation, not that its
old-state claim has been confirmed. Selected work must have a task with evidence.

| Reference | Proposals to evaluate | Initial disposition and evidence needed |
| --- | --- | --- |
| 1.1–1.3 Dashboard | Consolidate metrics, explain terminology, show freshness and independent refresh feedback | To audit current Dashboard contract, loading behavior and truthful metrics; compare before/after information hierarchy. |
| 2.1 Job Browser search | Clear layer actions, contextual help and layer indicators | To audit committed/draft search ownership and usability without hiding advanced controls. |
| 2.2–2.3 Retrieval and state | Explain retrieval choices; readable, accessible state names and badges | To audit current retrieval and freshness surfaces; preserve real mode semantics. |
| 2.4–2.5 Browser feedback | Loading/empty guidance and export progress/outcome | Delivered: out-of-range nonzero-total page recovery with loading/empty/CSV verification; details below. Audit remaining export feedback separately. |
| 3.1–3.5 Job Detail | Tabs/accordions, plain language, consistent empty states, related-job context/actions and prominent editing state | Delivered Related Job current-detail navigation, multihop Back, actionable recovery and Manual edit focus; remaining information architecture/copy to audit. |
| 4.1–4.3 Visual system | State colors, panel hierarchy, hover/pressed/focus behavior | Observed candidate: Company terminal failure summary uses the same green styling as success (`CompaniesPage.jsx:365`, `CompaniesPage.css:374-377`); audit status/message ownership before choosing the change. Audit remaining tokens/contrast; retain non-color cues. |
| 5.1–5.4 Guidance | Tooltips, notifications, skeletons and actionable recovery | Company retry, Job Browser page and Related detail/recommendation recovery delivered. Remaining shared/page behavior to audit. Persistent actionable errors must remain reviewable. |
| 6.1–6.5 Features | Quick filters, history, saved searches, comparison and bulk actions | Candidate features; evaluate committed scope serialization, duplicate execution, persisted selection and user value before selecting. |
| 7.1–7.3 Accessibility | Keyboard operation, names/live regions and focus return | Related navigation/edit/close focus and Browser refresh fallback delivered with component and actual desktop/narrow keyboard checks; remaining workflows to audit. Avoid conflicting global shortcuts. |
| 8, 18 Roadmaps | Sequencing and phased delivery | Use evidence-based order below; original durations are not commitments. Security items excluded. |
| 9 Metrics | Task completion/recovery/discovery/satisfaction and performance/accessibility targets | Aspirational targets; establish a reproducible baseline before claiming improvement or compliance. No fabricated usage statistics. |
| 10–11, Appendices A–B | Shared components, tokens and examples | Reuse current components first; evaluate proposed primitives when a selected flow needs them. Examples are not copy-ready current contracts. |
| 12 Testing | Dashboard, Browser, Detail and accessibility workflows | Incorporate relevant scenarios into each selected task's verification, with failure/recovery and narrow viewport evidence. |
| 13.1–13.2 API contracts | Actionable errors and consistent pagination consumption | Company retry 409 reason delivered. Browser page recovery delivered with public PG/API/browser evidence. Evaluate compatibility before any response-wide redesign. |
| 13.3–13.4 Operations | Long-running export/task feedback and API versioning | To audit actual operation ownership, deadlines and export size/latency. Choose background execution/versioning only when measured need and compatibility justify it. |
| 13.5 Rate limiting | Throttling/protection | Excluded by existing user security constraint; no implementation task. |
| 14.1–14.3 Database | Indexes, N+1 and aggregation efficiency | To audit real schema and queries; require query-count/EXPLAIN/latency evidence before index or query changes. Preserve filtered totals and soft-delete semantics. |
| 14.4 Caching | Metrics/reference-data caching and stale-data handling | To audit measured cost and freshness contracts; define invalidation and prove write/read consistency before adding cache state. |
| 14.5 Archival | Partitioning/retention of old data | Candidate only after scale/read-contract evidence; no destructive archival or deletion is authorized merely by this example. |
| 15.1 Companies | Sorting, search, live Job counts, selection and export | To audit/design. Current Company schema has no Job count/read collection; any selected count must exclude deleted Jobs and avoid N+1. Retry reliability is the current prerequisite. |
| 15.2 AI Settings | Guided setup/testing, active-run setting consequences and usage | To audit current profile/probe implementation first; doc's claim of no credential test is unverified. Explanations must match actual run configuration ownership; costs require real usage/pricing evidence. |
| 15.3 Crawl Tasks | Task comparison and templates | Candidate features; audit current workflow before expanding it. Existing task notes/spec report completed collection-shrink recovery; verify current coverage before reopening it. |
| 16.1–16.3 Architecture | Realtime updates, offline support and usage/monitoring | To audit polling/load, reconnect semantics, actual build paths and measurable needs. Do not replace polling or add tracking because an example exists. Offline UI must distinguish cached evidence from current server state. |
| 17 Security; 18 security hardening | Authentication, security validation and SQL/security audit | Excluded by existing user security constraint. |

## Initial execution order

1. Completed delivery `10-07-company-ai-retry-lifecycle`: reject a newly created retry when
   the current Company runtime cannot execute its persisted Web Search intent;
   show the actionable reason; discard the prior run's failed outcome when the
   retry ID changes; retain descriptions until successful replacement. This maps
   to recommendation 5.4/13.1/15.1. Verification: PG HTTP23/component34,
   backend759 passed/6 skipped, frontend319 passed, real PG/API/browser2,
   post-rollout live browser2, lint/build/Ruff, independent reviews and owned
   cleanup. See its archived task `verification.md`; this delivery does not
   complete the broader recommendation coverage audit.
2. Completed delivery `10-07-job-browser-page-recovery` revalidated the current
   contract at `c16a9612` and implemented Job Browser collection-shrink recovery.
   Scout evidence at baseline `c303313c`: backend `api/jobs.py:524` returns
   a truthful nonzero total for an empty out-of-range page; frontend
   `JobBrowser.jsx:312-320,885-890` commits that empty page and renders
   `No Jobs Found`. Existing lower query regression uses SQLite in
   `test_job_search_facets.py:583-589`; existing frontend pagination seam is
   `JobBrowser.test.jsx:480-508`. Acceptance: refetch the last valid page using
   the same applied scope/mode, preserve request ownership, and show real empty
   state only when total is zero. Root read the exact code; component red/green,
   public real-PG HTTP and desktop/narrow real-PG/API/browser checks now pass.
   Final verification: backend760 passed/6 skipped, frontend330 passed, focused
   component41/PG HTTP21, real PG/Redis/model/API/browser3, loaded-frontend live
   navigation2, lint/build/Ruff, independent Standards/Spec0 findings and owned
   cleanup. See the archived child verification for details; remaining coverage
   audits and selected UI/UX deliveries keep this program unfinished.
3. Completed delivery `10-07-related-job-detail-navigation`: Related cards open
   current details in one dialog, Back rereads each prior Job, errors support
   explicit retry, and keyboard focus remains usable through editing/closing
   and Browser refresh. Navigation preserves applied scope/mode/page, draft/hash
   and export intent without starting enrichment. Verification: detail38/
   Browser45, frontend347/37 files, backend760/6 skipped, real PG/Redis/offline
   model/API/browser3, loaded UI/real canary navigation2 plus live shared-backend
   page reads2, lint/build/Ruff, independent Spec0 and resolved Standards finding
   independently confirmed0. Only frontend restarted, eleven other owners
   retained, owned DB/UUID streams/cache copy drained/removed. See the archived
   child verification. This maps to recommendation 3.4/5.4/7/12/Phase4 and does
   not complete the remaining coverage audit.
4. Audit the highest-impact current UI gaps in independent, narrow read-only
   explorations: terminology/loading/error recovery, Detail information/focus,
   accessibility and Dashboard metrics, including the observed Company terminal
   failure color above. Root reads foundational design docs and
   chooses the resulting implementation tasks.
   Read-only Dashboard audit found candidates around Manual readiness visibility
   and displayed-vs-returned governed Skill counts. Existing AI-eligible backlog
   wording is qualified; root must verify the intended population before calling
   it a count defect. Root also decides whether unbucketed skills need display
   or a clearer count explanation. Keep these as candidates until selected with
   current contracts and a meaningful regression.
5. Evaluate feature and database/architecture proposals after current workflow
   reliability and usability gaps. Advance a proposal when its evidence and
   benefit justify the scope; record deferred/declined choices with reasons.

This order can change with verified impact or new user steering. It does not
erase the original autonomous goal or limit exploration to the document.

## Acceptance and ongoing tracking

- [x] Read the full recommendation document and record the user's additive goal
  instruction, source and standing constraints.
- [x] Cover every recommendation area with a disposition; avoid claiming that
  an unverified proposal is a defect or already complete.
- [x] Preserve Company task execution while adding this program, and preserve ten
  unrelated tasks.
- [ ] Update the coverage matrix with current file/test/query/browser evidence
  as audits converge; give each selected change a concrete task and acceptance.
- [ ] Deliver selected improvements with appropriate end-to-end verification,
  runtime loading/health checks, resource cleanup and recorded local commits.
- [ ] Keep completed, pending, deferred and excluded recommendations distinct;
  review residual priority candidates before closing this program.

The program and broad goal stay unfinished while required selected work or
coverage audits remain. A completed child task does not complete either one.
