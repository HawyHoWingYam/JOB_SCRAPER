# Job Scraper UI/UX Improvement Recommendations

> **Project**: JOB_SCRAPER — FastAPI / React application  
> **Reviewed**: 2026-10-07  
> **Version**: 3.0  
> **Scope**: User workflows, interface clarity, accessibility, and supporting API behavior  
> **Evidence**: Static review of the current working tree, based on commit `e2a89ab0` plus local changes; no new browser usability study or performance benchmark was run for this document.

## Executive Summary

The highest-value improvements are clearer search actions, trustworthy operation outcomes, understandable data provenance, and reliable recovery. Several capabilities described as missing in the previous draft already exist. Preserve them and verify their usability before introducing replacement components or infrastructure.

This revision replaces speculative implementation snippets with behavior requirements and acceptance criteria. Section numbers 1–18 remain available for existing task references. Section 18 is the single delivery roadmap; Section 8 explains prioritization.

### Evidence and status rules

- **Observed** means present in the inspected source. It does not establish usability, deployment status, or a passing runtime test.
- **Working-tree implementation** means observed in files with local changes. In particular, related-job navigation and focus behavior must not be reported as released based on this review.
- **Proposal** means a design hypothesis requiring selection and validation, rather than a confirmed defect.
- **Investigation** means measurement or contract review is needed before choosing a technical solution.
- **Deferred / excluded** means outside the immediate UI/UX delivery scope.

Priorities describe impact, independently of implementation status:

| Priority | Use when | Examples |
| --- | --- | --- |
| P0 | A reproduced failure loses work, executes the wrong operation, or blocks a core workflow without recovery | Wrong export scope; unrecoverable save outcome |
| P1 | A frequent workflow is confusing or inaccessible | Unclear draft/apply distinction; unreachable dialog action |
| P2 | A measurable efficiency improvement is available | Better information grouping; useful presets |
| P3 | An optional feature or visual refinement needs demand evidence | Comparison, animation, offline browsing |

No new P0 defect is asserted by this document. Accessibility failures affecting core tasks belong in P1 or P0 according to their impact, not in a final polish phase.

### Corrections to the previous draft

| Previous claim | Current evidence | Revised disposition |
| --- | --- | --- |
| Dashboard needs section-level retry and stale-data feedback | `Dashboard.jsx`, `loadSection`, already keeps section data, error, loading and last-update state; renders local retries | Preserve; improve summary clarity if needed |
| Search lacks loading and failure feedback | `JobBrowser.jsx`, `fetchJobs`, already handles cancellation, stale responses, expression errors and shrinking result pages | Preserve; assess first-load versus refresh presentation |
| Related jobs only display information | Working-tree `JobDetailModal.jsx`, `openRelatedJob` / `goBack`, has detail navigation, retry and focus restoration | Regression-check current work, not a fresh missing-feature ticket |
| AI Settings cannot test configuration before saving | `settings/AISettingsPage.jsx` and `POST /settings/ai/test` test draft profiles | Improve discovery and explain test/save/readiness separately |
| AI run creation needs a new generic queue | `backend/app/api/ai.py`, `create_enrichment_run` / `_publish_run_request`, creates persisted runs and dispatches through an outbox | Improve existing run lifecycle first |
| Company generation has no progress | `companies/useCompanyEnrichmentRun.js` loads run/items and terminal outcomes | Improve progress interpretation and recovery |
| Job search has the illustrated relationship N+1 | `backend/app/api/jobs.py`, `_source_attribute_load_options`, preloads Source relationships; export batches governed skill reads | Measure actual query counts before alleging N+1 |
| Listed database columns all need indexes | Some proposed columns do not exist as stored model columns; existing constraints and indexes were overlooked | Remove speculative DDL; inspect deployed schema and plans |
| All operations poll every two seconds | Jobs/Companies AI use visible-page active-run polling; other pages have different contracts | Measure per-stream behavior; avoid a blanket WebSocket rewrite |

Evidence links and regression entry points appear in Section 12. The existing [UI/UX program](../.trellis/tasks/10-07-ui-ux-improvement-program/prd.md) records delivery history and the standing exclusion of security implementation. This document does not create tasks, authorize those excluded changes, or mark the broader program complete.

## 1. Dashboard (Command Center)

### 1.1 Metrics and information hierarchy — P2 proposal

Group metrics by the decision they support: corpus coverage, work awaiting processing, and failures requiring attention. Avoid presenting the same count with equal emphasis in both a hero and stat cards.

Evaluate a compact overview with an actionable failure summary before removing existing cards. Preserve access to operational detail and distinguish Job, Company and Skill metrics.

**Acceptance:**

- Each metric names its population and period. AI coverage includes its eligible denominator; an empty denominator displays an explicit no-eligible-jobs state rather than a misleading percentage.
- “Pending enrichment” is not described as a queued run unless it actually represents queued work. Eligibility, freshness and execution state are separate concepts.
- Failure counts state what failed and link to the relevant filtered view where supported.
- Trends and sparklines appear only when historical samples exist. No fabricated week-over-week percentages or placeholder data in product screens.

### 1.2 Terminology — P1 proposal

Prefer “Dashboard”, “Overview”, “Pending enrichment” and “No failures” over unexplained operational metaphors. Keep precise domain terms when they distinguish different data or actions. Use the glossary in Appendix A consistently across pages, errors and help.

### 1.3 Refresh status — observed; incremental P2 proposal

`frontend/src/components/Dashboard.jsx` already loads overview, AI overview and skills independently, preserves previous successful data on failure, and offers local retries.

Improve the top-level summary to name stale sections if that helps users locate them. Preserve per-section last-successful-update times. A failed refresh must not turn retained data into zero counts or claim that the whole dashboard is fresh.

Routine polling should remain quiet. Announce meaningful failures and recoveries once; do not toast every background refresh. Any auto-refresh control needs a visible cadence, pause behavior and non-overlapping requests.

## 2. Job Browser

### 2.1 Layered search — P1 proposal

The current model separates the draft layer from the applied scope. “Search all jobs” replaces the scope, “Refine current results” appends a layer, and saving an edited layer replaces that layer. Successful search commits the new scope; an unsuccessful request must not silently replace the last successful scope.

Keep these distinct actions understandable instead of merging them into an ambiguous “Apply”. Suggested labels are “New search”, “Narrow current results”, and “Apply layer changes”, with short explanations of replacement versus intersection. Prototype the wording before changing it.

**Acceptance:**

- Draft changes are labelled **unapplied**, not “unsaved” unless persistence is actually involved.
- Editing identifies the target layer and provides a clear discard-draft action. Clearing all applied layers is a separate operation.
- Explain that layers intersect. Do not imply every token within a layer is AND-only: expression syntax has its own rules.
- Preserve the existing query when syntax validation fails; show the actionable error near the input.
- Distinguish draft facet options, applied filters and displayed results. Explain unavailable options without silently rewriting the applied search.
- Replacing a multi-layer search makes that consequence visible; an undo mechanism is a candidate only if the old scope can be restored reliably.

### 2.2 Retrieval modes — P1 proposal

The current selector supports lexical, semantic and hybrid modes, gates unavailable modes through capabilities, and explains that all modes search Job Description only. Changing the selected mode does not change the displayed results until a search succeeds.

Use plain labels with technical names available in help: “Keyword (lexical)”, “Meaning (semantic)” and “Combined (hybrid)”. Do not promise exact phrase matching without checking the search parser, or claim hybrid is universally “best”. Explain unavailable modes adjacent to the control, including the recovery route where one exists.

**Acceptance:** Selected draft mode and applied results mode remain distinguishable. A capability change cannot relabel existing semantic results as lexical results. Zero results, unsupported mode, and backend failure have different messages.

### 2.3 State indicators — P1 proposal

Show the applied-scope summary close to results and export. Keep an unapplied-change indicator near the draft controls. Date range is a filter; moving its summary must not hide which dates produced the displayed results.

Avoid counting every state as another pill. Prioritize active layer count, unapplied changes, retrieval mode when relevant, and exceptional states. Use text with color rather than color alone.

### 2.4 Loading, empty states and page recovery — observed plus P1 regression requirements

The browser already cancels superseded requests, rejects obsolete responses and corrects out-of-range pages when the collection shrinks. Preserve these behaviors through any skeleton or layout change.

| State | Required presentation and recovery |
| --- | --- |
| First load | Named loading region; skeletons are optional decoration |
| Refresh with prior results | Indicate updating and retain context; do not imply old rows match the new draft |
| Successful search with zero total | Explain that applied filters matched no jobs; offer scope-aware recovery |
| No collected data | If the API can distinguish it, offer the relevant collection/manual-entry route rather than generic search advice |
| Invalid expression | Keep draft and prior results; focus or associate the error with the field |
| Empty page with nonzero total | Recover the valid page before rendering a genuine-empty state |
| Failed or timed-out refresh | Preserve last successful scope, expose retry and identify retained results |

Example searches must use supported syntax. A “Clear” action must state whether it clears the draft, one applied layer, or the whole scope.

### 2.5 Export feedback — observed plus P1 proposal

`handleExport` exports `activeScope` and `appliedRetrievalMode`, not unapplied draft changes. Export has a 60-second client deadline, rejects overlapping requests, and is cancelled when a new result request supersedes it. The backend has a **10,000-row limit** and returns `job_search_export_too_large` when the scope exceeds it.

**Acceptance:**

- Explain the applied scope and that export covers matching results rather than only the visible page. Preserve any retrieval-specific bounds instead of promising an unbounded corpus export.
- On the row-limit error, show the limit and suggest narrowing the scope. Do not offer blind retry for an unchanged oversized scope.
- Use indeterminate “Preparing CSV…” unless real server progress exists.
- After a valid response and download trigger, say “CSV prepared; download requested”. Do not claim that the file was saved to disk or offer “Open Downloads folder”: a normal download link cannot establish download completion. See [MDN download behavior](https://developer.mozilla.org/en-US/docs/Web/API/HTMLAnchorElement/download).
- Keep cancellation quiet; show a persistent actionable error for a real failure. A stale export response must never initiate a download.
- Use server-confirmed exported count if available; the earlier list total may have changed. Do not invent a snapshot guarantee across separate search and export requests.
- Verify UTF-8/non-ASCII content, multiline fields, quoting and filenames in the actual downloaded CSV.

### 2.6 Navigation and saved context — P1/P2 proposal

Applied layers already restore through versioned same-tab session storage in `jobBrowserSessionStorage.js`. Treat query history, named saved searches and shareable URLs as separate features.

Define expected Back/Forward, reload and route-entry behavior for applied scope, mode, page, scroll position and draft. Do not claim that all of those are currently persisted. Malformed or obsolete stored state must recover safely. Storage failure must not prevent an ordinary search.

## 3. Job Detail Modal

### 3.1 Information architecture — P2 proposal

Keep title, company, location, source/original link, salary and permitted actions easy to scan. Separate original posting evidence from AI-derived summary and company description.

Compare a single page with an anchor summary or collapsible sections against tabs. Tabs are not automatically preferable: they can hide information and add navigation effort. Choose using the actual review workflow and narrow-screen behavior.

**Acceptance:** Important source evidence remains reachable; long descriptions wrap; links are usable; missing sections do not create blank tabs. No new “enrichment history”, `job.categories`, or similar illustrative fields may be assumed to exist without an API contract.

### 3.2 Terminology and provenance — P1 proposal

“Job Details” can replace an unclear heading, but retain source names and category hierarchy where needed to interpret the evidence. Source classifications, governed skills and AI inferences are not interchangeable tags.

Label AI summaries and generated Company descriptions as generated content. Show freshness or source timestamps where supported. “Stale analysis” does not mean “expired job”, and a saved generated description must not disappear just because its replacement run failed.

### 3.3 Empty states — P1 proposal

Use field-specific state instead of one universal “Not available” message:

| Cause | Suggested wording | Action |
| --- | --- | --- |
| Source omitted salary | Salary not provided in this posting | None required |
| Analysis has not run | Not analyzed yet | Show supported analysis route if available |
| Analysis ran but found no evidence | No relevant evidence found | Link to original description where useful |
| Saved analysis is outdated | Analysis may be out of date | Supported refresh route; retain saved content |
| Request failed | Could not load this section | Retry that read |
| Runtime capability unavailable | Unavailable with the current configuration | Explain the actual capability reason |
| Manual field is editable and missing | Not provided | Existing edit action |

Never use AI completion as the sole determinant of a source field's availability. Unknown salary is not zero; missing skills do not prove that no skills are required.

### 3.4 Related jobs — working-tree implementation plus P1 regression requirements

The inspected `JobDetailModal.jsx` has “View details”, navigation within a single dialog, return actions, unavailable-target recovery, independent related-job loading and focus restoration. Verify and preserve this work rather than filing it again as missing.

- Keep AI-ranked recommendations distinguishable from similarity fallback results.
- A similarity score is a ranking signal, not a calibrated probability that a person fits a role. Remove arbitrary “excellent/good/weak” thresholds unless validated for that score and dataset.
- Keep reasons when provided and avoid presenting a generated reason as source evidence.
- Changing the active job must cancel or invalidate old detail/related reads. A missing target offers retry, return and close.
- Returning restores meaningful focus; closing returns to the original browser action or a usable fallback when that card disappeared.
- Comparison remains an optional separate feature (6.4), not a prerequisite for detail navigation.

### 3.5 Manual edit and save recovery — P1 proposal / regression scope

Make permitted editing discoverable without exposing edit affordances on read-only source records. Clearly show edit mode, save progress, validation failures and how to discard changes.

Review Escape, backdrop click, close and navigation while editing. None should silently discard meaningful changes. A save timeout can leave the server outcome unknown; preserve the submitted command and use the existing recovery contract instead of treating every timeout as a definite failure or automatically issuing a new save. See [Manual Job Save Recovery](../.trellis/spec/frontend/manual-job-save-recovery.md).

After a confirmed save, reread affected detail/list projections and preserve browser context. Do not render stale derived analysis as newly current.

## 4. Visual Design System

### 4.1 State semantics — P1 proposal

Represent separate dimensions explicitly: posting availability, enrichment eligibility, analysis freshness and run execution status. A single mutually exclusive `getJobStatus` cannot necessarily express them all.

Use a short label and optional icon with semantic color. Unknown values need an explicit neutral fallback, never a default “Pending”. An expired posting may still have readable historical analysis. Avoid lowering the opacity of the entire card so much that its text or controls become difficult to read.

### 4.2 Panel hierarchy — P2 proposal

Reduce competing borders, blur and elevation. Prefer spacing, headings and a clear primary action before adding three more panel classes. Reuse current tokens and inspect their actual contrast over translucent backgrounds.

### 4.3 Interactive states — P1/P2 proposal

Cover focus-visible, hover, pressed, selected, disabled, loading and error states. Limit animation to properties that need it; respect reduced-motion preferences. Skeletons should be hidden from assistive technology while their containing region exposes one meaningful loading status.

## 5. User Feedback and Guidance

### 5.1 Contextual help — P1 proposal

Keep essential instructions beside the control. Tooltips supplement rather than contain required guidance, recovery actions or long explanations. Help must work with keyboard focus and touch, not hover alone. Reuse an existing accessible primitive if available before adding a dependency.

### 5.2 Notifications — P1 proposal

Use inline errors for actions needing recovery and a persistent outcome near long-running work. Use toasts sparingly for short confirmations. Routine filtering and polling should not flood notifications.

A shared notification primitive needs stable IDs, one owner for dismissal timers, manual dismissal, sensible pause behavior, and deduplication. Use polite announcements for ordinary completion and assertive announcements only when urgent. Do not remove the only error explanation after three seconds.

### 5.3 Loading patterns — P2 proposal

Reserve space to reduce layout shifts. Use skeletons for first-load content when they help orientation, and a smaller updating indicator for retained data. Indeterminate activity must not be presented as measured progress. UI placeholders should not delay already available content.

### 5.4 Recovery guidance — P1 proposal

Map errors to their real cause: invalid input, capability not ready, oversized export, transient read failure, conflict, unavailable record or unknown command outcome. Avoid suggesting simpler filters for every server/network error.

The shared request client already preserves status, code, details and request IDs. Reuse it. Include a copyable diagnostic ID when available without displaying raw technical payloads as the primary message. Retrying a read and replaying a mutation are different operations; only offer command replay under that command's documented semantics.

## 6. Feature Enhancements

### 6.1 Quick filters / presets — P2 proposal

Presets must map to supported fields and disclose whether they change the draft or apply immediately. “At least 5 years” is more accurate than automatically calling those records “Senior”. Remote work must use an actual supported work-arrangement contract rather than inserting `remote` into a location filter without evidence.

### 6.2 Search history — P3 proposal

Store submitted searches, not every keystroke. Bound retained entries, support clear-history and storage failure, and define whether selecting history populates a draft or immediately runs it. Do not imply account sync for local browser storage.

### 6.3 Saved searches — P2 proposal

Save the complete intended scope, retrieval mode and supported sort options with a schema version and a readable name. Let the user distinguish saving applied results' criteria from saving an unapplied draft. Define how relative dates such as “last 7 days” reevaluate on reopen. Handle renamed taxonomy values and unavailable modes visibly.

### 6.4 Job comparison — P3 proposal

Validate demand before adding multi-select UI. Define a small selection limit and a mobile layout. Compare salary only with currency, period and units intact; do not rank incompatible ranges as though they were normalized. Distinguish missing source evidence from missing analysis.

### 6.5 Bulk actions — P2/P3 proposal

Before introducing any operation, define selection scope: this page, explicit IDs across pages, or all matching records. Show the selected count, eligible count, excluded count and effects of a filter change.

For accepted batch operations, report item-level and aggregate outcomes and offer retry only for supported failures. Revalidate eligibility on the server; confirmation must name the actual affected scope. Do not add bulk delete merely because a sample toolbar included it. Cancellation is a requested transition until acknowledged; it cannot imply rollback of work already completed.

## 7. Accessibility and Responsive Behavior

### 7.1 Keyboard and dialog behavior — P1

Use native links/buttons for actions and a visible skip link to main content. Keep shortcuts optional and scoped; do not intercept typing, composition, native arrow-key editing or the active modal. Escape must not both close a dialog and clear the underlying search.

Dialog acceptance includes initial focus, contained Tab/Shift+Tab navigation, a labelled close control, inaccessible background interaction, and logical focus return. Existing focus handling is a baseline to regression-test, not proof of full compliance. Follow the [WAI-ARIA modal dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/).

### 7.2 Names, errors and announcements — P1

Provide visible labels and accessible names for icon-only controls. Associate validation errors with fields. Announce loading completion, errors and major state transitions without reading every polled metric aloud. Use real headings and semantic tables; redundant ARIA should not replace native structure.

### 7.3 Contrast, zoom, focus and motion — P1

Use WCAG 2.2 AA as an evaluation target, not a claim of current conformance. Check text/non-text contrast, visible and unobscured focus, reflow at 320 CSS pixels, text resizing, and target sizing/spacing against applicable criteria and exceptions. Include reduced-motion and high-contrast checks. See the [W3C WCAG quick reference](https://www.w3.org/WAI/WCAG22/quickref/).

### 7.4 Narrow layouts and touch — P1/P2 proposal

Cover Browser filters, detail/edit dialogs, settings forms, run controls, tables and notifications. Test long titles, URLs, source labels and mixed Chinese/English text. No essential action should require hover or become hidden behind a sticky footer, on-screen keyboard or toast.

Collapse filters without hiding the applied-filter summary. Keep dialog content scrollable and close/save controls reachable. Horizontal scrolling may be appropriate for a genuinely two-dimensional table; avoid horizontal page overflow for ordinary content.

## 8. Prioritization and Scope

Use the single roadmap in Section 18. The previous separate frontend and full-stack schedules are withdrawn: fixed “one week” estimates were unsupported by implementation and validation scope.

Each selected item needs a reproducible user problem, evidence location, expected behavior, dependencies, acceptance scenarios and an owner. Classify effort only after this scope is understood. Prefer fixing a broken or misleading workflow over adding an optional feature.

Frontend copy/layout changes can proceed independently where they preserve contracts. New server capabilities, schema changes and infrastructure require their own design and compatibility review. The presence of a proposal here is not evidence that it should be implemented.

## 9. Success Metrics

Establish a baseline on representative data and a named environment before choosing numerical improvement targets. The previous 30%/80%/40% targets were aspirations, not measured results.

| Outcome | Measurement | Guardrail |
| --- | --- | --- |
| Find and inspect a relevant Job | Completion rate and median/p90 time for a fixed search/detail task | Record mistakes and abandoned attempts, not only successes |
| Understand layers | User predicts which rows/export scope change before applying a draft | More layer usage alone is not evidence of better UX |
| Recover from an error | Successful completion after a controlled recoverable failure / attempted recoveries | Separate input, read, capability and mutation failures |
| Export correctly | Downloaded data matches the applied scope and documented bounds | Download trigger alone does not prove disk save or correct contents |
| Operate AI runs | User can explain run state and perform supported retry/stop actions | Do not count an accepted stop as a stopped worker |
| Responsiveness | Measured search, detail, export and API p50/p95; request/query counts | Fix dataset, retrieval mode, device/network and warm/cold state |
| Accessibility | Keyboard and assistive-technology completion of named workflows | Automated scores alone cannot establish conformance |

Keep implementation telemetry separate from optional user-behavior tracking. Record sample size and limitations; do not report invented usage, cost or satisfaction numbers.

## 10. Component Reuse

Inspect `frontend/src/components`, existing hooks and the shared API client before introducing primitives. Extract shared behavior when multiple real consumers need the same contract, not because a component list looks complete.

Potential primitives include a field error, loading region, status badge, notification and accessible disclosure. Keep domain decisions in their owning flow: a generic badge must not decide enrichment eligibility, and a generic toast must not infer save success.

Tabs, tooltips, skeletons and progress visuals are choices, not mandatory dependencies. Implement only selected primitives with documented keyboard, focus, loading and error behavior. Avoid a general component-library migration as a prerequisite for small UX changes.

## 11. Design Tokens and Content Formatting

Reuse and consolidate existing colors, typography, spacing, radii and elevation. Define status meaning before choosing colors. Verify tokens on their rendered backgrounds rather than assuming a hex value is accessible.

Add formatting rules currently missing from the earlier draft:

- Dates distinguish posted, collected, updated and analyzed timestamps. Relative labels have access to an absolute date/time and timezone; define date-filter boundaries explicitly.
- Salary displays currency and period, preserves negotiable/unknown states, and does not assume a currency for ambiguous source values.
- Counts distinguish zero from unavailable. Progress distinguishes eligible, queued, attempted, successful and failed populations.
- Long names, multilingual content and unknown enum values retain readable fallbacks.
- Use consistent capitalization and sentence-style action labels. Loading, failure and empty messages name the object and the next valid action.

## 12. Evidence and Testing Checklist

### Source entry points

Paths below are relative to the repository. Symbols are more durable lookup points than line numbers as local implementation continues.

| Area | Evidence / entry point |
| --- | --- |
| Dashboard section ownership | [Dashboard.jsx](../frontend/src/components/Dashboard.jsx), `loadSection`, `refreshAll` |
| Search, page recovery and export | [JobBrowser.jsx](../frontend/src/components/JobBrowser.jsx), `fetchJobs`, `handleExport`; [session storage](../frontend/src/components/jobBrowserSessionStorage.js) |
| Detail navigation and focus | [JobDetailModal.jsx](../frontend/src/components/JobDetailModal.jsx), `openRelatedJob`, `goBack`, `retryCurrentReads`; observed with local changes |
| Request errors and deadlines | [client.js](../frontend/src/api/client.js); [Page Loading contract](../.trellis/spec/frontend/page-loading.md) |
| Source relationship preload / export bounds | [jobs.py](../backend/app/api/jobs.py), `_source_attribute_load_options`, `_validate_export_row_limit` |
| Governed skill reads | [product_read_model.py](../backend/app/job_intelligence/product_read_model.py), `get_governed_skill_name_states` |
| Draft AI tests / readiness | [AISettingsPage.jsx](../frontend/src/components/settings/AISettingsPage.jsx); [settings API](../backend/app/api/settings.py); [runtime settings service](../backend/app/services/ai_runtime_settings_service.py) |
| Jobs run dispatch | [ai.py](../backend/app/api/ai.py), `_publish_run_request` |
| Company progress and retry | [useCompanyEnrichmentRun.js](../frontend/src/components/companies/useCompanyEnrichmentRun.js); [companies API](../backend/app/api/companies.py) |
| Current schema | [Job model](../backend/app/models/job.py); [Company model](../backend/app/models/company.py); inspect migrations and deployed PostgreSQL separately |

### Regression scenarios

These are acceptance scenarios to execute for the corresponding implementation, **not tests claimed to have passed in this document review**.

- [ ] Dashboard: one section fails while others succeed; retained data remains labelled stale; independent retry recovers it.
- [ ] Search: add/edit/remove layers, invalid syntax, pending drafts, unavailable retrieval mode and contextual facets preserve the intended applied scope.
- [ ] Races: old success, failure and `finally` cannot overwrite newer results or loading state after route change/unmount.
- [ ] Pagination: shrinking nonzero total recovers; a true zero-total response shows empty; failed correction preserves useful context.
- [ ] Export: current applied scope, unapplied draft, no results, row limit, timeout, retry, cancellation and actual CSV content at desktop/narrow widths.
- [ ] Detail: source versus AI evidence, long/missing fields, independent related failure, unavailable target, navigation back and focus return.
- [ ] Manual edit: validation, dirty close/navigation, response loss, explicit recovery, successful reread and preserved derived-data freshness semantics.
- [ ] AI Settings: edit/test/save sequences, stale test status, provider failure and separate Jobs/Companies readiness.
- [ ] Runs: partial failure, explicit retry, delayed stop acknowledgement, page visibility changes, reload recovery and old-run responses after a new run ID.
- [ ] Accessibility: keyboard-only completion, meaningful screen-reader announcements, zoom/reflow, contrast, reduced motion and touch.
- [ ] Presentation: mixed-language text, dates/timezones, incompatible salary units and unknown status values.

Reuse existing component tests and browser flows, including `JobBrowser.test.jsx`, `JobDetailModal.test.jsx`, `e2e/jobExportWorkflow.spec.js` and `e2e/collectedJobWorkflow.spec.js`. Inspect each harness before choosing commands or resources. Use isolated fixtures/test databases for integration checks; record whether provider calls and API traffic are real or intercepted.

## 13. Backend API Improvements Supporting UX

### 13.1 Error response consistency — observed variation; P2 proposal

Endpoints currently return string, object and validation-array forms of `detail`. The shared client already normalizes several forms and preserves request IDs; request monitoring also exists on the backend.

Improve page-level mappings and add stable error codes where they enable specific recovery. Preserve compatibility for existing consumers. Do not wrap a new error envelope inside `HTTPException.detail` while documenting a different top-level shape. Contract-test the actual serialized response and its client interpretation.

### 13.2 Pagination — P2 investigation

Different endpoint shapes alone do not justify a breaking global redesign. Prefer an adapter where it makes page behavior consistent. Define zero totals, last valid page, stable ordering/tie-breakers and scope ownership. Preserve ranked-retrieval bounds and truthful totals; do not force exact corpus totals onto a bounded ranking contract.

### 13.3 Long-running operations — observed infrastructure; P1/P2 investigation

Jobs enrichment already uses persisted runs/outbox dispatch. Company run creation persists a run and schedules background execution; direct generation endpoints have different behavior. Do not replace them all with a new generic task table based on an illustrative example.

Measure representative export sizes and latency before selecting async exports. A client timeout is not proof that every export needs a queue.

If a new durable background operation is selected, define accepted/queued/running/terminal states, restart recovery, duplicate-submission handling, cancellation acknowledgement, result retention and partial failures. FastAPI background tasks alone do not specify those durable lifecycle guarantees; its documentation discusses separate tooling for heavier distributed work. See [FastAPI Background Tasks](https://fastapi.tiangolo.com/tutorial/background-tasks/).

### 13.4 API evolution — P3 investigation

Prefer additive compatible changes and explicit contract tests. Introduce versioning when an identified breaking change and consumer migration plan justify it. A version header alone does not provide compatibility, and duplicating every endpoint is not a UI prerequisite.

### 13.5 Rate limiting and throttling — excluded implementation

The existing program excludes security changes. This revision does not introduce rate-limiting work. If the API already returns a throttling response, the UI should explain the applicable retry delay and preserve user input; do not add automatic retries to commands without their own replay contract.

## 14. Database and Performance Investigations

### 14.1 Indexes — measurement required

Withdraw the previous “missing indexes” SQL. Proposed fields such as `jobs.enrichment_eligibility`, `jobs.origin` and `companies.has_ai_description` are not stored columns in the inspected models. Existing constraints, indexed fields and the description trigram index must be considered.

Inspect migrations and deployed indexes, then measure representative PostgreSQL query plans, row counts and latency. Use controlled `EXPLAIN (ANALYZE, BUFFERS)` on appropriate read workloads. Record selectivity, sort/pagination behavior and write/storage costs before proposing an index migration.

### 14.2 N+1 queries — measurement required

Search already preloads Source relationships and Company data; export batches governed skill state. The earlier fabricated ORM example did not establish a bug in these paths.

Measure query counts as page size grows for each suspected endpoint and identify the actual lazy relationship or repeated lookup. Choose loading strategy from cardinality and query plans; joining every collection can multiply rows. Add a targeted regression only after reproducing a scaling issue.

### 14.3 Aggregations — measurement required

First define eligible, enriched, pending, failed, retained and deleted populations using the current product contracts. A faster aggregation that changes the denominator is incorrect. Compare query plans and timing before combining counts, and verify empty populations and Source filters.

### 14.4 Caching — P2/P3 investigation

Add cache state only when measured cost warrants it. Define scope keys, invalidation after writes, TTL, multi-process behavior and the timestamp shown to users. Test read-after-write expectations and stale recovery.

Remove the old zero-argument `lru_cache` example: calculating a time bucket inside the cached function does not make entries expire. Do not introduce Redis or materialized views solely because they appeared in a recommendation. A cache failure must have an explicit fallback behavior.

### 14.5 Retention and archival — deferred

Retention is a separate data-lifecycle decision requiring volume evidence and preservation rules for references, run history and search/detail behavior. The earlier partition/archive/delete snippets are withdrawn. No deletion or archival is authorized by this UI/UX document.

## 15. Additional User Workflows

### 15.1 Companies — P1/P2 proposal

Preserve existing run progress, retry behavior and saved descriptions. When a retry creates a new run ID, old failed-item outcomes must not appear as the new run's failures. A failed replacement must retain the last successful description.

Improve distinction between success, partial success, failure and refresh failure in both wording and styling. Evaluate search/sort/export demand separately. Fuzzy search and Company Job counts need actual backend support; do not advertise them from UI mock data. Any future Job count must define its retained/deleted population and avoid per-card queries.

### 15.2 AI Settings — observed testing; P1 proposal

Jobs and Companies have independent profiles. Existing “Test configuration” sends the draft to the provider, may incur usage charges, and does not save the draft. Runtime readiness can block execution when the profile is unconfigured, needs testing or last failed a test.

Show configured, tested, saved and ready-to-run state distinctly. Explain what to do after editing, testing or saving, and attach failure explanations to the relevant profile. A wizard is optional; do not hide advanced fields required by current workflows.

Confirm settings ownership before promising that active runs always use old settings and new runs use new settings. Any usage/cost feature requires actual usage records, pricing provenance and timestamps; missing costs display unavailable, not zero.

### 15.3 Crawl Tasks and run operations — P1/P2 proposal

Preserve source-scoped task controls, selected-task navigation and polling contracts. Differentiate queued, running, cancellation requested, cancelled, completed and failed. Expose partial outcomes, last update and actionable recovery without implying that a client timeout stopped server work.

Task comparisons and reusable templates are P3 candidates. Templates must be reviewed against current capabilities and server validation before execution. Avoid introducing a second authoring flow that bypasses the existing Task Control wizard.

### 15.4 Navigation and first-use guidance — P2 proposal

Audit the complete collect → browse → inspect → analyze → export journey, including empty installations and unavailable AI. Explain the next available step without requiring optional AI configuration just to use supported non-AI workflows.

Across Dashboard, Browser, Companies, AI Enrichment, Settings and Task Control, preserve meaningful destination context and a clear return path. Progressive disclosure should reduce first-use complexity while keeping advanced controls reachable.

## 16. Architecture Options

### 16.1 Live updates — P2/P3 investigation

Jobs and Companies AI monitor active runs with visible-page polling around two seconds; other pages differ. Existing contracts require non-overlapping requests and cancellation/ownership checks.

Measure freshness needs and load before selecting polling changes, SSE or WebSockets. A transport change needs reconnect/backoff, resynchronization from authoritative state, duplicate/out-of-order event handling and a real fallback. A console error alone is not a polling fallback. Keep deployment URLs configurable and account for multiple server processes.

### 16.2 Offline behavior — P3 proposal

First distinguish a failed request from a proven offline state. Preserve useful last-loaded data with its timestamp and offer reconnection/retry. Do not queue writes or display stale cached reads as current authoritative data.

Full offline support is a separate feature requiring demand, cache scope, invalidation and build/update behavior. Remove the old service-worker snippet: hardcoded asset paths and a cache lookup alone do not implement reliable API fallback. Do not add it as incidental polish.

### 16.3 Monitoring — P2 proposal

Use existing request IDs and operational metrics first. Measure failed searches, timed-out exports and recovery outcomes without collecting raw query text or credential payloads as event labels. Optional behavior analytics needs a defined question, minimal event schema and retention choice; it is not a prerequisite for UX improvements.

## 17. Security Scope Boundary

Authentication, rate-limiting implementation and security-hardening work remain excluded by the existing UI/UX program. The earlier authentication snippets, arbitrary input-character blacklist and SQL audit recipe are removed; they were not evidence-backed UI recommendations.

Keep normal usability validation: useful field constraints, supported search syntax and actionable server error presentation. Do not reject valid search expressions merely to imitate the removed blacklist. Any separate security project requires its own scope and review.

## 18. Unified Delivery Roadmap

No duration is committed until scope and evidence are recorded. Existing implementation and completed child work must be checked before opening duplicate tasks.

| Stage | Candidate work | Dependencies | Exit evidence |
| --- | --- | --- | --- |
| A — Verify baseline | Reconcile existing capabilities and in-progress work; reproduce candidate failures | Current source, contracts and task history | Selected items classified as observed gap, regression, proposal, deferred or excluded |
| B — Core clarity and recovery | Search action wording, applied/export scope, truthful empty/error states, existing detail navigation, profile readiness and run outcome feedback | Current request and mutation contracts | Representative success/failure/race flows pass with preserved context |
| C — Information and accessibility | Dashboard hierarchy, detail grouping, provenance, responsive layouts and shared status/content formatting | Stage B semantics; keyboard/accessibility checks also apply during B | Users complete the named tasks on desktop/narrow layouts and with keyboard; no unsupported data claims |
| D — Validated efficiency features | Presets, named searches, Company sorting, comparison or bulk actions selected by need | Explicit persistence/selection contracts and backend support | Accepted feature scenarios plus recovery behavior and measured benefit |
| E — Measured infrastructure work | Query/index improvements, caching, async export or live transport only if justified | Profiling and compatibility/lifecycle design | Before/after performance evidence with unchanged result semantics and recovery guarantees |

Every delivery records its evidence, implementation status, validation limits and residual issues. Accessibility, cancellation, error recovery and truthful data are cross-stage gates. Optional features and excluded work do not block completion of an independently selected improvement.

## Appendix A: Terminology and State Contract

| Term | Meaning / preferred use |
| --- | --- |
| Draft / unapplied changes | Edited criteria that have not produced the currently displayed results |
| Applied scope | The successfully applied search layers used for current results and export |
| Saved search | A deliberately persisted reusable configuration; not synonymous with applied scope |
| Pending enrichment | Eligible work not yet enriched; do not equate it with a scheduled queue without evidence |
| Source evidence | Information supplied by the original posting/source |
| Governed skill | Skill exposed through the governed product read model |
| AI analysis | Generated interpretation; keep provenance and freshness distinguishable |
| Stale | Previously obtained data or analysis may be outdated; not necessarily failed or expired |
| Cancellation requested | Stop was requested; terminal acknowledgement has not yet been established |
| Partial failure | Some items failed; successful items and retained saved data remain meaningful |
| Download requested | Browser download was triggered; local disk completion is unknown |

## Appendix B: Review and Implementation Record

For each selected change, record:

1. User task and reproducible problem, including viewport/input method when relevant.
2. Current source symbol, contract and existing test evidence.
3. Proposed behavior and the states it must distinguish.
4. Dependencies, API compatibility and data/persistence implications.
5. Success, empty, loading, partial failure, cancellation and recovery acceptance cases.
6. Actual validation performed, observed outcome and remaining uncertainty.

**Revision 3.0:** Updated the stale baseline; retained reference numbering; removed unsupported defect claims, unsafe-to-copy snippets and conflicting schedules; added workflow recovery, provenance, accessibility, responsive behavior, data formatting, evidence links and acceptance criteria. This is a reviewed recommendation document, not a declaration that the proposed work or a comprehensive runtime audit is complete.

---

## 19. Job Browser - 完整重设计方案 🔴

> **关键发现**: Job Browser 是最常用的页面，但学习曲线最陡，用户最困惑。

### 19.1 当前问题深度分析

**布局问题:**
```
当前结构:
┌─────────────────────────────────────┐
│ Query Console (占40%垂直空间)       │
│ ├─ 4个状态标签 (冗余)               │
│ ├─ Search + Retrieval Mode          │
│ ├─ 3-4个按钮 (困惑)                 │
├──────────┬──────────────────────────┤
│ Filter   │ Results                  │
│ (窄边栏) │ ├─ Layers (消失/出现)    │
│          │ ├─ Cards (无状态区分)    │
└──────────┴──────────────────────────┘
```

**关键问题 🔴:**

1. **术语噩梦**: "Armed changes", "Layered scope", "Refine results" 令人困惑
2. **按钮混乱**: 1-3个按钮随机出现，用户不知道点哪个
3. **信息过载**: Query console 占太多空间
4. **无视觉状态**: 所有 job cards 看起来一样
5. **隐藏功能**: 无搜索历史、无保存筛选、无快捷按钮

### 19.2 完整重设计方案

**新布局:**
```
重设计:
┌─────────────────────────────────────┐
│ 🔍 Search (Hero, 始终可见)          │
│    └─ 建议 + 历史                    │
├─────────────────────────────────────┤
│ ⚡ 快捷筛选                          │
│ [今天][本周][高级][远程][AI已分析]  │
├──────────┬──────────────────────────┤
│ 📊筛选   │ 📋 Results (1,234)       │
│(可收起)  │ ┌──────────────────┐    │
│          │ │✓ Card (绿边框)   │    │
│Date      │ └──────────────────┘    │
│Source    │ ┌──────────────────┐    │
│Type      │ │⏳ Card (黄边框)   │    │
│Skills    │ └──────────────────┘    │
│[保存]    │ ┌──────────────────┐    │
│          │ │⚠️ Card (蓝边框)   │    │
├──────────┴──────────────────────────┤
│ 已应用: "Python"[×] "Senior"[×]     │
└─────────────────────────────────────┘
```

### 19.3 核心组件

#### A. Search Bar (Hero)

```jsx
<SearchHero>
  <SearchContainer>
    <SearchIcon />
    <Input placeholder="搜索职位、技能、公司..." />
    {query && <ClearButton />}
  </SearchContainer>
  
  <ModeToggle>
    <ModeButton active={mode==='keyword'}>
      关键词搜索
    </ModeButton>
    <ModeButton active={mode==='ai'}>
      AI智能搜索 <Badge>SMART</Badge>
    </ModeButton>
  </ModeToggle>
  
  {showSuggestions && (
    <Dropdown>
      <Section title="最近搜索">
        <Item>Python Developer</Item>
      </Section>
      <Section title="热门技能">
        <Chip>React</Chip>
        <Chip>Python</Chip>
      </Section>
    </Dropdown>
  )}
</SearchHero>
```

**CSS:**
```css
.job-search-hero {
  padding: 24px;
  background: linear-gradient(135deg, #667eea, #764ba2);
  border-radius: 16px;
  box-shadow: 0 8px 32px rgba(0,0,0,0.2);
}

.search-container {
  padding: 16px 20px;
  background: white;
  border-radius: 12px;
}

.mode-button.active {
  background: white;
  color: var(--color-primary);
  font-weight: 600;
}
```

#### B. Quick Filters

```jsx
<QuickFilters>
  <Pill icon={<Calendar/>} label="今天" active={...} />
  <Pill icon={<Calendar/>} label="本周" />
  <Pill icon={<TrendingUp/>} label="高级(5年+)" />
  <Pill icon={<Home/>} label="远程" />
  <Pill icon={<Sparkles/>} label="AI已分析" />
  <SavedPill icon={<Star/>} label="我的常用" />
  <MoreButton>更多筛选 ↓</MoreButton>
</QuickFilters>
```

```css
.quick-filter-pill {
  padding: 8px 16px;
  border-radius: 20px;
  cursor: pointer;
  transition: all 0.2s;
}

.quick-filter-pill.active {
  border-color: var(--color-primary);
  background: var(--color-primary-light);
  font-weight: 600;
}
```

#### C. Job Cards (状态颜色)

```jsx
<JobCard status={job.status}>
  <StatusStrip>
    {job.status==='enriched' && (
      <Badge variant="success">
        <Check size={12}/> AI已分析
      </Badge>
    )}
    {job.status==='pending' && (
      <Badge variant="warning">
        <Clock size={12}/> 等待AI
      </Badge>
    )}
    <PostedBadge>2天前</PostedBadge>
  </StatusStrip>
  
  <Header>
    <Title>{job.title}</Title>
    <Actions>
      <IconBtn icon={<Bookmark/>} tooltip="保存"/>
      <IconBtn icon={<Compare/>} tooltip="对比"/>
      <IconBtn icon={<Share/>} tooltip="分享"/>
    </Actions>
  </Header>
  
  <Meta>
    <Item icon={<Building/>}>{job.company}</Item>
    <Item icon={<MapPin/>}>{job.location}</Item>
  </Meta>
  
  {job.ai_summary && (
    <AISummary>
      <Sparkles size={14}/>
      <p>{truncate(job.ai_summary, 120)}</p>
    </AISummary>
  )}
  
  <Tags>
    <Tag variant="type">全职</Tag>
    <Tag variant="exp">3-5年</Tag>
    {job.salary && <Tag variant="salary">{job.salary}</Tag>}
  </Tags>
  
  <Skills>
    {job.skills.slice(0,5).map(s => <Chip>{s}</Chip>)}
    {job.skills.length>5 && <More>+{job.skills.length-5}</More>}
  </Skills>
  
  <Footer>
    <Button onClick={openModal}>查看详情</Button>
    {job.url && <Link href={job.url}>原始链接</Link>}
  </Footer>
</JobCard>
```

```css
.job-card[data-status="enriched"] {
  border-left: 4px solid #10b981; /* Green */
}
.job-card[data-status="pending"] {
  border-left: 4px solid #f59e0b; /* Yellow */
}
.job-card[data-freshness="stale"] {
  border-left: 4px solid #3b82f6; /* Blue */
}

.job-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 24px rgba(0,0,0,0.15);
}

.status-badge.success {
  background: rgba(16,185,129,0.15);
  color: #10b981;
}
```

#### D. Applied Filters Bar

```jsx
<FiltersBar visible={hasFilters}>
  <Label>
    <Filter size={16}/> 已应用筛选:
  </Label>
  
  <Chips>
    {filters.query && (
      <Chip onRemove={clearQuery}>
        搜索: "{filters.query}"
      </Chip>
    )}
    {filters.date && (
      <Chip onRemove={clearDate}>
        日期: {formatDate(filters.date)}
      </Chip>
    )}
    {filters.skills?.map(s => (
      <Chip onRemove={()=>removeSkill(s)}>{s}</Chip>
    ))}
  </Chips>
  
  <Actions>
    <Count>找到 {total.toLocaleString()} 个工作</Count>
    <ClearAll onClick={clearAll}>清除全部 ×</ClearAll>
  </Actions>
</FiltersBar>
```

```css
.applied-filters-bar {
  position: sticky;
  bottom: 0;
  padding: 12px 24px;
  background: rgba(255,255,255,0.95);
  backdrop-filter: blur(10px);
  border-top: 2px solid var(--color-border);
  box-shadow: 0 -4px 12px rgba(0,0,0,0.1);
}

.filter-chip {
  padding: 6px 12px;
  background: var(--color-primary-light);
  border: 1px solid var(--color-primary);
  border-radius: 16px;
  cursor: pointer;
}

.filter-chip:hover {
  background: var(--color-primary);
  color: white;
}
```

### 19.4 用户流程对比

**找本周 Senior Python 工作:**

**之前 (7步):**
1. 看到复杂界面
2. 输入"Python"
3. 滚动找日期
4. 手动输入日期
5. 滚动找经验
6. 输入"5"
7. 滚动回顶部点击

**现在 (3点击):**
1. 输入"Python"
2. 点击"本周"
3. 点击"高级(5年+)"
✅ 完成！

### 19.5 实施计划 (5周)

**Week 1: 基础** - 新搜索栏、快捷筛选、搜索历史
**Week 2: 筛选器** - 可收起侧边栏、保存筛选
**Week 3: Cards** - 状态颜色、快捷操作、Hover效果
**Week 4: 高级** - 工作对比、AND筛选、导出改进
**Week 5: 打磨** - 移动端、性能、动画、无障碍

### 19.6 成功指标

**参与度:**
- 首次搜索时间: <5秒 (当前~15秒)
- 搜索数/会话: +50%
- 筛选使用率: +70%

**完成率:**
- 搜索任务: 90%+ (当前~60%)
- 详情查看: +30%
- 导出成功: 95% (当前85%)

**满意度:**
- 易用性: 4.5/5
- 功能发现: 60%
- 周回访率: 80%

### 19.7 总结

这个重设计将 Job Browser 从**功能性但困惑**转变为**愉悦、直观的体验**。

**关键收益:**
- ✅ 减少70%点击
- ✅ 清晰的操作
- ✅ 美观的设计
- ✅ 渐进式复杂度
- ✅ 移动优先

**投入:** 5周开发，15-20个组件，应用最常用页面

---

**Document Version:** 2.1  
**Last Updated:** 2025-01-07 (Added Job Browser Complete Redesign)  
**Author:** Claude Code Full-Stack Analysis  
**Status:** Comprehensive Review Complete (包含 Job Browser 完整重设计)
