# Task Control Board UI

## Scenario: Board routes and normalized Task Details

### 1. Scope / Trigger

Use this composition for `#scheduler` operations and `#crawl-tasks?task=<id>` details. React decodes and renders backend authority; it does not classify rows or inspect raw execution payloads.

Source tab interaction and stable pending-read focus follow
[Scheduler Source keyboard](./scheduler-source-keyboard.md). Keep manual
activation, orientation and panel relationships aligned with the visible tabs.

### 2. Signatures

- `#scheduler?source=<source>` renders `TaskControlBoardPage`.
- Wizard subroutes under `#scheduler/...` render `TaskControlWizard`.
- `#crawl-tasks?task=<encoded-id>` fetches `/api/crawl-jobs/tasks/{encoded-id}` directly.
- `getTaskControlBoard(source, {signal})` requests the current Board directly.
- `formatTaskIssueLabel(issue)` formats an already decoded normalized Issue for
  Task Details and Scheduler active-run warnings.

### 3. Contracts

- Decoders reject malformed required fields before state is committed.
- Automation review warnings and readiness blocking errors use the shared
  diagnostic shape `{code, message, context}`; each entry must have a
  non-empty code/message and an object context. Their server order and context
  values remain unchanged, and malformed entries invalidate the whole review or
  plan before the Wizard renders it. Diagnostic rows use occurrence-aware keys
  so repeated server codes remain renderable without React key ambiguity.
- Dispatch Plan `targets` is a required array from the backend snapshot
  contract. Missing, null, scalar, or object values invalidate the whole plan
  at `$.plan.targets`; a real empty array remains valid for plans that contain
  no detail target membership. The decoder must not coerce malformed values to
  an empty array or mutate the received payload.
- Board action `enabled` is a required boolean from `BoardActionV1`. The
  decoder preserves exact `true`/`false` values and rejects missing, null,
  numeric, string, array, or object values at the action's `.enabled` path;
  JavaScript truthiness must not enable or disable a server-owned action.
- Board `all_clear` and Task Detail listing-recovery `listing_partial` and
  `continuation_supported` fields are required booleans. Their decoders reject
  non-boolean values at the concrete response paths so an invalid projection
  cannot hide attention, mislabel partial work, or expose a continuation
  control by truthiness coercion.
- Board collection identities are unique within each rendered collection:
  `source_summaries[*].source_site`, `needs_attention[*].item_id`,
  `active_runs[*].run.crawl_job_id`, `upcoming[*].automation_id`, and
  `archived_automations[*].automation_id`. A duplicate second occurrence is a
  malformed response at that field path; the Board read does not commit a
  partial result and existing retained-snapshot/retry behavior applies.
- Audit events use `decodeTaskEvents` before accepting the current GET snapshot;
  see the audit response recovery contract below.
- Board reducers keep prior-good data on refresh failure and ignore stale request versions.
- controlError already retains requestId alongside message/code/details/stale.
  Named Scheduler read and Scheduler operation alerts render their human text
  with keyed shared RequestDiagnostic. Retained refresh wording remains intact.
  Clipboard copy starts no GET or mutation. Successful GET clears only its read
  diagnostic; an independent rejected operation and its copy feedback remain.
  Replacement IDs reset old copy state; absent IDs render no invented control.
- Board renders backend section membership/order and sends only current
  Automation commands or a fresh delete-review token with mutations.
- Task Details renders normalized authority, listing/detail workload, immutable pacing, issue/guidance, recovery, actions, and an audit-events link.
- Both Issue surfaces use the shared `controlIssueLabel.js` presentation mapping:
  infrastructure_failure -> Execution issue, session_expired -> Session expired,
  ip_blocked -> IP blocked by source, detail_unavailable -> Job detail unavailable,
  waf_challenge -> Source verification required, manual_action_required -> Manual
  action required. An explicit code, including the string0, takes priority and
  remains exact. Unknown classifications use neutral Task issue wording. This is
  presentation, not status/classification inference; exact summary/stage, audit
  and all capabilities/actions remain authoritative and unchanged. Use a Map so
  arbitrary future classification strings cannot resolve inherited properties.
- Cancellation uses the shared focus-trapped confirmation dialog, calls the existing helper, and polls at one second while status is `cancelling`; only the backend can report `cancelled`.
- Follow [page loading](./page-loading.md): skip poll ticks while the same read
  is in flight, abort current list/detail/Board reads on cleanup, and queue one
  Board refresh if an action succeeds during an existing read.
- Manual recovery keeps polling the declared Host Helper health endpoint while it
  is offline, including when the operator starts the helper outside the copy
  button flow. The `Open Verification Browser` action appears only after a
  successful health check.
- JobsDB and CTGoodJobs Task Details use the same normalized recovery panel.
  Fresh Profile is the baseline explicit resume; Reset follows
  `reset_supported`; Open Browser follows helper health; Reuse Open Browser
  follows both helper/session evidence and `reuse_open_browser_supported`.
  The panel never infers availability from raw failure text.
- Terminal detail snapshots may render normalized remaining-work diagnostics,
  but Task Details does not offer `Start detail recovery run` or synthesize a
  new one-off draft. Human verification continues through the same-task manual
  recovery panel; ordinary failed/cancelled detail work is restarted through a
  separately operator-authored run.
- Ordinary UI must not read or render raw `request_payload`, raw `manual_action`, or raw event payloads.

### 4. Validation & Error Matrix

| Condition | UI behavior |
|---|---|
| invalid Board route/source | stable unavailable/normalized route state |
| malformed Board/Task payload | decoder error; do not commit partial data |
| refresh fails after success | retain prior-good view and show stale warning |
| direct Task is unknown | render the structured detail error |
| cancellation request fails | keep dialog/action context and show the error |
| component unmounts or route changes | abort request and clear polling interval |
| CTGoodJobs profile-lock task | Render capability-gated Reset/Fresh/Open/Reuse controls; do not replace them with an ambiguous generic Resume |
| terminal detail snapshot has remaining work | Render normalized read-only counts; no recovery-run button or hidden draft mutation |
| completed listing rows are being consumed downstream | Render the backend-owned completed listing state; do not infer detail recovery from row counts |
| Issue has no explicit code | Use its readable known classification label or neutral Task issue fallback |
| Issue has explicit code0 or another diagnostic code | Preserve the exact code rather than replace it with a label |
| No Issue supplied | Render no Issue section or active-run warning |

### 5. Good/Base/Bad Cases

- Good: deep-link a Task that is absent from the current list page and load it directly.
- Base: reject a malformed Task payload when immutable Dispatch Plan authority
  is absent; do not render a historical fallback.
- Bad: select the first list row to satisfy a deep link, or reconstruct guidance from raw events.

### 6. Tests Required

- Route encode/decode plus hash back/forward and Source changes.
- Board loading, all-clear, stale prior-good, Automation list/disclosure, lifecycle/CAS, delete review, and dialog focus.
- Direct Task success/not-found, listing/detail authority rendering, safe guidance, and raw-payload absence.
- Terminal detail backlog rendering asserts that no `Start detail recovery run`
  action is present, while manual-action tests retain Fresh/Open/Reuse behavior.
- Cancellation confirmation, API failure, one-second polling, terminal behavior, and unmount cleanup.
- Scoped ESLint, focused Vitest, production build, then one complete frontend gate at parent integration.
- Existing component workflows retain exact explicit diagnostics and render the
  shared no-code label in Scheduler. `crawlIssueLabel.spec.js` covers Scheduler
  active Issue -> exact Task -> raw audit -> reload/reopen/return -> failed list
  GET -> recovery with known class, explicit string0 and unknown constructor
  class. Native six desktop/narrow100/200%root-text layouts run on both owners,
  guard commands/pageerrors and keep Issue fully in viewport without overflow.
  This is controlled API consumer evidence. The owned real executor/PG/API
  `offertodayZeroNewCompletion.spec.js` separately retains healthy/partial results,
  readable no-code error, exact nonzero diagnostic/audit, reload and GET recovery
  with unchanged persisted snapshots. Scripted Source data is not live-provider
  or browser/OS zoom evidence.

### 7. Wrong vs Correct

```javascript
// Wrong: internal classification tokens become the visible fallback label.
const label = issue.code || issue.issueClass;

// Correct: both consumers preserve explicit codes and share readable labels.
const label = formatTaskIssueLabel(issue);
```

```javascript
// Wrong: derive authority from a list row or raw request payload.
const phase = task.request_payload?.crawl_phase;

// Correct: load and render the normalized single-task projection.
const detail = await getCrawlTaskDetail(taskId, { signal });
renderAuthority(detail.run.authority);
```

## Scenario: Immediate failed-run attention dismissal

### 1. Scope / Trigger

Use this contract only for current Board attention items whose backend kind is
`failed_run` and whose backend actions include enabled `dismiss_failed_run`.

### 2. Signatures

```javascript
dismissFailedRunAttention(taskId, expectedFailureEventSequence)
```

The command posts `expected_failure_event_sequence` to the
crawl-task dismissal endpoint. `decodeBoard` maps the nullable backend field to
`failureEventSequence` and requires any non-null value to be a positive integer.

### 3. Contracts

- Render the label `Dismiss` only from the server-declared action; do not infer
  it from status, source, error text, or item ID.
- Invoke the mutation immediately. Do not open confirmation, Undo, Restore, or
  add the action to Task Details.
- Pass the exact decoded failure sequence and reload the Board after success so
  attention cards and Source counts reflect server projection.
- Reuse the Board mutation busy/error surface. A rejected stale sequence stays
  visible and must not be hidden optimistically.

### 4. Validation & Error Matrix

| Condition | UI behavior |
|---|---|
| Non-null sequence is zero, negative, fractional, or a string | Decoder rejects the Board payload |
| Dismiss succeeds | Show mutation notice and refetch the Board |
| Dismiss returns structured conflict | Keep the card and show the existing error alert |
| Other attention or active-run kind | No Dismiss action unless the backend explicitly supplies one |

### 5. Good / Base / Bad Cases

- **Good:** click Dismiss on failure sequence 7, call the endpoint once, then
  render the refreshed attention count.
- **Base:** a failed historical item with disabled Dismiss remains readable.
- **Bad:** parse sequence 7 from `item_id`, hide locally before the server
  accepts it, or reuse an old sequence after Board refresh.

### 6. Tests Required

- Decoder tests cover positive sequence, nullable non-failed attention, and
  malformed sequence rejection.
- Board tests cover failed-only label rendering, immediate API arguments,
  refetch without a dialog, and visible mutation failure.
- Run scoped ESLint/Vitest and the full frontend test/build gate.

### 7. Wrong vs Correct

```javascript
// Wrong: local-only hiding can conceal a rejected stale sequence.
setAttention(items => items.filter(item => item.entityId !== taskId));

// Correct: fence the mutation and reload the server-owned projection.
await dismissFailedRunAttention(taskId, item.failureEventSequence);
await loadBoard();
```

## Action presentation

Crawl recovery Copy/Open/Resume/Continue presentation follows
[readable recovery controls](./crawl-recovery-presentation.md), including hover,
forced colors and narrow enlarged-text labels. Capability and command ownership
remain here and in the normalized backend projection.

The Scheduler and Crawl Tasks remain separate routes under the expanded
Collection navigation group. Render `view_task` as `View task` and `view_logs`
as `View logs`. When primary and secondary descriptors repeat on the same
entity, collapse only descriptors with identical action, enabled state, and
reason code. Do not merge actions across entities or infer authorization.
The failed-attention test asserts one task button while preserving Logs and
Dismiss behavior.

## Scheduler workflow presentation

Source tabs preserve visible selection through
[native forced-color cues](./selected-control-forced-colors.md): underline only
the selected Source label while keeping its metric text and focus outline separate.
This presentation does not change Source routes, decoded state or commands.

Board cards, expanded configuration and authoring share the
[Scheduler control reflow contract](./scheduler-control-reflow.md). Keep its
bounded native controls and ordinary-word wrapping without changing descriptors
or command authority.

- Render Automations as a responsive semantic list, preserving backend order.
  Each item exposes name, lifecycle, task/scope, schedule, next run, last outcome,
  actions, and an expandable configuration/current-run summary.
- Keep all supplied actions accessible. Visually distinguish View task/Run now
  and dangerous lifecycle actions without changing server authorization.
- Disabled actions have visible explanations and `aria-describedby`; reason IDs
  include the section/item context because attention and active-run cards can
  refer to the same Task. Unknown reason codes retain a readable fallback.
- Edit routes enter `step=execution`. All wizard return paths retain the Source.
- Show the last successful refresh time and a Retry refresh action after a
  failed refresh. Normalize the cancellation polling flag to a Boolean so the
  initial empty-to-loaded transition does not start an extra fetch.
- Keep one native Board read button mounted across initial load/error and
  accepted-data refresh/retry. Loading schedules… / Retry / Refresh schedules /
  Refreshing schedules… / Retry refresh describe the current read. Pending uses
  focusable aria-disabled/aria-busy, and the handler checks boardFlightRef
  synchronously before loadBoard so duplicate explicit activation does not queue
  another read. The existing successful-action queued refresh and poll skip
  contracts remain separate. Do not add settlement focus effects: a user who
  Tabs or changes Source retains that intent. Keep accepted operations and last
  successful timestamp mounted while the named retained-refresh status explains
  that previous operations remain visible; initial loading has a distinct name.
- `frontend/playwright.scheduler.config.js` runs isolated browser journeys with
  API interception and no backend/database. Match `/api/` URL path prefixes,
  not a broad glob that also intercepts Vite's `/src/api/*.js` modules.

`TaskControlBoardPage.test.jsx` covers stable initial/retry/retained button identity,
pending focus/aria, synchronous duplicates, deliberate Tab plus success/failure,
old-source abort/finally, ordinary cancellation polls and queued action refresh.
`schedulerReadRecoveryFocus.spec.js` relays owned PostgreSQL Board GET snapshots,
controls failure/held delivery only, verifies native focus/identity/44px/pointer/
duplicate and Source/reload at1366/760/320 with100/200%root text on development
and build. Full-table equality verifies the read flow leaves persisted state
unchanged. Existing Scheduler authoring tests retain separate controlled-command
coverage. This is not live Source/provider, OS zoom or blanket AT evidence.

Diagnostic regressions additionally cover initial/retained reads, coexisting
operation errors, replacement IDs, obsolete Source failures and no-ID errors.
The shared confirmation's supplied error is also rendered inside its native
dialog; see modal-interaction.md. Keep existing reducer/controller/deadline/poll/
action/token semantics; diagnostic presentation cannot authorize command replay.

e2e/schedulerRequestDiagnostics.spec.js uses guarded owned PostgreSQL and actual
Board/Automation endpoints. Read, transition and confirmation families span six
layouts on dev/build. An explicit test setup changes an Automation to paused or
archived after the old Board read; the real Pause/Archive endpoint returns409.
Only selected successful GET deliveries become503; real conflict bodies/codes
remain intact with supplied header IDs. Copy is native keyboard/pointer clipboard
with bounded selectable IDs and44px hit targets. GET recovery preserves a
coexisting operation diagnostic. Confirmation copy stays inside native modal,
background focus is excluded, Tab stays contained and explicit Escape restores
the opener. After setup, all44 full-row table digests remain identical through
rejected commands, copy, read recovery, Source navigation and reload. Never count
the fixture's intentional external setup as a product write or recovery action.

## Scenario: Audit event response recovery

### 1. Scope / Trigger

The explicit Task audit view reads raw evidence separately from normalized Task
Details. A successful HTTP status alone does not make an event list renderable.

### 2. Signatures

`decodeTaskEvents(value)` in `boardDecoders.js` validates the renderer's projection
of `GET /api/crawl-jobs/{taskId}/events?limit=100` and returns the supplied object.

### 3. Contracts

- Require object response, array events, nonnegative integer total and object
  event rows. Consumed ID/sequence are integers and unique within the returned
  tail; a repeated identity is an invalid response at its second occurrence.
  Event type/timestamp are strings, payload is an object and a supplied
  non-null emitter is a string.
- Preserve object identity, all extra fields, payloads, event order, unknown/empty
  event-type strings and signed integral IDs/sequences. Do not add a full DTO,
  UUID, calendar, safe-integer or positive-sequence policy to this renderer seam.
  Existing `formatControlDateTime` still owns supplied date formatting.
- Count and tail are separate repository reads. Do not require total>=length,
  contiguous sequence, a known taxonomy or a client-imposed sort order.
- Validate only after the current caller's abort guard and before setSnapshot.
  Decoder failure follows the same catch/revision GET recovery as HTTP failure,
  retaining the complete previous snapshot. Never silently omit malformed rows.
- Show readable audit-specific invalid-response wording. HTTP errors keep their
  original message/diagnostic ID; local decode errors do not invent an ID.
- Keep literal event types/emitters inside the audit list at narrow enlarged
  text using inherited overflow-wrap:anywhere. Preserve exact strings and
  existing payload pre-wrap; do not truncate/rewrite tokens such as crawl.completed.

### 4. Validation & Error Matrix

| Condition | Behavior |
|---|---|
| Initial null/non-object or missing/non-array events | Named read alert, explicit Retry events, no false empty success |
| Refresh contains an unusable row/count or duplicate event identity | Keep the complete accepted events/count, readable retained-data error |
| Explicit retry returns a valid response | Replace the whole snapshot, clear error and restore Refresh events |
| Real valid empty response | Normal0/0 status and empty message |
| Obsolete malformed success after leaving/reopening | Ignore it; no error or newer-pending-state change |
| Count smaller than tail during concurrent append | Preserve both values as supplied |

### 5. Good / Base / Bad Cases

Good: keep six recorded events after an invalid mixed-row refresh, then recover
on GET. Base: a future event kind and nullable emitter remain literal evidence.
Bad: normalize unusable data to [] or commit the response before checking rows.

### 6. Tests Required

`CrawlTaskEvents.test.jsx` covers initial/retained null, invalid row/list/count,
atomic rejection, successful GET/empty recovery and superseded/unmounted reads.
`boardDecoders.test.js` covers identity, compatibility and invalid field paths.
`crawlAuditResponseRecovery.spec.js` uses owned real PostgreSQL/API success data
with explicitly controlled malformed delivery: initial/retained/mixed/count,
GET retry, all exact payloads/sequences, pending Back/reopen and obsolete success,
Source/page/reload, full-table equality and desktop/narrow100/200%root-text owners.
Forced colors/reduced motion are covered narrowly; this is not AT/OS zoom,
provider or blanket accessibility evidence. Existing diagnostic flows must pass.

### 7. Wrong vs Correct

```javascript
// Wrong: unusable success replaces the accepted evidence before rendering.
setSnapshot(result);

// Correct: obsolete replies are ignored; only a fully checked list can replace it.
if (!controller.signal.aborted) setSnapshot(decodeTaskEvents(result));
```
