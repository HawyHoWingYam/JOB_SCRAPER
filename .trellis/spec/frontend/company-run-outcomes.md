# Company run outcomes and read recovery

## Owner and authoritative data

`components/companies/useCompanyEnrichmentRun.js` owns run/item presentation.
Production run statuses are pending, running, completed,
completed_with_failures and failed. Do not invent cancellation or infer item
membership from aggregate counts. Per-item outcomes belong to their run ID.

Fresh current/exact run GETs read stored metadata and current Company identity
in one SQL snapshot; the next ordinary GET observes a committed handoff. Preserve
the existing decoded GET owner, supplied name/ID and independent list/item reads.
See the backend current-identity scenario in
[Company run contracts](../backend/company-enrichment-runs.md).

## Outcome presentation

Initial and polled non-active runs use the same persistent outcome panel.
Completed is success/green, completed_with_failures warning/amber, failed
danger/red, and unknown muted/neutral. Always include the readable status;
colour alone is insufficient. Copy distinguishes completed, completed with
failures and failed to generate/regenerate, and includes server counts/mode.
Started, retrying and empty-result notices are neutral. Terminal summaries
must remain visible alongside rejected retry commands and read errors.

## Read and command lifecycles

Keep action rejection, run-read failure and item-read failure separate. A
failed GET does not prove execution failed; expose unavailable/last-known
status and an explicit Refresh run status button. Refresh performs GET only:
discover current when no run is known; otherwise reread the displayed run
through the bounded single-flight path and retry its item read. Existing
polling stays non-overlapping and stops on terminal status.

The persistent outer Refresh run status button uses aria-disabled for combined
metadata/item loading or isCreatingRun, with aria-busy for combined read loading.
Keep it natively focusable and guard its page handler with those same values;
removing disabled without a real guard would allow another metadata refresh while
items are pending. Preserve manualRefreshRef and existing hook single-flight
guards for same-tick activation and polling. A busy generation command must also
block manual refresh without adding provider/command retries. Pending/success/
failure retains current button focus naturally; deliberate Tab/card/modal/route
departure must not trigger later restoration. Read-error copy stays independent.

Read errors retain normalized message/requestId through discovery, manual/queued
status reads, active polls, visibility resume, post-acceptance GET and item reads.
Render run and item diagnostics independently when both fail. Success clears
only its owning error; a same-run pending retry keeps existing failure semantics.
RequestDiagnostic keys follow ID so replacement failures reset Copied feedback.
Copying never invokes refresh/generation/retry commands. Keep actionError separate.

Capability-read failures retain a reason string plus requestId. Successful
capability responses clear requestId even when readiness remains unavailable;
a valid unavailable reason is not a failed-read diagnostic. Do not infer readiness
from copying an ID or successful run reads. Existing capability recovery is an
actual remount/read, not a new implicit run-refresh or command retry.

Run discovery checks cancellation, controller identity and captured run ID.
Manual reads must reject late old-run errors as well as responses. Failed
same-ID item reads retain known outcomes; only successful item reads replace
them. Terminal reconciliation removes stale pending/running items. A newly
acknowledged run ID clears old membership/errors synchronously; never display
the previous run's failed item as a member of its retry until the retry's own
item records arrive. Unmount cancels owned reads.

### Slow item reads and settled polling

Routine two-second metadata polling waits while `isLoadingRunItems` is true. A
successful metadata GET replaces `currentRun` and therefore replaces its item
effect; polling without this gate can abort the same slow bounded item request
at every tick. Include item loading in the existing polling guard/dependencies,
then start the normal two-second timeout after item settlement. Preserve metadata
single-flight, hidden pause, terminal stop and accepted-ID item scope.

`pendingVisibilityRunRef` records one current active run ID on a real hidden-to-
visible transition. If items are pending, let that read complete, fail or reach
its existing client deadline; then consume the pending ID once through ordinary
`refreshCurrentRun({runId, queueAfterInFlight:true})`. Idle resume stays immediate.
Hide, new run ID, non-active status and unmount discard the pending resume. This
ref owns scheduling only, never accepted run/item data or command readiness.
An old item finally cannot release newer loading or trigger another run's resume.

Explicit Refresh, accepted list-ID replacement and acknowledged new command/run
retain their existing cancellation/replacement semantics. Slow ordinary polling
must not prevent these real ownership changes. Keep errors/diagnostics and saved
outcomes through same-scope failure. Successful empty/null visible ID scope does
not wait for an item read and does not prevent aggregate run polling.

Good: a six-second current item GET completes once, then the next metadata GET
starts two seconds later. Base: failed/malformed/timed-out item settlement releases
polling; a real visible transition refreshes once after settlement. Bad: each
metadata tick aborts and restarts items, or visibility resume bypasses pending
items and repeats the same starvation. No second timer, item endpoint, request
queue, guessed membership or automatic mutation retry is introduced.

`CompanyItemPollSettlement.test.jsx` covers held initial/post-poll reads,
success/error/invalid/deadline, exact cadence, deferred/idle visibility resume,
hidden disposal, real accepted-ID replacement, old success/failure/invalid after
new command ID, metadata single-flight, terminal/empty, explicit replacement,
StrictMode and unmount. Preserve original Company polling/recovery/command tests.
`companyItemPollSettlement.spec.js` uses owned production public HTTP/PG saved
terminal data with declared delivered active status, holds/503 and real client
deadline. Native focus/detail/saved evidence, list scope/late cancellation, empty
scope, terminal/reload and full44table equality are separately asserted. Dev/build
six width/text layouts include narrow forced colors/reduced motion. Visibility
events and clock are controlled; no real tab cadence, worker/provider latency or
AT speech is inferred. Original read/mutation consumers run on their correct
separate fresh fixtures; no existing assertion is removed.

## Saved descriptions

Saved usable Company descriptions remain the AI Description during queued,
running and failed replacement attempts. Render latest item failure separately
with its actual bounded error and a retained-description explanation. Without
saved content, show an explicit missing-content message. A failed replacement
never changes the saved description or timestamp in the backend contract.
Company Detail exposes that supplied saved-description time through the validated
absolute evidence contract in [Company browse reflow](./company-browse-reflow.md).
Its value belongs to saved content, not the latest attempt or list refresh. Missing
legacy timestamps remain explicitly unavailable; no metadata/run-time substitution.

## Verification

`CompanyRunOutcome.test.jsx` covers distinct tones/copy including unknown,
initial read recovery, same-ID item retention, saved content during failure and
execution, and superseded manual-read errors. Existing CompaniesPage tests
cover polling, cancellation and new-ID item isolation. Company smoke browser
tests exercise production PostgreSQL/API/services with deterministic external
LLM responses: success, failure/capability rejection/accepted retry, partial
outcome, controlled read delivery failures, no POST during refresh, and exact
persisted-state equality. Loaded-owner read recovery is separate and checks
desktop/narrow detail rendering. Smoke startup requires empty `_test` databases.

Company startup controls are rendered while the independent list read is pending.
Finding a label/heading/run summary does not establish list or native control
readiness. Before authoring Mode/Run size, waitFor the specific control toBeEnabled;
before asserting loaded rows, await the actual card. userEvent.selectOptions on a
disabled select returns without changing its value. Waiting for another control
later cannot replay that ignored selection. Preserve exact confirmation text,
dismissal without POST and confirmed mode/size/body assertions; do not bypass the
native disabled gate or stabilize with sleeps/retries/longer timeouts.

CompaniesPage's stale-item fake-clock case owns an explicitly deferred initial
list body, observes Loading, releases that body inside act and advances the actual
2100ms polling window with advanceTimersByTimeAsync. Counting Promise.resolve
ticks does not establish response acceptance. Terminal run summary and initial
list read are independent; await native availability after both have settled.
Pending-body success/invalid-body cases retain exact Regenerate/73 confirmation
and one POST. A failed list does not redefine globally scoped run authoring.

companyCommandReadiness.spec.js holds actual owned-PG list delivery on dev/build
at1366/760/320px100/200% text, for success and controlled503. Assert pending native
gates, later list draft, dismissal full44-table equality, exact confirmed command,
that exact run's persisted terminal/items/saved timestamps and unchanged41tables.
Hold every StrictMode replacement until release. A prior terminal summary with
equal counts does not prove the new command finished: read its exact receipt ID.
Original Company mutation workflows need a separate fresh default cohort; do not
run fixed seed-description assertions after the readiness workflow replaces them.

The CompaniesPage polling-recovery regression owns its fake clock and holds the
third status GET until the test releases it. Keep the real 2000 ms cadence: after
the second GET fails, assert the exact read error and retained current Company;
advance 1999 ms without another GET, then 1 ms to begin recovery. Advance two
more polling periods while recovery is pending and require the same single GET
and retained feedback. After releasing terminal success, assert cleared error,
the exact summary, one list refresh, one generation POST and no later status
poll. Unmount before restoring real timers. Accelerating polls to 25 ms while
awaiting a transient DOM error introduces an observation deadline: the successful
next poll can detach the found error before the assertion. Do not stabilize this
case with sleeps, retries, timeouts or production cadence changes.

Company card/control/one-location detail presentation follows
[Company browse reflow](./company-browse-reflow.md). Keep readable narrow text
and scoped pagination without changing these run/Description ownership rules.

[Company list recovery](./company-list-read-recovery.md) retains successful list
rows and open details through independent list read failures. A successful run
command does not clear that list error; recovery is an explicit bounded GET.

## Scenario: generation scope before execution

### 1. Scope / trigger

Authoring controls appear beside list search/status/page. New runs select
globally; explain that scope before execution even when the list shows zero rows.

### 2. Signatures

`Company description runs` is a named native section. Mode describes scope and
mode help; Run size describes scope and quantity help; the create button describes
all three. Keep accessible names and the exact existing command payload:
`{mode, requested_limit, regenerate_confirmed, web_search_enabled}`. New commands
do not submit q/status/page or infer IDs from visible cards.

### 3. Contracts

- Scope states eligible Companies across the saved collection; list search,
  status and page do not limit a new run. Generate names oldest-created missing
  descriptions; Regenerate names saved descriptions, missing update times first
  and then least recently updated. Backend remains selection owner.
- Run size is an upper bound on the frozen eligible cohort; actual count may be
  smaller.50 remains default; larger positive quantities remain supported.
  Keep no-max native input and positive-whole-number validation.
- Native Regenerate confirmation uses the validated upper bound, singular/plural
  Company wording, global scope, saved-description eligibility and replacement
  on successful items. Dismissal performs no POST and preserves draft/list/run/
  description state. Do not add a Generate confirmation.
- Failed retry has separate visible/associated help: only failed Companies from
  the displayed run, using saved mode, run size and Web Search choice. It never
  selects a new global cohort or uses current authoring fields/list filters.
- Guidance wraps at native --text-sm; section title uses --text-base. Mode select
  has42px minimum height; Run size retains40px and action48px. No new tab stops,
  tooltip dependence or live announcements.

### 4. Validation / error matrix

| Trigger | Required result |
| --- | --- |
| Empty filtered list before either mode | Full global scope and associated control help |
| Request5 with2 eligible outside shown results | Exact2 global IDs; requested_limit remains5 |
| Regenerate1 with legacy null time | Original saved-description Company selected first |
| Dismiss confirmation | No command; all owned row digests unchanged |
| Accepted generation with later query draft | Applied list scope and unapplied draft retained |
| Failed retry | Original failed IDs/intent; separate local scope description |
|320px/200% text | Full words, native14→28px and bounded controls/main |

### 5. Good / base / bad

Good: zero-visible search still describes and starts the global missing cohort.
Base: default50 is an upper bound, without a guessed eligible preview count.
Bad: infer list membership for a global command or describe failed retry as
selecting all current eligible Companies.

### 6. Required tests

CompaniesPage regressions cover both modes from an empty filtered list,
associated quantity/scope, confirmation73/cancel/payload100000 and distinct retry
help. `companyGenerationScope.spec.js` opts in via COMPANY_GENERATION_SCOPE_API
to four consecutive fresh default3-Company canaries: dev desktop/narrow, then
loaded desktop/narrow. Assert actual PostgreSQL Generate5→2, Regenerate1,
exact frozen IDs, all44-table cancellation/read digests, saved replacements,
draft/filter retention, modal return and full words/native text/control geometry.
Reuse guarded Company snapshot wrapper/tracked route owner; run original3
generation/capability-rejection/retry/partial consumers separately on their own
default cohort. Only external LLM output is deterministic.

### 7. Wrong / correct

Wrong: add q/status/page to a generation command to match adjacent UI.
Correct: preserve backend selection authority and explain full scope before
execution; describe failed retry using the displayed run's saved intent.

## Scenario: accepted visible item-read scope

CompaniesPage supplies companyIds from accepted listSnapshot rows; null means
unknown and [] means known empty. Hook deduplicates/sorts IDs into a stable
itemScopeKey and appends repeated company_ids to GET /enrichment-runs/{id}/items.
Page currently supplies at most25 IDs. Unknown/empty scopes issue no item GET,
never an omitted-scope full fallback; global run aggregate reads remain separate.

Run items belong to both run ID and accepted visible identity scope. Changing
scope aborts effect-owned read, clears that scope's old error and prunes previous
outcomes to still-visible IDs. Same-scope pending/failed reads retain outcomes.
Late success/error/finally of an old scope must not replace results, expose an
obsolete diagnostic or clear current loading. Stable IDs avoid reloading merely
because a successful list GET supplied new row objects. New run ID retains its
existing synchronous projection clearing; terminal reconciliation stays intact.

Pending/failed changed list reads keep prior accepted rows/IDs/open detail and
their failures reviewable. Item GETs must follow those accepted IDs rather than
requested q/status/page or later input draft. Successful empty list removes item
scope but does not claim global run empty or remove aggregate failed counts.
Refresh run status still does bounded GETs only; commands retain global/frozen
membership. Do not infer queued/failed membership from aggregate counts.

CompaniesPage tests assert initial unknown/empty no GET, exact accepted IDs,
retained failure/detail/draft, same-run page response/error cancellation and old
run-ID cases. `companyRunItemScope.spec.js` opts in via COMPANY_ITEM_SCOPE_API to
four consecutive fresh populated canaries (dev/loaded desktop/narrow): actual
5000-item full read versus scoped<=25, page1/page2/query/zero, list/item503/read
retry, late old-page503, running polls/native detail/return/draft and all44-table
read-window equality. Native route patterns that intercept item reads must
match optional query parameters; full direct API membership assertions remain
unscoped. Original generation/capability/retry/partial and global-scope consumers
must pass with their held-delivery/assertions retained.

For an item-read failure window, keep controlled delivery failing until the
accepted read reports its error, then restore successful delivery before explicit
retry. A terminal manual refresh can update currentRun, reload accepted list rows,
then advance itemsRefreshRevision; a one-shot failure may belong to an item effect
that is cancelled before the final accepted read. Scope assertions identify the
Showing result label explicitly because pending reads also render Requested.
Await the held obsolete route callback's fulfillment before asserting its error
did not enter the new scope; tracked route ownership still drains at teardown.

## Scenario: unusable successful run and item reads

### 1. Scope / trigger

Use companyRunResponses when HTTP200 discovery/exact-status or accepted visible
item reads cannot supply their consumed presentation facts. HTTP success is not
snapshot acceptance. Keep the existing hook/GET owner, UI and error recovery.

### 2. Signatures

`decodeCompanyRunResponse(payload, {allowNull, runId}) -> original payload`
`decodeCompanyRunItems(payload, runId, companyIds) -> original items array`

### 3. Contracts

- Discovery alone accepts exact null as no known run. Exact GET must identify
  the requested run. Require an object/nonblank string ID/status and four actual
  nonnegative safe integer total/pending/completed/failed counts; never coerce
  strings or invent zero. Counts remain independently supplied facts, without a
  new arithmetic snapshot invariant. Unknown nonblank run statuses retain the
  existing neutral Unknown presentation, never default to Pending.
- Supplied current_company_id/current_company_name/mode/error_message are
  nullable or string; Web Search, when supplied, is boolean. Preserve legacy
  omission of optional metadata. Do not invent constraints on unused requested
  limit, item position/ID/extra fields or date evidence owned by its formatter.
- Check current mounted/controller/signal/run identity before run decoding and
  updateCurrentRun, terminal reconciliation or Company list reload. Item effect
  still owns its accepted visible IDs/run/signal; aborted reads never decode
  into accepted outcomes. Late response/error/finally cannot affect new scope.
- Scoped items require a real array and every row an object with unique nonblank
  Company ID from requested accepted IDs, nonblank status and nullable text
  error. If run_id is supplied, it must match the requested run. Missing/mixed/
  duplicate/wrong-run/outside-scope bodies fail wholly; no row dropping, string
  identity coercion or missing items as successful []. Actual [] remains valid
  empty visible membership and cannot erase global aggregate failures.
- Decode failures use existing normalized run/item errors, retaining the last
  known run, same-scope failures, saved description/time, current native detail
  and later list draft. Explicit Refresh run status performs GET only. Success
  clears its own error; successful empty/new scope/new run retains prior isolation
  and terminal reconciliation rules. No invented diagnostic ID for a local
  decoder failure; actual HTTP/transport errors keep original IDs.
- These helpers own GET reads only. Current Company POST receipt acceptance and
  unknown command outcomes remain a separate lifecycle boundary, not implicitly
  fixed by this decoder. Do not infer failed execution or replay a command.

### 4. Error matrix

| Response | Expected acceptance/recovery |
| --- | --- |
| Exact null discovery | No known run, successful read |
| Invalid discovery or exact null/wrong ID/count/type | Unavailable/last known status, retained snapshot, GET retry |
| Missing/null/nonarray items or any damaged row | Retain complete old scoped outcomes and saved content |
| Actual empty scoped items | No visible run members; aggregate run stays meaningful |
| Superseded damaged run/item read | No current error, data or loading change |
| Valid future status/legacy metadata/unconsumed fields | Original values and existing neutral/date fallback |

### 5. Good / base / bad

Good: item HTTP200 body loses items; its previous failed Company and saved
description remain reviewable until a current successful GET. Base: a filtered
Company not in the run returns actual empty membership while global failed count
remains1. Bad: missing items becomes {}, damaged counters become0 or a wrong
exact ID clears old failures and claims a different run was read.

### 6. Required verification

CompanyRunOutcome regressions cover the five causal old-code failures, mixed
whole rejection versus genuine empty membership and old damaged run after new
retry ID. Direct companyRunResponses tests cover all consumed boundary types,
original identity/values and complete scoped membership. Preserve original
CompaniesPage polling, scope/race, partial/unknown/focus/diagnostic tests.

companyRunResponseRecovery.spec.js requires COMPANY_RUN_RESPONSE_API and a fresh
owned PostgreSQL canary. At1366/760/320px and100/200% text on dev/build, damage
only actual read delivery; initial unavailable -> current real run, ten damaged
metadata/item shapes -> retained partial outcome/failure/native saved detail/
Escape return -> explicit GET recovery, later draft and actual no-membership
filter pass. Compare all44 complete table digests, commands0/errors0 and main/
whole-word bounds. Narrow200% includes forced colors/reduced motion. Run original
Company generation/rejected capability/accepted retry/partial browser consumers
on their own default owned cohort, with only external extraction controlled.
Retain exact database/API/port/config/output cleanup and source/journal hashes.
This is scoped Chromium/application evidence, not external-provider/full-backend/
whole-product AT/OS zoom certification.

### 7. Wrong / correct

Wrong: buildRunItemsByCompanyId(payload.items || []), raw status commit or guard
only individual render fields after the snapshot has already changed.
Correct: verify current owner, decode complete consumed run/scoped items, then
use the existing acceptance/reconciliation; current catch retains prior evidence.

## Scenario: unconfirmed Company commands

### 1. Scope / trigger

Create and retry commit before HTTP response delivery. Both may acknowledge an
existing active run; a retry receipt need not identify a different run from its
source. Lost delivery cannot prove rollback. Company commands use the shared
private useRunCommandRecovery lifecycle, with domain receipt/read adapters in
useCompanyEnrichmentRun and separate run presentation ownership.

### 2. Signatures

`decodeCompanyCommandReceipt(payload, kind) -> original valid receipt`
`useRunCommandRecovery({storageKey, sendCommand, reviewCommand, onAccepted, onRejected})`

Company storage is company-enrichment-command-review:v1; it contains only
version/kind/sourceRunId/optional returnedRunId/submittedAt/normalized error.
Store the minimal descriptor before dispatch. Never persist the command body.

### 3. Contracts

- Each explicit POST uses apiFetchJson's complete-body15s deadline and no
  automatic retry. A synchronous mounted/current operation ref excludes duplicate
  command/check activations before React rerenders. Unmount aborts transport;
  its descriptor survives and late delivery cannot erase restored review.
- Create alone accepts exact `{status:'empty',run:null}` as no eligible work,
  keeping previous known run evidence. Other receipts require nonblank ID, known
  Company lifecycle status and actual nonnegative safe-integer total_items.
  Do not constrain unused card fields, require retry ID inequality, or insert
  raw receipt data into currentRun. Receipt copy acknowledges ID/count without
  claiming that a new run was created or that execution succeeded.
- Valid receipt acceptance rereads its exact ID through the current discovery
  owner and complete run GET decoder. Its failure is a separate run-read error,
  not unconfirmed POST delivery. Retain the acknowledged ID for explicit status
  recovery and block another command until that GET succeeds. New-ID item
  projection clearing and scoped stale-response isolation remain unchanged.
- 400/404/409/422 retain actual route rejection/diagnostic and release submission.
  Transport/body/timeout/5xx/damaged200 retain uncertainty across same-tab reload.
  Block generation/retry until explicit successful review and acknowledgement;
  saved list/detail/copy and ordinary GET recovery remain usable. Storage write
  failure keeps memory recovery and honest reload guidance; corrupt context
  remains unresolved. This does not promise cross-tab synchronization.
- Explicit Check always starts a fresh current-run GET, plus exact returned or
  source target when known. Use existing GET decoder; any failed/unusable read
  blocks acknowledgement. Actual current null or exact404 is visible evidence
  with causal limits, never proof of prior rejection. Successful matching records
  do not prove which request created them; a timed-out command may still finish.
- A terminal run discovered by review rereads Companies through the existing
  accepted list query/status/page owner. Otherwise a completed replacement can
  leave a stale saved description in detail indefinitely. Preserve later input
  draft; list errors retain their independent snapshot and recovery semantics.
- Check is focusable with aria-disabled/aria-busy and synchronous duplicate guard.
  Later focus wins. Only explicit acknowledgement after current successful review
  clears uncertainty, handing its own disappearing control to persistent Refresh.
  Ordinary Refresh cannot acknowledge a command. Existing active-run/read-error,
  global selection, Regenerate confirmation and frozen failed-retry gates remain.

### 4. Error matrix

| Outcome | Required behavior |
| --- | --- |
| Valid receipt/existing active ID | Acknowledge; exact decoded GET supplies run |
| Exact empty create | Existing no-eligible message; retain known prior run |
| Known route rejection | Actual reason/diagnostic; no uncertainty or replay |
| Lost/malformed/5xx/deadline | Retain records/minimal descriptor; block commands |
| Failed/damaged/deadline check | Keep uncertainty; no acknowledgement |
| Current null/exact404 | Current absence plus causal warning; no invented failure |
| Terminal review | Current saved description GET under accepted list scope |
| Same-tab reload/unmount late receipt | Restore before commands; ignore obsolete delivery |

### 5. Good / base / bad

Good: real retry completes but browser loses its receipt; Check shows the real
completed current run and failed source, rereads the saved replacement, then
explicit acknowledgement restores ordinary gates with no second POST.
Base: an existing active run is acknowledged, then its exact GET owns presentation.
Bad: timeout reports execution failure, malformed receipt poisons currentRun, or
ordinary Refresh silently clears unknown-command context.

### 6. Required verification

CompanyCommandRecovery covers malformed create/retry, synchronous duplicates,
real body command/check deadlines, exact404/null causal warnings, session restore,
write failure/corruption, late unmounted acceptance, retained exact-GET failure,
terminal saved-description reread and owned focus. Direct receipt tests preserve
original empty/existing-active values and reject unusable consumed facts. Preserve
original Company polling/item scope/diagnostics and AI command/Page/History tests.

companyCommandOutcomeRecovery.spec.js opts in with COMPANY_COMMAND_API/RESEARCH.
Owned actual PostgreSQL/API/services, deterministic external LLM output only:
lose committed create/retry receipts, reload/failed fresh review, pending native
pointer/Enter/Space/direct duplicates/later focus, GET-only explicit acknowledgement,
actual frozen membership/failure retention/success publication. Dev/build six
width/text layouts include320200 forced colors/reduced motion, whole words,
native14/28px44px targets and bounded main. Exactly two commands/two runs/items,
all44 complete table digests unchanged outside Companies/run/item write set.
Original Company mutation consumers require a fresh default database per project;
AI original browser fixtures are intercepted regression evidence, not worker
execution. Retain exact database/API/port/config/output cleanup and failed pilots.

### 7. Wrong / correct

Wrong: setCurrentRun(rawPOST), convert lost delivery to definite failure or reuse
AI's new-retry-ID invariant for Company endpoints.
Correct: confirm only consumed receipt facts, decode exact/current GETs under
their existing owner, retain uncertainty and require informed acknowledgement.
