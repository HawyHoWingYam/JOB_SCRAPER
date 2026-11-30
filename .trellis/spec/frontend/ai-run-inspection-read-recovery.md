# AI Run Inspection Read Recovery

## Scope and public reads

Apply to `AIEnrichmentHistory` and the AI console responsive presentation.
Latest history uses `GET /api/ai/runs?limit=20&include_job_ids=false&include_excluded_job_ids=false`; selection uses
`GET /api/ai/runs/{id}?include_job_ids=false&include_excluded_job_ids=false` and
`/items?page=<page>&page_size=50&status=<outcome>` (omit status for All outcomes). API membership, status,
run scheduling and command routes remain authoritative and unchanged.

Both metadata effects opt out of the unused top-level frozen membership array
and nested exclusion group member arrays
on initial reads, refresh, polling, selection and GET retry. Counts, exclusion
evidence and pending gates remain intact; item pages own outcome membership.
Retry/Stop callbacks use exact run identity and do not require that array.
Default public GETs and command responses keep full membership; see
[AI Run History Metadata](../backend/ai-run-history-metadata.md).
Console overview/monitor and uncertain-command review also request the independent
`include_excluded_job_ids=false` option. Preserve the old flag's top-level-only
meaning. GET recovery retains both flags; item identities stay in bounded pages.

## Ownership and availability

- Run read state carries run ID; item read state carries run ID, outcome and
  requested page, while accepted data keeps its own page/total metadata.
  Render data/errors only for the exact selected scope. A changed scope cannot
  display old rows or enable old run actions while the new read is pending.
- Same-scope pending/failed reads retain their successful data and current item
  page. Show named pending feedback and explicit previous-data/stale failure
  wording. The live region's accessible name must expose its dynamic loading or
  retained-data text; do not replace it with a static `aria-label`. Initial
  unavailable differs from a successfully empty array.
- Missing history/items arrays are unavailable responses, not successful zero.
  Item pages also require a nonnegative safe-integer total, exact requested page,
  page_size50, total_pages=ceil(total/50), and the exact expected bounded row
  count. Missing/inconsistent metadata must not become a fabricated zero.
  Each array record and selected details are also decoded through the consumed
  response boundary below before state or corrective-page updates. Normal valid
  zero outcomes still render empty.
- Each effect owns a caller AbortController. Replacement/unmount aborts; late
  success/error/loading settlement cannot alter newer scope. Shared JSON client
  deadlines include body consumption; do not add automatic command retry.
- Each read error keeps `{message,requestId}` through `normalizeRequestError`.
  Its own alert renders readable text plus shared `RequestDiagnostic` only when
  an ID exists. Explicit replacement reads clear the previous diagnostic before waiting;
  automatic same-scope retries retain the current error/ID until their settlement.
  Successful recovery, changed run/outcome and aborted old failures cannot leave
  another scope's ID. Copying the ID never performs API work or invokes Retry/Stop.
- Pending/failed run details retain readable values, but their Retry/Stop actions
  are disabled until details are successfully read. Explain the prerequisite.
  An item-only failure does not invalidate successfully read run details.

## Recovery, pagination and polling

- Refresh history retains its existing all-read refresh. Retry run items issues
  only the selected item GET. Retry run details rereads selected run/items,
  without fetching history or replaying Retry/Stop commands.
- History requests at most50 server rows per page. Page navigation issues only
  the selected item GET; never reread history/run or replay commands to paginate.
  During a pending/failed page request retain same-scope accepted rows with their
  accepted page label. Disable paging while pending or failed; Retry run items
  requests the failed target page. Same-page refresh/failure also retains rows.
- A successful out-of-range page uses authoritative total_pages to request the
  last valid page before accepting replacement rows. Keep prior accepted rows
  while that correction is pending/failed; zero settles on page1. Outcome/run
  changes reset page1 and cannot display previous-scope data. Abort/obsolete
  settlement isolation includes page changes. Public legacy no-page consumers
  retain their whole-outcome response; see backend paging contract.
- Selected live reads use a5-second timeout scheduled after all current reads
  settle. Never replace a slow bounded read at every fixed interval tick.
  Pause hidden; resume scheduling when visible. Cleanup cancels pending timers
  and requests; waiting/pending/running/stopping remain live statuses.

## Meaningful read feedback and quiet polling

History/details/items each keep one mounted status paragraph through pending and
accepted completion. Its dynamic aria-label equals its visible current message,
with explicit aria-atomic=true. Completion uses only decoded latest-history row
count (not total persisted runs), selected run identity/status and accepted bounded
item page/total metadata. Successful empty differs from unavailable. Preserve the
existing initial/retained loading wording, including empty accepted item pages.
On error the status stays mounted but empty/liveoff; the existing local alert and
diagnostic own the failure. Never put all counters/rows inside a live region.
Automatic retry pending status remains visible/liveoff while its previous error
also remains readable; settled failure status is empty/off.

`pollReload` belongs only to the5-second settled/visible timer; `reload` retains
manual all-read ownership. Effect-only `isAutomaticRead(ref, explicitInputs,
pollRevision)` compares the previous explicit tuple and changed poll revision.
Mount/StrictMode replacement, manual refresh, accepted command revision, selection,
outcome/page and exact GET retry are explicit/polite. Only a poll change with the
same explicit inputs is routine/liveoff. A corrected page is a meaningful page
read; do not commit or announce its rejected intermediate response. No extra fetch
effect, announcement queue, timer or authoritative data owner is introduced.

Each original guarded effect sets its feedback flag with the read state. A prior
failure makes the owning recovery polite; untouched siblings remain quiet. An
accepted automatic details response is polite for normalized lifecycle changes,
not case-only changes or counters. Routine successful polls stay liveoff before
and after settlement. Existing alerts own current failures; AbortController guards
still reject obsolete success/failure/finally before decoding or feedback updates.
No announcement moves focus or changes command readiness, request URLs or retry.

`AIEnrichmentHistoryAnnouncements.test.jsx` proves persistent independent settlement,
empty, manual/scoped recovery, page correction, quiet polls/status transition,
command revision supersession, automatic prior-error recovery, hidden resume and
StrictMode/unmount success/invalid/failure isolation. Original component/console
tests remain. Existing native settled checks now wait for named pending statuses
to disappear, rather than counting all status roles as zero; retain their other
assertions. `aiHistoryReadAnnouncements.spec.js` adds actual public HTTP/owned PG,
declared holds/503/live-status delivery, native focus and DOM/Chromium AX ownership,
dev/build1366/760/320 with100/200% root text and complete44table parity. Live-status
delivery uses terminal saved runs; it does not execute workers/providers. Liveoff
is explicit in DOM; Chromium omits live/atomic AX properties in that mode. Polite
owners require native AX live=polite/atomic=true. Real AT speech remains unverified.

Structural references: [W3C ARIA22](https://www.w3.org/WAI/WCAG21/Techniques/aria/ARIA22)
and [WAI-ARIA live](https://www.w3.org/TR/wai-aria-1.2/#aria-live). These do not prove
all screen-reader announcements or broad WCAG conformance.

### Repeated automatic failure feedback

The existing per-read origin ref carries last normalized error-message memory as
well as explicit inputs/poll revision. It owns announcement comparison only;
existing scoped state/AbortController/decoder still own accepted data and error.
`readErrorFeedback(originRef, failure, automatic)` returns the normalized error
and `errorAnnounce`: true for explicit or first/changed message, false for an
automatic equal message. Compare exact presented message, not request ID or raw
technical payload. Always retain the actual latest diagnostic ID. Explicit input/
StrictMode replacement resets memory; current accepted success clears it. Never
update it from an aborted response or share it between the3read owners.

Automatic start preserves its current same-scope error and sets alert liveoff.
Keep its native `role=alert` node mounted while pending and through repeat failure;
new request IDs still replace keyed diagnostic copy ownership. First/changed
failure uses explicit aria-live=assertive; unchanged automatic failure uses off.
Explicit Refresh/Retry/scope change clears old errors before waiting and repeated
explicit failure is assertive. Preserve run/outcome/requested-page ownership and
existing disabled paging/run-action prerequisites. No timer, queue, additional
request, command replay, error deletion or user dismissal is introduced.

Pending status takes priority over retained error but stays quiet automatically.
Accepted automatic success is polite when clearing a prior error; later routine
success off. Existing normalized lifecycle transition remains polite. The current
alert clears only on current success/explicit replacement/scope change, not at an
automatic tick. Users can inspect/copy retained diagnostics without issuing reads.

Good: three unchanged failed polls keep one error node/latest ID/liveoff after
the first warning, then one polite recovery. Base: changed message/new independent
owner warns; accepted success followed by another failure is a new warning. Bad:
clear/remount the same alert every5seconds or suppress diagnostics to deduplicate.

`AIEnrichmentHistoryPollFailures.test.jsx` covers each owner, same/change/ID/slow
no-overlap/recovery/reoccurrence, explicit scoped retry, independent errors,
malformed200 without invented ID, revision supersession, selection and StrictMode/
unmount isolation. `aiHistoryPollFailureFeedback.spec.js` drives declared live/
failure delivery over owned production public HTTP/PG: each owner's slow repeated
retry with preserved alert DOM/AX node, latest ID copy, meaningful change, explicit
GET retry, automatic recovery, native focus/geometry, Close/selection/reload and
full44table parity. Dev/build1366/760/320 at100/200% root text; narrow forced colors/
reduced motion. Original announcement/History/identity flows remain separate gates.
Clipboard is controlled; no OS permissions or actual AT speech claim. Explicit
alert/live semantics use [WAI-ARIA](https://www.w3.org/TR/wai-aria-1.2/#alert);
structural proof is bounded to the declared Chromium environment.

## Responsive and keyboard presentation

- Keep the native labeled Item outcome select, with wrapping, zero minimum,
  bounded maximum width and project rem-based text size. Root text enlargement
  must enlarge its value as well as its label.
- AI console panels/tracks allow zero minimum width. Bound panel/fieldset/metric
  padding by viewport at narrow layouts; allow long titles/legends to wrap.
  Narrow metric values can sit below their labels without changing counts.
- Do not hide overflow or reduce enlarged text to satisfy width assertions.
  Keep monitor-first ordering, exactly two monitor slots, explicit filters and
  existing source-qualified selections. New page class scopes title wrapping.
- Monitor list uses minmax(0,1fr) and cards have min-width0. Complete status badges
  wrap within100% width; two real terminal cards must fit320px at200% root text
  without hiding overflow or shrinking text. A nowrap `completed with failures`
  badge can overflow even after its parent grid minimum is corrected.
- Selected heading focus, native control focus/typeahead, Enter read retry and
  Close/history/reload navigation retain exact run identity and route.
- Keep the selected title visually short: `Run details`. Its accessible name
  remains `Run details: <selectedId>` on the same focusable heading/ref. Display
  the complete selected ID in a separate `Run ID` metadata paragraph immediately
  below the header, even during initial/failed reads. Use `--text-sm` with an
  inheriting, naturally wrapping code value; root text enlargement applies to
  both label and ID. Do not truncate/hide the ID or put it back in the large title.
- `focusInitialSelection` defaults true. The console passes false after an
  accepted manual recovery, so initial data-driven History mount preserves the
  recovery control or later intentional focus. Record the selection considered;
  changed selected IDs still focus their heading once. A prop-only change for
  the same ID must not focus again or change request identity.

## Verification and limits

`AIEnrichmentHistory.test.jsx` covers retained pending/error, unavailable arrays,
isolated recovery, shrink/zero, outcome/run cancellation and late settlements,
stale Retry/Stop authority, exact callbacks and slow/hidden polling. The original
console component suite remains a regression consumer.

`AIEnrichmentHistoryPagination.test.jsx` separately proves bounded page requests,
server totals, page-only reads, failed next-page retention/exact retry, metadata
validation, shrink correction and obsolete page cancellation on outcome change.
Existing full-list mocks are explicitly adapted to server-page fixtures; new
pagination tests provide metadata directly and never use that adapter.

The compact URL regression checks initial reads, refresh and scoped details
recovery while the returned metadata has no `job_ids`. Native
`aiHistoryMetadataReads.spec.js` opts in through `AI_HISTORY_METADATA_API` and
uses the5004-member owned PG wrapper, default/compact field and byte comparison,
page-only reads, empty selection, return/reload and19-table equality at all six
layouts. Exact diagnostic route owners match compact URLs; direct legacy reads
still check saved full membership. Controlled scheduler AI fixture item reads
provide the current page metadata so command consumers exercise valid History.

Three diagnostic component cases verify display/copy, cleared replacement and
exact read-only recovery for history/details/items. `userEvent.setup()` installs
the Clipboard stub before spying on `writeText`; do not assume JSDOM exposes it
before setup. The old-item-error regression also carries an obsolete request ID.

`aiHistoryDiagnostics.spec.js` opts in through `AI_HISTORY_DIAGNOSTIC_API` and
uses actual persisted terminal run/items with controlled503 delivery headers for
all three reads at1366/760/320px and100%/200% root text. It verifies exact IDs,
native keyboard copy and clipboard-rejection feedback, no API request on copy,
owning-alert placement, scope/page retention, command-state restoration after
GET-only recovery, and unchanged saved run/item payloads.
Command-state assertions poll their exact expected value: the history read can
settle before the independent details read, so an enabled Refresh history button
does not prove Retry/Stop readiness. Keep both initial and recovered command-state
expectations; do not treat retained rows or a cleared alert as completion signals.
Clipboard writes are controlled; this does not prove OS clipboard permissions or
assistive-technology behavior. Shared CSS must load on direct AI entry without
Job Browser visitation; the component's CSS import and native computed styles
jointly establish ownership. Code and the44px copy target stay inside the alert
despite page button rules. Commands reflect the selected run's actual lifecycle: a cancelled
run does not gain Retry merely because it has failed items.

`aiRunInspectionReadRecovery.spec.js` uses actual persisted terminal run/items
from the public API at1366/760/320px and100%/200% root text. Selected delivery503,
shrink and zero responses are controlled and do not mutate saved membership.
It verifies50 rows/page, failure retention, item-only GET counts, keyboard retry,
native typeahead, exact text sizes, widths, Close/reopen and reload. Release held
response gates in finally so assertion failure cannot block route draining. Original
`scheduler/aiWorkflow.spec.js` covers controlled preview/create/Stop/retry/routes.

Root text resizing and Chromium evidence do not establish blanket browser-zoom,
WCAG/assistive-technology or external provider-outage conformity. Database
contracts use guarded owned `_test` DBs; public browser flows are GET-only.

`aiRunHeadingHierarchy.spec.js` uses the owned task's heading smoke wrapper around
`ai_run_item_smoke_api.py`: actual UUID runs, complete44-table row digests and
production AI routes. Six dev/build layouts plus narrow forced-colors/reduced-
motion verify short visible/full accessible heading, full labeled selectable ID,
native14/28px metadata, bounded widths, focused exact selection, outcome changes,
Close/reopen, second-run503/keyboard GET recovery and reload without commands.
Keep original inspection/page recovery tests unchanged. Compare retained native
320/200 old heading geometry to the new title/ID; screenshots and root resizing
are bounded presentation evidence, not OS clipboard or broad AT conformity.

## Consumed History record boundary

### 1. Scope / trigger

An HTTP200 array/page envelope can contain a row that would crash rendering or
fabricate zero counts. `components/ai/aiRunResponses.js` owns the complete
consumed record boundary for the three History reads; production API serialization
stays unchanged. Decode after the existing aborted guard and before committing
data or requesting a corrected page. Never drop bad rows or accept a good subset.

### 2. Signatures

```javascript
AI_HISTORY_ITEM_PAGE_SIZE = 50
decodeAIHistoryRuns(result) -> original runs array
decodeAIHistoryRun(result, selectedId) -> original run object
decodeAIHistoryItems(result, selectedId, requestedPage, requestedOutcome = 'all') -> original paged result
```

### 3. Contracts

- History rows require nonblank string id/status, nullable/optional string
  created_at, and supplied nonnegative safe-integer failed_items/excluded_items.
  IDs are unique within the whole returned list.
- Selected details require exact selectedId and those same fields, plus supplied
  nonnegative safe-integer total_items/completed_items/cancelled_items. Optional
  pending_gate_reason/pending_gate_crawl_job_status/trigger_crawl_job_id accept
  absent/null/string; objects/numbers/booleans cannot reach rendering or links.
- Item rows require nonblank string id/job_id/status, supplied nonnegative
  safe-integer attempt_count and nullable/optional string error_message/error_code.
  The requested selectedId must be a nonblank string and every item's run_id
  must equal it exactly. This parent identity is supplied by the production item
  serializer. Missing/malformed/foreign run_id rejects the whole page before
  correction or commit, including All outcomes. Preserve opaque identifiers
  without trimming, case folding, coercion or UUID restrictions. Empty pages
  still require a valid requested ID but contain no row ownership to compare.
  IDs are unique within the page. Preserve existing exact requested page/size50/
  total/total_pages/expected row-count arithmetic, including out-of-range empty
  pages that allow authoritative correction.
- For a specific requested outcome, every item status must equal that exact
  captured value. Pass it from the item effect after its abort guard and before
  correction/commit. A structurally valid page containing an excluded item under
  a failed request is unavailable, not a valid failed result. Production paging
  applies the same exact status predicate to count and bounded rows in one SQL;
  this checks delivery consistency without changing the API. All outcomes allow mixed nonblank future statuses;
  a matching future filtered status is valid. Do not trim, fold case, whitelist,
  drop conflicting rows, or compare counts from separate reads. Valid filtered
  empty and out-of-range empty responses still support normal page correction.
- Return original objects/order/extra metadata without mutation or coercion.
  Unknown nonblank status strings remain visible; existing finite lifecycle
  predicates alone decide commands/polling. Existing date formatting owns date
  validity. Do not require unused membership/position/timestamp fields or
  invent arithmetic consistency across counts that can change between reads.

### 4. Validation and error matrix

| Response | Result |
|---|---|
| Damaged history envelope/row/duplicate ID | Run history response is unavailable; retain accepted history |
| Selected ID mismatch | Existing selected-run mismatch error |
| Matching details with invalid consumed fields/counts | Run details response is unavailable; retain details/disable run commands |
| Damaged item row/duplicate ID/page metadata | Run items response is unavailable; retain accepted page/rows; exact target-page GET retry |
| One item contradicts the requested outcome | Reject the whole page through the same item-only recovery; changed scope displays no old rows |
| Missing/foreign item run_id or invalid requested parent | Reject the whole page through item-only recovery; retain accepted same-scope data, never relabel another run's items |
| Empty valid list/page or nullable optional text | Normal successful empty/optional presentation |
| Obsolete aborted bad response | Discard before decoding; no new error or focus change |

These local format failures have no invented diagnostic ID. Existing normalized
HTTP/deadline/transport errors still render their actual IDs. Item-only failure
does not revoke a successfully read run's command authority. Missing initial
data is unavailable; no fabricated empty list or zero counters.

### 5. Good / base / bad

- Good: malformed page2 retains page1 and disables paging; item-only GET retry
  accepts actual page2 without rereading history/details or replaying a command.
- Base: unknown future nonblank status/extra metadata/null optional text keeps
  original records and neutral existing lifecycle behavior, with mixed statuses
  under All outcomes and exact equality under a specific outcome.
- Bad: commit `[null]`, render an object as text, coerce missing count to zero,
  filter out damaged rows or assign duplicate IDs to keyed visible items.

### 6. Tests required

Direct decoder tests prove original identity/no mutation, zero/null/extra/future
compatibility, invalid counts/text/rows/duplicate IDs and old page arithmetic.
Parent ownership tests cover missing/null/foreign/case/whitespace identity,
opaque exact IDs and valid empty pages. `aiHistoryParentRunRecovery.spec.js`
uses AI_HISTORY_PARENT_API with two disjoint populated persisted runs and one
empty run. Six dev/build layouts deliver one foreign row and complete foreign
pages with identical valid pagination/outcomes, then verify initial/next/refresh/
selection rejection, exact GET-only recovery, whole-page retention, aborted late
delivery, native keyboard focus, empty outcomes, Close/reopen/reload and complete
44-table equality. The existing History native suites remain unchanged.
Raw `AIEnrichmentHistoryResponses.test.jsx` responses bypass the older pagination
fixture adapter: initial unavailable, whole-history retention, stale details
command gating, page2 retention/exact retry/non-item read counts and late damaged
response after changed selection. Complete old synthetic consumed counts directly
instead of auto-inserting response defaults. Preserve original History/console/
pagination suites and full frontend/lint/build.

Outcome regressions cover initial mixed-status unavailability, retained next-page
and same-page refresh, exact changed-outcome GET recovery, mixed All/future
statuses, empty/out-of-range compatibility and aborted obsolete mismatch.
Keep synthetic fixtures truthful: selecting excluded cannot reuse a failed row.
`aiHistoryOutcomeRecovery.spec.js` opts in through `AI_HISTORY_OUTCOME_API` with
the owned120-failed/3-excluded/1-completed corpus. Six dev/build layouts check
controlled mismatch delivery, exact keyboard GET recovery, real mixed All page3
(24 rows), empty running, late scope cancellation, Close/reopen/reload and44-table
equality. Original paging/inspection/response consumers remain intact; diagnostic
command-state assertions keep their values and wait for independent settlement.

`aiHistoryResponseRecovery.spec.js` opts in with AI_HISTORY_RESPONSE_API and
AI_HISTORY_RESPONSE_RESEARCH on a fresh owned PG production-route fixture. Dev/
build six layouts prove null/duplicate history, invalid count/gate text, null/
duplicate items, accepted-page retention, keyboard independent GET retry, command
authority, actual empty outcome, Close/reopen/reload/focus and no commands/errors.
Verify all44 complete table digests, native16/32px whole error words/bounds and
narrow forced colors/reduced motion; rerun original page/diagnostic/recovery flows.

### 7. Wrong vs correct

```javascript
// Wrong: array membership and page length do not establish usable records.
if (Array.isArray(result.runs)) setHistory(result.runs);
// Correct: fail the whole current response through the existing local read owner.
if (!controller.signal.aborted) setHistory(decodeAIHistoryRuns(result));
// Wrong: usable records can still contradict the requested run or outcome.
decodeAIHistoryItems(result, page);
// Correct inside the History item effect, after the existing abort guard.
decodeAIHistoryItems(result, selectedId, page, status);
```

`aiRunItemPages.spec.js` uses `AI_ITEM_PAGE_API` with owned
`ai_run_item_smoke_api.py`, parsed `_test` and empty-schema bootstrap guards,
real124-item terminal membership and an empty terminal run. It verifies120 failed
IDs exactly once across50/50/20 pages, failed next-page retained labels/diagnostic,
keyboard retry, Previous, outcome reset/zero/all, bounded HTTP responses,
no non-item reads while paging, no commands and full19-table equality.
Run original diagnostic/recovery files against the same owned API and verify
development/loaded source ownership; controlled503/shrink delivery does not
represent a saved-state change or provider execution.

These corpus-dependent browser cases opt in through
`AI_RUN_INSPECTION_READ_API_URL`; the chosen API must contain a terminal run with
more than50 failed items and match the frontend API target. Ordinary isolated
fixture runs skip these live-read cases when the variable is absent. Actual
verification sets it explicitly; skips are not passing flow evidence.
