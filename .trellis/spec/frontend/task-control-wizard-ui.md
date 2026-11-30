# Task Control Wizard UI Contract

Layout, native enlarged values, the single page main and stage/result reflow
follow [Scheduler control reflow](./scheduler-control-reflow.md). The authoring,
draft and server authority contracts below remain the source of behavior.

## Scope

Use this contract for Task Control Automation, One-off, and Run-now authoring
under `#scheduler/*`. The current `#scheduler` board remains reachable.

## Routes and drafts

- Use `controlRoute.js` for board, Automation create/edit, One-off, Run-now,
  Source, draft ID, and step hashes. Wizard steps are history-visible so browser
  back/forward can restore them without discarding work.
- Store recoverable, non-authoritative input only under
  `taskControl.draft.<draft-id>` (`DRAFT_PREFIX`). Validate route/Source/flow binding and catch
  malformed or unavailable storage. Never persist review fingerprints,
  confirmation tokens, Dispatch Plan IDs, readiness, or runtime snapshots as
  reusable authority.
- Source, intent, scope, execution, or schedule changes invalidate current
  review/plan authority. Late responses are ignored by draft fingerprint.

## Server authority

- Automation create/update sends the exact current server
  `review_fingerprint`. Edit replaces the current Automation row without an
  expected revision; refetch the saved Automation before showing success.
- One-off and Run-now dispatch the exact prepared plan ID, one-time confirmation
  token, and expected plan fingerprint. Pending/result state prevents duplicate
  consumption.
- Run saved configuration never edits the Automation. Run with changes creates
  a distinct One-off draft with the Automation ID cleared.
- CTGoodJobs supports `headless` and `headed`; new drafts default to headless.
  Headed is explicitly labelled for debugging/operator recovery, and React does
  not rewrite a selected mode. OfferToday `offertoday:118000` is a visible
  recommendation, never an implicit default. React never compiles Query Targets.

### Source classification request lifecycle

- Start the ordinary Source classification request only after the wizard route has a
  stable draft ID. The first render creates that ID in the URL; fetching before
  the transition can leave the result attached to a request version that a
  later draft hydrate has already invalidated.
- Hydrating a draft or changing only the history-visible step must preserve
  classifications already loaded for the same Source. Hydrating or selecting a
  different Source must clear the old value and advance the request version so
  its late response cannot render the wrong taxonomy.
- The scope step renders explicit loading and retryable failure states when no
  classification value is available; a successful value renders the normal
  source-scope controls.
- Scope also offers Reload categories after success, including an empty catalog,
  and Retry loading categories after either initial or retained-read failure.
  Recovery calls only the existing Source GET, preserving all draft fields and
  local search. It never creates review/plan authority or replays a command.
- Separate active rows for the current Source from local search matches. Empty
  active catalog says no active categories are available; a populated catalog
  filtered to zero says no categories match the search. Clear category search
  clears only local search and focuses its input; selection remains unchanged.
- Source classification `active` is a required JSON boolean. The decoder
  preserves exact true/false values and rejects missing, null, numeric, string,
  array, or object values at the concrete classification path; malformed
  delivery must enter the existing retryable category-read state rather than
  silently hiding a usable category.
- The category effect owns a controller and identity ref. Explicit reload claims
  the next identity synchronously before a render; pending activation is a no-op.
  Success/error/finally and cleanup affect only their own identity, with an abort
  check before accepting results. An old finally cannot free the next flight.
  Keep the reducer's version fence and stable draft URL prerequisite.
- Loading uses a named Source categories status. Refreshing a retained catalog
  explicitly says previous categories remain visible. After failure, adjacent
  retained-category status tells users the read failed beside the recovery action.
  The native reload action
  uses aria-disabled with the synchronous guard to retain focus while pending;
  existing fieldset mutation disabling still applies.

### Category recovery verification

| Condition | Required result |
|---|---|
| Other-Source/inactive rows only | Current Source empty-catalog feedback |
| Populated catalog + unmatched local search | No-match feedback; native clear/input focus; no GET/scope change |
| Successful empty + explicit reload | One GET, retained complete draft, newly returned choices |
| Held current GET + keyboard/pointer/duplicate activation | No overlap; native reload focus remains |
| Failed refresh with prior catalog | Retain rows/search/selection; diagnostic alert and explicit GET retry |
| Old draft response/rejection/finally | Ignore it; newer pending read and draft survive |

SourceScopeTree.test.jsx and TaskControlWizard.test.jsx cover local recovery,
empty Source, OfferToday single selection, full drafts and ignored-abort reads.
e2e/wizardCategoryRecovery.spec.js uses the guarded owned PostgreSQL runner in
child10-11-wizard-category-recovery over seven layouts on dev/production. The
actual public empty/populated GET, held delivery, controlled503/retry, keyboard
clear, native pending pointer, configuration/reload and exact read-only review
are separate from fixture taxonomy setup. Assert complete table equality during
both read windows, exact active IDs/payload/workload, no save/dispatch and bounded
14/28px controls. Original scheduler/workflow.spec.js retains five controlled
save/dispatch/history cases per owner. SCHEDULER_WORKFLOW_EVIDENCE_DIR optionally
isolates their existing screenshots; default behavior stays unchanged.
Development StrictMode performs two reads on a full stable-ID reload; production
performs one. Compare explicit recovery increments separately. For pending pointer
checks, scroll/recalculate/hit-test after the loading status changes layout;
Playwright locator.click waits on aria-disabled and can reach the request deadline.
Preserve that deadline and use actual mouse events for this guarded action case.
Root text/forced colors are not OS zoom/AT, live Source collection or an installer.

## Detail conflict and accessibility

Pressed buttons preserve visible selection using
[native forced-color cues](./selected-control-forced-colors.md). Keep the
underlined selected text distinct from the independent native focus outline,
without opting out of system adjustment or changing draft/authority ownership.

- A detail conflict links to the normalized Task route, confirms cancellation
  through the shared crawl action, renders `cancelling`, polls once per second,
  cleans up, and requests fresh authority only after `cancelled` acknowledgement.
- Dialogs use the least-destructive initial focus, trap Tab, support Escape,
  and restore trigger focus. Step changes move focus to the step heading.
- Errors/statuses are semantic and textual; do not branch on error message
  strings or read raw request/event payloads.
- Preserve `controlError.requestId` in independently named alerts: Source category
  read, Saved Automation read, Automation review, Dispatch Plan preparation,
  Task setup operation, and Conflicting run status read. Render the existing
  message and keyed shared `RequestDiagnostic`; absent IDs add no copy control.
  A replacement ID resets copy feedback. Copy starts no read, review, plan,
  save, dispatch or cancellation and never edits the draft or server authority.
- Readiness `blocking_errors` and `capabilities` containers are required at the
  response boundary, even when empty. Automation Review `warnings` is likewise
  a required array. Missing, null, scalar, or wrong-container values invalidate
  the review/plan at their concrete paths instead of silently hiding a blocking
  explanation or capability projection; valid empty containers remain valid.
- Existing owner transitions clear only their own error. Keep the active
  review/plan projection, stale-review guidance and conflict status/link. A GET
  retry must preserve another read error and local edits; explicit fresh review
  clears the stale mutation error before any explicit resubmission. Never infer
  authority from the diagnostic ID or replay a mutation after copying.
- Do not start classification loading before draft URL stabilization and then
  let `hydrate` recreate an `idle` classification state: a successful 200 response can be
  ignored, leaving the scope panel blank.

## Verification

Run focused `src/features/taskControl` tests, scoped ESLint, and a production
frontend build. Leave complete-suite integration to the parent UI gate.

`TaskControlWizard.test.jsx` exercises all six diagnostic owners using real
`ApiRequestError`/`controlError`, independent failures, replacement/reset,
obsolete authority, exact fresh review/plan resubmission, conflict polling and
plain no-ID failures. Reacquire an alert after authority reset: its old DOM node
can have been removed while the new request was pending.
The conflict diagnostic test owns both scheduled clock and polling callbacks
without starting real intervals, and advances them explicitly inside `act`.
Mixing manual polling with real one-second intervals can consume the mocked
failure/cancelled response before its assertion. Retain exact read/cancellation/
fresh-authority counts; do not widen timeouts or change production polling.
`frontend/e2e/wizardRequestDiagnostics.spec.js` uses an owned PostgreSQL API for
GET/read-only review delivery failures, actual persisted plan preparation with
failed delivery, and taxonomy-induced real `AUTOMATION_REVIEW_STALE`409 followed
by explicit fresh review/PUT and refetched receipt. Verify no copy-triggered
requests, exact payload/fingerprint ownership, paused lifecycle, full-row table
digests, and native clipboard/reflow on development and production builds.
Preparing a plan is a real write; compare newly prepared IDs against the baseline
and permit only plan/target table changes without consumption/job/outbox writes.
Conflict polling gets component coverage; this harness does not run a worker.

## Scenario: conflict polling ownership through slow reads

### 1. Scope / Trigger

Apply to the Wizard effect while its detail conflict is cancelling. Slow
bounded GETs must not accumulate behind the one-second interval. Draft edits,
conflict replacement and unmount dispose that owner.

### 2. Signatures

```text
getCrawlJob(conflict.crawlJobId, { signal })
GET /api/crawl-jobs/{id}
POST /api/crawl-jobs/{id}/cancel (explicit confirmation only)
POST /api/dispatch-plans (new review authority, a real write)
conflictStatus({ status, error? })
```

### 3. Contracts

- Set a private flight flag before awaiting GET. Pending/aborted ticks return
  without requesting. Finally releases it for the next ordinary tick.
- Check the owning signal again after success, before status or fresh authority
  changes. Cleanup aborts before clearInterval, excluding already queued ticks.
- Accepted nonterminal reads clear obsolete diagnostic feedback while keeping
  cancelling. Completed/failed terminal states keep their existing distinctions;
  only current cancelled acknowledgement requests fresh authority.
- Retain one confirmed cancel command and explicit final dispatch. Read
  recovery never resends cancellation or starts a worker.
- Bound the review grid with minmax(0,1fr). Wrap technical blocking codes and
  Task UUID links, preserve complete text/href and ordinary word wrapping.

### 4. Validation & Error Matrix

| Condition | Result |
|---|---|
| Three ordinary ticks during one held GET | One GET; no new plan |
| Current failed GET | Diagnostic error; flight released |
| Next accepted running/cancelling read | Clear read error; remain cancelling |
| Current cancelled acknowledgement | Prepare exactly one fresh plan |
| Old resolve/reject/queued callback after edit/unmount | No GET/state/error/authority change |
| 320px/200% technical conflict code | Complete code within bounded main/local layout |

### 5. Good/Base/Bad Cases

- Good: a held read rejects, then the next tick recovers without replaying cancel.
- Base: editing Detail Run Cap invalidates the old poll and preserves the draft.
- Bad: an async interval starts GET every second while prior GETs are pending.
- Bad: guarding catch alone still accepts cancelled success after departure.

### 6. Tests Required

The six poll ownership cases in TaskControlWizard.test.jsx own scheduled
callbacks and delayed promises, including an ignored-abort transport. Preserve
exact cancel/read/plan counts, signal abortion, draft values and no dispatch.
Replacing a conflict also proves the old finally cannot release the new owner's
pending flight, and only the new task's acknowledgement may prepare authority.
The original diagnostic and real-timer cancellation cases remain.

e2e/wizardConflictPolling.spec.js uses the guarded owned PostgreSQL runner in
child10-11-wizard-conflict-poll-ownership. Across seven layouts on development
and production builds it relays actual blocked/fresh plans and cancellation,
holds delivery of a real cancelled GET over three actual timer ticks, then
delivers controlled503 and recovers. Assert 44-table read-window equality,
exact one cancel/three new plans, two durable cancellation events, capped draft
edit/reload, UUID href, 14/28px input and main/local bounds. Only the five
plan/target/job/event tables may change. Seed authority is setup, not UI review.
The seeded Task has no execution; production acknowledgement does not prove
worker/process cancellation. Scheduler/providers remain unstarted. Root-text
enlargement and forced colors are not OS zoom or a screen-reader audit.

### 7. Wrong vs Correct

```javascript
// Wrong: every tick overlaps; a late success may request authority.
const run = await getCrawlJob(id, { signal });
if (run.status === 'cancelled') requestAuthority();

// Correct: preserve the current effect's synchronous flight and abort fences.
if (signal.aborted || inFlight) return;
inFlight = true;
try {
  const run = await getCrawlJob(id, { signal });
  if (signal.aborted) return;
  acceptCurrentStatus(run);
} finally { inFlight = false; }
```

## Guided authoring and direct editing

- Keep the four route steps (`intent`, `scope`, `execution`, `review`); display
  Choose task, Choose scope, Configure run, Review and confirm. New authoring is
  guided; existing Automation editing enters configuration. Completed
  prerequisites can be revisited through stage buttons and explicit review edit
  actions. Browser Back/Forward retain the draft and Source.
- Same-draft step navigation updates the in-memory step instead of rehydrating
  from storage. Persist before navigation, but retain in-memory changes when
  storage is unavailable. An unchanged step is a reducer no-op. Selecting the
  already selected intent must not reset scope/execution.
- Fetch Automation settings by draft identity, not every step change. On an edit
  reload, preserve a valid saved draft rather than overwriting it with the saved
  Automation. Initial read failure has a retry action. Do not render detail
  conflict validation before a task intent is loaded.
- New drafts choose Source in the first step with a reset explanation. Summary
  describes Source, task, category names, limits, and timing; identifiers and
  review fingerprints are secondary reference disclosures.
- Run now reviews saved settings directly; Run with changes opens an independent
  One-off draft and does not mutate the Automation.
- Detail backlog choices `source_backlog` and `listing_batch` require all-scope.
  Disable incompatible choices with a visible explanation. Restored invalid
  combinations remain visible, block Continue, and offer correction rather than
  silently widening scope. Detail caps must be positive safe integers.
- Initial state is a creation-only control. Save receipts use the refetched
  Automation lifecycle and next run, never assume saving starts a run. Dispatch
  receipts report acceptance and link to the exact Task. Successful submission
  removes submission controls and focuses the receipt; mutations disable fields
  and step navigation.
- Ignore authority responses for an old draft fingerprint or after leaving
  review. Only the latest request may commit a response. Plan expiry updates the
  UI while open and is rechecked at click time; expired plans require refresh.

Regression coverage lives in wizard/board component tests and
`frontend/e2e/scheduler/workflow.spec.js`. The browser suite covers edit/refresh,
review correction, guided creation, dispatch identity, Run with changes,
Source-preserving return, laptop geometry, and keyboard/history navigation.

## Scenario: Historical OfferToday fixed-sweep authoring

### 1. Scope / Trigger

This scenario documents legacy UI expectations only. New authoring follows the
adaptive scenario below; JobsDB and CTgoodjobs retain existing controls.

### 2. Signatures

```javascript
OFFERTODAY_QUERY_TARGET_COUNT = 36
OFFERTODAY_DEFAULT_PAGE_DEPTH = 100
OFFERTODAY_DEFAULT_RUN_PAGE_CAP = 3600

offerTodayEstimatedMaxPages(pageDepthValue) -> number | null
buildAuthoredScope(draft, sourceClassifications) -> AuthoredCrawlScopeV1
```

### 3. Contracts

- OfferToday displays no All-scope option. Its active top-level classifications
  are one radio group; selecting a second root replaces the first.
- A listing intent starts at `Page Depth=100` and `Run Page Cap=3600`. Both
  fields stay editable, and OfferToday Page Depth has no HTML product `max`.
- The execution step immediately displays `36 keywords × depth = estimate`.
  React owns only the fixed cardinality preview; it never creates keyword
  strings or Query Targets. Server review remains authoritative.
- Continue/command building requires positive safe integers, exactly one
  OfferToday root, a representable estimate, and cap greater than or equal to
  the estimate. The backend repeats every rule.
- Hydrating an old `mode=all` or under-budget OfferToday Automation never
  rewrites it. Scope is incomplete or review is blocked until the operator
  selects one category and saves valid limits.

### 4. Validation & Error Matrix

| Draft state | UI/command result |
|---|---|
| OfferToday mode is `all` | Scope incomplete; command rejects exactly-one rule |
| Zero or two selected roots | Continue disabled; command rejects |
| Depth `100`, cap `3600` | Estimate `3600`; execution complete |
| Depth changes to `101`, cap remains `3600` | Estimate `3636`; invalid copy and Continue disabled |
| Estimate exceeds technical safe bound | Display unavailable estimate; command rejects |
| JobsDB/CTgoodjobs selected scope | Existing checkbox/multi-select behavior |

### 5. Good / Base / Bad Cases

- **Good:** The operator selects IT, changes depth to 200, sees 7200
  immediately, changes cap to 7200, then receives matching server authority.
- **Base:** An old Automation opens with insufficient limits. Its values remain
  visible and Save stays unavailable until reviewed changes are valid.
- **Bad:** JSX contains the `A-Z/0-9` keyword list and constructs targets. This
  duplicates backend authority and can drift from fingerprints.
- **Bad:** `mode=all` returns early from command building before the
  OfferToday-specific cardinality check.

### 6. Tests Required

- `wizardReducer.test.js`: OfferToday defaults, all-scope rejection, full-budget
  completion, and under-budget invalidation.
- `wizardCommands.test.js`: exactly one active category, legacy all rejection,
  safe integer/technical bound, and `36 * depth` cap validation.
- `TaskControlWizard.test.jsx`: no All button, radio replacement behavior,
  editable/no-max Page Depth, live estimate, invalid copy, and disabled
  Continue.
- Keep existing JobsDB/CTgoodjobs wizard tests green; run scoped ESLint, all
  Vitest, and production build.

### 7. Wrong vs Correct

#### Wrong

```javascript
if (draft.scope.mode === 'all') return allScope;
if (draft.source_site === 'offertoday') validateOneSelection();
```

#### Correct

```javascript
if (draft.source_site === 'offertoday') validateOneSelection();
else if (draft.scope.mode === 'all') return allScope;
```

Source-specific validation must run before a generic early return.

## Scenario: Adaptive OfferToday listing authoring

### 1. Scope / Trigger

Use this for current OfferToday One-off and Automation listing drafts and the
global keyword-management page.

### 2. Signatures

```text
#offertoday-keywords
GET/POST /api/offertoday-keyword-packs/**
```

### 3. Contracts

- Scope remains one top-level radio selection. Copy explains that current
  children and the enabled root keyword pack are resolved by the server.
- React validates positive safe Page Depth/Run Page Cap only; it never assumes
  36 targets and never compiles Query Targets.
- Server review/Dispatch Plan is authoritative and displays native target/page,
  keyword target/page, total page, freshness, warning, and cap evidence.
- Keyword management is a dedicated read-only/filterable page. All mutations
  use CSV download, upload preview, and explicit confirmation; no inline row
  mutation exists.

### 4. Validation & Error Matrix

| State | UI result |
|---|---|
| No/excess top-level selections | Scope incomplete |
| Positive limits before review | Continue to server review |
| Server reports cap exceeded | Review blocked; preserve draft values |
| Invalid CSV | Show row errors; no confirm |
| Stale/replayed preview | Show error and require new preview |

### 5. Good / Base / Bad Cases

- **Good:** current server review reports 12 native and 127 keyword targets with
  separate page totals and blocks an insufficient cap.
- **Base:** a root with no keywords reports native work and zero keyword work.
- **Bad:** JSX embeds A-Z/0-9, multiplies a local constant, or edits keyword rows.

### 6. Tests Required

- Wizard reducer/command/UI tests cover one-root selection, positive bounds,
  server-owned workload copy, and blocked review.
- Keyword page tests cover routing, filtering, download, preview errors,
  confirmation, stale preview, loading/empty/error, and absence of row controls.

### 7. Wrong vs Correct

```javascript
// Wrong
const pages = 36 * pageDepth;

// Correct
const pages = serverReview.listing_workload.estimated_max_pages;
```
