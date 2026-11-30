# AI Enrichment Operations Console

## 1. Scope / Trigger

Use this contract when changing `AIEnrichmentPage`, its API payloads, run cards, polling, or filtered-run persistence.

## 2. Signatures

- Overview fields: `pending_jobs`, `manual_pending_jobs`,
  `needs_job_description`, `ai_eligible_jobs`, `active_runs`, `failed_jobs`.
- Console reads: `GET /api/ai/overview` and
  `GET /api/ai/runs?monitor=true`; monitor payload requires `runs: []`.
  Legacy `running_runs` and `failed_items` remain compatible, but failed items
  describe attempts rather than distinct Jobs.
- Monitor run additions: `cancelled_items`, `excluded_items`, `excluded_details`, `stop_requested_at`; `stopping` is active.
- Storage key: `ai-enrichment-filtered-run:v1` stores ordinary filters and limit only.
- `Selected filters` is an always-visible named region for retained Origin,
  Source Classification and Source Subclassification array conditions.

## 3. Contracts

- Render exactly one compact metric strip and two monitor slots.
- Preserve accepted Monitor server order when resolving those slots. The service
  selects oldest active first and latest terminals by completion/creation/ID;
  creation-time or ID re-sorting can incorrectly label a run `Latest Run`.
  This does not change the separate History list's ordering owner.
- Always render a native `Refresh AI console` / `Retry AI console` action,
  including when both initial reads fail. It uses the existing coordinated,
  coalesced GET owner with an eight-second deadline per read; it never repeats
  a run command or resets filters, preview signatures or mutation receipts.
- Keep manual recovery focusable while pending with aria-disabled/aria-busy;
  guard synchronous owner and rendered pending state before dispatch. Repeated
  mouse/Enter/Space/programmatic attempts never queue manual reads. Busy lasts
  until both streams settle, with readable pending colors, wait cursor and the
  existing native focus outline. Settlement never reclaims intentional focus.
- An accepted manual console recovery suppresses initial selected-history
  heading focus on its late mount (`focusInitialSelection=false`). History
  considers each selected ID once; later changed IDs still focus their heading.
  Its default initial deep-link focus remains true. Do not couple this policy
  to DOM classes or suppress explicit run navigation.
- Overview and monitor independently report Loading, Refreshing, Current,
  retained Stale or initially Unavailable, with last-successful timestamps.
  Each read settles immediately, even while the other is pending. Retain prior
  values/cards through refresh and failure. Keep periodic status metadata quiet
  (no live-region polling announcements); aggregate errors name their owner.
- Missing/null/blank/boolean/array/nonfinite/negative/fractional counts display
  `Unavailable`; supplied nonnegative integer numbers or numeric strings retain
  their value, including zero. Unknown active count cannot enable commands.
  Pending needs initial enrichment or evidence refresh and excludes reserved
  Jobs. Failed Jobs have no recorded enrichment and their latest attempt failed;
  legacy failed items are labelled `Failed attempts`, without deduplicating them.
- Launch requires current overview and monitor, supplied zero overview active
  count, no observed active run and the existing current preview/acknowledgement
  conditions. Monitor Retry requires current overview/monitor and no active run;
  monitor Stop requires current monitor data. History retains its independent
  selected-detail authority and receives unavailable/pending overview authority
  as busy. A stale monitor alone does not invalidate fresh selected history data.
- Exactly two slots distinguish an unknown monitor read from successful empty
  slots. An empty slot does not prove there is no persisted history. Visible
  polling continues for a missing bootstrap stream or activity observed by
  either overview or monitor; pause while hidden and avoid overlapping reads.
  Keep cancellation, controller identity and queued post-command refresh intact.
- Visual order is Run Monitor before Filtered Run on desktop and narrow screens.
- A populated card shows/copies UUID; retry is card-local and only for failed/completed-with-failures.
- The displayed dimension is Origin: JobsDB, CTgoodjobs, OfferToday, and Manual
  Entry. The compatibility request/storage field remains `source_sites`.
- External origins cascade Origin -> Source Classification -> Source
  Subclassification, remain searchable, and clear hidden invalid selections.
  Manual-only scope hides both Source classification controls and never creates
  a fabricated Source path.
- Retain every Origin supplied by filter options even when its classification
  arrays are empty. Source-only selection preserves exact `source_sites`, can
  preview/create a scoped run, and does not require all-pending acknowledgement.
  Empty Source taxonomy controls show no choices; Manual-only controls remain
  hidden. An empty taxonomy never turns an explicit Origin into global scope.
- Preview is debounced and aborts stale requests. Launch displays `effective_item_count` and is disabled for loading/error/zero/active/submitting.
- Preview also displays `excluded_item_count` and grouped `excluded_items` details (source category ID/name, count, reason); excluded jobs are not included in the launch count.
- Every exclusion deep link carries the detail's source-qualified
  `source_classification_id` as the Governance filter when the current AI
  filter is empty; the backend derives that detail from the preserved Source
  Classification Path root and uses legacy Job scalar fields only as a
  display fallback. The human-readable name remains display-only metadata. The
  link also carries the bounded `job_ids` and stable exclusion `reason` so a
  large batch is not expanded back to the entire pending source scope.
- Terminal `completed_with_exclusions` is an attention state, not a provider failure. Settled progress is `completed_items + failed_items + cancelled_items + excluded_items`; excluded items never enable retry.
- Run creation may return `execution_result = "no_supported_items"` with `run_status = "completed_with_exclusions"`; the monitor still renders the persisted exclusion report.
- All-pending acknowledgement never persists and requires a consequence-focused confirmation. Stop confirms in-flight work may finish.
- Storage remains `ai-enrichment-filtered-run:v1`; only filters and limit persist.
  Legacy-key reads may migrate to v1, but transient acknowledgement never does.
- Persisted filters own explicit scope; filter-option metadata owns current
  pending choices and labels. Missing metadata does not prove an unsupported
  Origin or invalid classification: completed/reserved work may remove choices.
  Hydration and metadata loading/success/error must not prune explicit conditions.
- Decode filter-option HTTP 200 responses before committing them: `sources` is
  required to be an array, every source needs a nonblank `source_site`, and
  supplied classification/path/subclassification containers and members must
  retain object/array shape. Valid empty and legacy partial classification
  records remain compatible. A malformed response keeps the prior hierarchy
  and explicit selections, reports the existing filter-choice read failure,
  and offers a GET-only retry; it never becomes an empty scope or reaches
  preview/creation state.
- Show every retained array condition in the Selected filters region, including
  when a selector search hides it or Manual-only scope hides classification
  controls. Use current qualified labels when available and raw IDs otherwise;
  absent Manual still displays Manual Entry. Mark `Not in current choices` only
  after successful metadata load, never while loading or showing an error.
  Summary labels use the complete current hierarchy independently of selector
  cascades, including retained values outside the selected Origin/parent scope.
- Each summary Remove action removes only that value from that field, preserves
  other conditions/dates/limit and clears transient all-pending acknowledgement.
  Descendant conditions remain explicitly selected until separately removed.
  Existing selector cascades still apply to authored Origin/parent changes.
  Removing the last condition requires fresh acknowledgement before an unscoped
  preview; old preview signatures cannot enable launch after removal.

## 4. Validation & Error Matrix

- Filter-option failure -> retain prior options if present and show degraded feedback.
- Malformed filter-option HTTP 200 -> treat it as a read failure at its concrete
  response path, retain prior options/selections, and recover only through the
  explicit GET retry; do not issue preview or run commands.
- Both initial console reads fail -> named unavailable states, no fabricated
  metrics/empty history, explicit GET recovery.
- Refresh fails -> retain prior counts/run identity/timestamps, mark only the
  failed stream stale, disable commands that require its current authority.
- Monitor `runs` is absent/non-array/contains unusable consumed records or
  overview is null/non-object/array ->
  failed read, not a successful empty/zero response; GET recovery retains scope.
- Successful overview with missing active count -> readable partial metrics,
  unavailable active count and blocked launch/retry until a supplied fresh count.
- Preview failure -> retain controls, disable launch, and do not guess a count.
- `409 active_run_exists` -> show active run ID and refresh monitor/overview.
- `409` with a safe string readiness detail from `POST /api/ai/runs` -> show
  that detail, tell the operator to configure and successfully test the Jobs
  profile before retrying, and link to `#settings`; do not weaken the backend
  readiness gate.
- Storage read/write failure -> fall back to in-memory defaults; operations remain usable.
- Missing/null/non-array legacy exclusion container -> retain the count/status
  and render an empty detail list. A supplied array with an unusable member fails
  the whole monitor read and retains prior accepted cards. Never reinterpret
  exclusions as failures.
- A large bounded exclusion deep link keeps its exact Job IDs; never widen an
  empty or stale scope into the global Review queue.
- Explicit Manual-only Origin with no Source classifications -> submit
  `source_sites: ["manual"]`; never normalize it to an empty/all-pending filter.
- Explicit supported Source with no Source classifications -> retain that
  `source_sites` value and submit empty classification ID arrays with
  `all_pending_acknowledged: false`.
- Stored supported-but-absent Origin -> show its retained removable selection and
  preserve the exact scoped preview, including zero; never broaden automatically.
- Stored unknown Origin rejected by preview -> keep the value visible/removable
  with the API error; removing it preserves the remaining exact scope.

## 5. Good / Base / Bad Cases

- Good: preview says 12 match/12 effective and button says `Run 12 filtered jobs`.
- Good: preview says `14 match · 12 will run · 2 excluded` and lists `Farming (offertoday:113000)` with its reason.
- Good: Manual Entry alone shows Manual pending and Needs job description
  metrics while Source Classification controls are absent.
- Good: JobsDB alone has no classification choices, previews one eligible Job,
  and launches that scoped Job without an all-pending confirmation.
- Good: completed JobsDB work leaves no pending choices. Reload retains a visible
  JobsDB selection and previews zero; explicit removal requires acknowledgement
  before selecting all pending work.
- Base: a successful monitor read with fewer than two qualifying runs renders
  accessible empty slot cards.
- Good: overview settles first and shows Current; monitor remains Refreshing,
  retained cards remain visible and launch stays disabled until monitor settles.
- Good: initial console503 recovers by keyboard GET retry with the same exact
  JobsDB filters/limit and unchanged persisted runs.
- Bad: `Number(overview?.active_runs || 0)` turns unknown authority into zero,
  or `payload.runs || []` turns an unavailable monitor into empty history.
- Bad: a detached retry button that silently targets whichever failed run happens to be newest.
- Bad: rendering `completed_with_exclusions` through the failure summary or offering `Retry failed jobs (2)` for two excluded items.

## 6. Tests Required

- Assert compact metrics, two-slot combinations, empty slots, UUID copy, inline retry, Stop/Stopping, and cancelled summaries.
- Assert server-selected terminal order when an older-created run completes later
  and when creation time is missing or IDs oppose the server order. Keep unique
  IDs and original decoder objects; do not repair a duplicated response locally.
- `aiMonitorSelectionSnapshot.spec.js` opts into `AI_MONITOR_SNAPSHOT_API` against
  an owned guarded PostgreSQL/API. Twelve dev/build cases at1366/760/320px and
  100/200% root text prove actual completion during selection, accepted unique
  pre-commit slots, next-read completed state, retained pending/503, native GET
  retry, exact inspection/hash/persisted scope and reload. Record43-table
  equality during the sole intentional transition and44-table equality through
  later recovery; preserve original Monitor/History/paging consumers.
- Assert option cascade, stale-preview cancellation, normalized create payload, persistence/Reset, all-pending safety, and 409 feedback.
- Assert Manual Entry round-trip through v1 storage, Manual-only control hiding,
  explicit scoped payload, user-authored cascade cleanup, and storage
  read/write failure fallback.
- Assert supported absent/unknown Origins and both missing classification levels
  remain visible/removable through searching, Manual-only hiding, metadata
  loading/failure/retry and persistence. Individual removal preserves all other
  conditions/dates/limit; final removal clears a prior acknowledgement and old
  preview. Mixed known/missing values retain exact create payloads after recovery.
- `aiFilterSelectionWorkflow.spec.js` uses the real Source AI canary to prove
  persisted missing classifications keep preview empty until individually
  removed; exact Origin-only run membership, actual worker publication, desktop/
  narrow wrapping, completed-Origin reload and no unsolicited unscoped preview.
- Parameterize pathless Origin launch across JobsDB, CTgoodjobs and OfferToday;
  assert explicit `source_sites`, empty classification IDs, no all-pending
  acknowledgement and no global-scope confirmation.
- `aiOriginWorkflow.spec.js` verifies source-only option metadata and the real
  API/PostgreSQL/Redis worker flow through scoped preview, run membership,
  successful monitoring and current Job Detail intelligence.
- Preserve active polling, visibility pause/resume, degraded partial refresh, production build, desktop two-column and narrow monitor-first checks.
- Assert both-initial-failure GET recovery, independent settlement, retained
  pending/stale cards/timestamps, disabled duplicate refresh, missing/invalid
  counts versus actual zero, legacy attempt labels and malformed monitor arrays.
  Assert exact persisted filters and no mutation POST during recovery.
- Assert manual recovery semantic busy state, native focus and no duplicate/
  queued reads through either pending stream; intentional later Tab wins.
  Initial selected-run recovery must not let late History mount steal focus;
  retain default deep-link focus and later explicit selected-ID heading focus.
- `aiConsoleReadRecovery.spec.js` explicitly opts into actual PostgreSQL/API
  reads with `AI_CONSOLE_READ_API`; controlled response-delivery503/missing
  fields/arrays exercise recovery at1366/760/320px and100%/200% root text. Check
  complete text ranges, whole words, bounded main/document width, native14/28px
  refresh text and44px target, exact previews and unchanged public run history.
- The same browser file covers pending native pointer/Enter/Space/direct-click
  attempts in six layouts and320px200% forced colors/reduced motion. Actual
  retained monitor identity, exact inspection hash/storage, independently gated
  settlements and late-focus ownership remain bounded read-only checks. Its
  initial503 recovery now includes an actual preselected run and late mounting.
- `manualAIWorkflow.spec.js` with `AI_CONSOLE_RECOVERY_CANARY=1` uses an owned
  `*_test` database and real Redis/outbox/worker pipeline: edit Manual facts while
  the deterministic extractor is held, reject old evidence, recover console
  GETs without another run, explicitly retry and publish current evidence only.
  The external extractor and runtime gate are controlled; do not claim external
  provider coverage. Direct PostgreSQL terminal records and owned cleanup are
  separate evidence from public read-only browser checks.
- Assert `completed_with_exclusions` shows excluded metrics/details, reaches settled progress, and has no retry action; assert preview details preserve source IDs/names and reasons.

## 7. Wrong vs Correct

### Wrong

```jsx
<button onClick={() => retryFailedItems(retryTargetRun)}>Retry failed</button>
```

### Correct

```jsx
<button onClick={() => retryFailedItems(run)}>
  Retry failed jobs ({run.failed_items})
</button>
```

### Cross-layer exclusion rendering

#### Wrong

```jsx
const processed = run.completed_items + run.failed_items;
const canRetry = run.status !== 'completed';
```

#### Correct

```jsx
const processed = run.completed_items
  + run.failed_items
  + run.cancelled_items
  + run.excluded_items;
const canRetry = isRetryableTerminalRun(run);
```

Keep the persisted run status and exclusion reason visible. Exclusions are
non-attempted taxonomy decisions, not provider errors.

### Unknown count authority

#### Wrong

```jsx
const activeCount = Number(overview?.active_runs || 0);
const canLaunch = activeCount === 0;
```

#### Correct

```jsx
const activeCount = overviewCount(overview?.active_runs ?? overview?.running_runs);
const overviewReady = hasLoadedOverview && !read.loading && !read.error
  && activeCount != null;
const canLaunch = overviewReady && monitorReady && activeCount === 0
  && currentPreviewIsRunnable;
```

`overviewCount` imports shared `utils/metricCount.js` under its existing local
alias, preserving the lazy console boundary. It accepts only supplied nonnegative integers (number or nonblank
numeric string) and returns `null` for unknown/invalid values. Preserve the other
existing preview, active-run, acknowledgement and submission guards.

## Workflow continuity and history

- Preview snapshots carry the current filters/limit/acknowledgement signature. Old counts cannot enable launch or remain presented as current after input changes. Preview is oldest-first, bounded before exclusions, and reserves no jobs.
- Creation receipts derive membership/effective/excluded counts from the returned run, preserving zero. They link to `#ai?run=<id>`; retry receipts identify the returned new run.
- Keep exactly two monitor slots. A separate latest-20 history includes waiting work and fetches exact run/item endpoints for selection, even outside that history window. Item outcome filters never reinterpret exclusions as failures. Lists render at most 50 fetched items per page.
- Selected live runs schedule their next refresh five seconds after current
  reads settle while visible. Async reads abort on identity/filter change; old
  run actions never render under another run ID. Same-scope items survive pending
  or failed reads; missing arrays are unavailable and successful shrink corrects
  the client page. Pending/failed run details disable their mutation actions.
  See [Run inspection recovery](./ai-run-inspection-read-recovery.md).
- History actions retain run-specific failed-only retry and cooperative-stop authority. Display active-slot disabled reasons.
- Display mutation receipts above the console, separately from refresh errors. Filter metadata failures retain prior choices and offer explicit retry.
- Crawl-triggered runs link to the exact task, with server-reported crawl gate status. Runtime waiting links to Settings.

## Consumed monitor record boundary

### 1. Scope / trigger

Decode monitor GET records before state acceptance. An HTTP200 array alone does
not prove usable cards or current command authority. `aiRunResponses.js` shares
History predicates, exports the existing active/terminal status sets and owns
`decodeAIRunMonitor(result) -> original runs array`. History remains compatible
with unknown nonblank statuses; monitor requires statuses qualifying for its
existing two-slot selector. `waiting` is History work, not a monitor slot.

### 2. Signatures

`GET /api/ai/runs?monitor=true` returns `{runs: [...]}`. The decoder returns original
objects/order/extra fields. Decode only for the current coordinated GET owner,
before setRuns; preserve existing deadline/abort/queued post-command read behavior.

### 3. Contracts

- Every row needs nonblank string id and qualifying status (existing lowercase
  comparison, no new trimming), with unique IDs in the whole returned list.
- Supplied total_items/pending_items/completed_items/failed_items/cancelled_items/
  excluded_items are nonnegative safe integers. Optional in_progress_items may
  be absent for the existing derived fallback; supplied null/string/invalid count
  is unavailable. Do not invent cross-count sum equations or a maximum row count.
- Optional created_at/started_at/completed_at/source_type/current_job_title/
  latest_started_job_title/last_failed_job_title/error_message/pending_gate_reason/
  pending_gate_crawl_job_status/trigger_crawl_job_id accept absent/null/string.
  Existing date formatting owns validity; unknown source strings stay visible.
- Optional pending_gate_progress accepts absent/null or an object; supplied
  emitted_items/settled_items must be valid counts, preserving partial progress.
  Optional exclusion container keeps the legacy empty-list fallback. A supplied
  array requires object members, valid count and optional nullable string source
  ID/name/reason. Unused job_ids/membership/stop timestamps remain unconstrained.
- Fail the whole current response, never drop bad rows/coerce missing counts.
  No new diagnostic ID, request owner, auto retry or mutation replay is introduced.

### 4. Validation and error matrix

| Response | Result |
|---|---|
| Invalid envelope/row/count/status/duplicate ID/display text | Run monitor response is unavailable; prior cards/time remain Stale |
| Same damage on initial read | Two Unavailable slots; no fabricated empty/zero success |
| Supplied unusable exclusion array member/gate progress | Whole read failure; no rendering crash/partial acceptance |
| Valid empty list/nullable optional text/absent derived field | Existing successful empty/optional presentation |
| Old cancelled response | Discard before decode/state; no stale alert/focus change |

Overview settles independently. Stale monitor blocks launch/monitor Retry/Stop;
fresh selected-history details retain their separate command authority. Explicit
Retry AI console reads overview/monitor only, preserving filters/preview/history.

### 5. Good / base / bad

- Good: bad second row retains both accepted cards and timestamp; current
  overview remains useful; keyboard GET retry restores monitor actions.
- Base: null optional title, unknown Origin text, partial valid progress and
  legacy absent exclusion details preserve original values/fallbacks.
- Bad: `[null]` silently becomes successful empty slots, missing total becomes
  zero, or an object title/null exclusion member crashes the console.

### 6. Tests required

Direct decoder cases cover original identity, lifecycle sets, nullable/legacy
fallbacks, optional progress, all consumed counts/text and whole-list rejection.
Component tests prove initial unavailable, retained cards/time/scope, launch/
Retry/Stop gating, independent fresh selected-history authority and GET-only
recovery. Preserve existing History/console/page consumers and full lint/build.

`aiMonitorResponseRecovery.spec.js` opts in with AI_MONITOR_RESPONSE_API and
AI_MONITOR_RESPONSE_RESEARCH against actual production AI routes/owned guarded
PostgreSQL. Dev/build1366/760/320px at100/200% verify eight controlled HTTP200
damage shapes, retained cards/items/time/storage/hash, independent History,
keyboard GET-only retry, valid empty delivery versus initial unavailable, Close/reopen,
native14/28px whole error words/bounds and narrow forced colors/reduced motion.
Record complete44-table before/after equality and zero commands/page errors.

### 7. Wrong vs correct and limits

```javascript
// Wrong: valid envelope can still erase cards or enable commands with bad data.
if (Array.isArray(payload.runs)) setRuns(payload.runs);
// Correct: retain the existing read owner and reject the complete damaged read.
if (isCurrent()) setRuns(decodeAIRunMonitor(payload));
```

This boundary owns GET reads. POST create/retry/Stop receipts have the separate
command-outcome owner below and never enter monitor state directly.
An unreadable successful command receipt must not be guessed to have failed or
automatically replayed. No claim of provider/worker execution, full backend,
assistive technology, browser zoom or blanket accessibility follows from these
read-only response fixtures.

## Command receipts and unconfirmed outcomes

### 1. Scope / trigger

AI commands commit before response delivery. useAIRunCommands adapts AI endpoints,
receipt identities and current-record review to private useRunCommandRecovery,
which owns POST delivery, uncertainty and same-tab interruption continuity for
both AI and Company consumers. A lost response is not rollback or known rejection.

### 2. Signatures

```javascript
decodeAIRunCommandReceipt(result, kind, sourceRunId) -> original valid receipt
useAIRunCommands({ refreshConsole, onAccepted, onRejected })
useRunCommandRecovery({ storageKey, sendCommand, reviewCommand, onAccepted, onRejected })
// command(kind, sourceRunId, body), check(), acknowledge(), isBlocked()
// pending/checking/uncertainty/reviewed/reviewError/persistenceWarning/busy
```

The shared apiFetchJson owns a15s complete-body deadline and diagnostics; POST
commands never opt into retryTransient. `ai-enrichment-command-review:v1` in
sessionStorage holds only version/kind/submittedAt/sourceRunId/optional returnedRunId/normalized
error; no command body/credentials. Store before dispatch. A valid receipt or
known rejection clears it; unknown delivery keeps it across same-tab reload.

### 3. Contracts

- One controller ref guards command/check synchronously before React renders.
  Only mounted/current/nonaborted operation may commit. Unmount aborts delivery
  but keeps its in-flight review descriptor; late receipts cannot clear it.
- Receipts require nonblank string ID/known run lifecycle; create also requires
  supplied nonnegative safe-integer total/excluded counts. Legal exact
  `{status:'empty',run:null}` means no run created. Retry needs a different new
  ID; Stop needs exact commanded ID. Do not validate unused card fields or insert
  raw receipts into runs. Monitor remains exclusively decoded GET data.
- Preserve accepted receipt messages/exclusion-zero counts/history revision and
  queued post-command console read.400/404/409/422 are route-defined rejections;
  create readiness409 keeps its Jobs Settings link and active-run409 keeps ID.
  Transport/body/deadline/5xx/malformed200 is unconfirmed, never definite failure.
- All run command controls/handlers block during pending/checking/unconfirmed
  state. Filters/preview/copy/ordinary GET/inspection remain usable and cannot
  erase uncertainty. Monitor-only read failure still preserves fresh History
  authority when no unresolved command exists.
- Check current runs explicitly reads fresh coordinated overview/monitor plus
  latest20 compact History and exact known run when available. If a console
  flight started earlier, await it then start a fresh read; do not treat an older
  snapshot as command reconciliation. Exact404 is visible missing-current-record
  evidence, not command rejection. Any other failure/damaged read retains
  uncertainty and blocks acknowledgement. Keep the complete record decoder.
- Current read success shows real recent/target records, with explicit causal
  limits. It does not automatically release the command block. The operator
  must explicitly acknowledge review while overview/monitor are current. This
  only restores ordinary preview/lifecycle/active gates; a delayed request may
  still finish, and latest20/monitor absence never proves prior rejection.
- Check uses aria-disabled/aria-busy with a synchronous handler guard and remains
  keyboard focusable. Named checking status explains retained records/filters.
  Deliberate later focus wins; explicit acknowledgement moves to persistent
  Refresh only when it owns focus. Session storage failure keeps memory recovery
  and truthfully names reload limitations; corrupt stored data stays unresolved.

### 4. Validation and error matrix

| Outcome | Behavior |
|---|---|
| Valid create/retry/Stop receipt | Confirm receipt; GET refresh; no raw monitor insertion |
| Exact legal empty create | No pending jobs matched; no run created; no guessed0 receipt |
| Known400/404/409/422 | Existing rejection/readiness message; no replay or uncertainty |
| Lost/timeout/server/malformed or mismatched receipt | Keep descriptor/records/scope; unconfirmed; block commands |
| Explicit check fails/damaged/times out | Retain uncertainty; no acknowledgement or POST |
| Current successful checks | Actual records/causal warning; explicit acknowledgement only |
| Page leaves during POST | Abort response; descriptor retained; late outcome ignored |
| Same-tab reload | Restore unresolved descriptor before commands can run |

### 5. Good / base / bad

- Good: server committed create but browser got `{}`; reload retains review,
  exact GET check displays persisted run, no second create is dispatched.
- Base: no pending work remains at submission time; legal empty response shows
  no-run-created feedback and current GET refresh.
- Bad: malformed200 fabricates0-job success, optimistic object title crashes a
  card, timeout claims rollback, or check/reload repeats a POST.

### 6. Tests required

`AIEnrichmentCommands.test.jsx` uses the actual request client for receipt loss,
known errors, zero/no-run, synchronous duplicates, complete-body command/check
deadlines, session restoration/corruption/storage failure, failed checks, deliberate
focus and unmount late receipt. Direct receipt tests cover exact identities,
known statuses, original values and counts. Original Page/History suites remain.
Scheduler aiFixtures supply omitted counters directly, preserving backend shapes
and waiting History; do not add automatic payload defaults to make tests pass.

`aiCommandOutcomeRecovery.spec.js` opts in with AI_COMMAND_API/AI_COMMAND_RESEARCH.
Fresh owned PostgreSQL/uniquely prefixed Redis run actual API/outbox/worker, with
only readiness/external extraction controlled. Six dev/build layouts deliberately
lose committed create/retry/Stop receipts, restore same-tab review, reject malformed
review, verify pending duplicate pointer/keyboard/direct exclusion/later focus,
GET-only acknowledgement and exactly three API commands. Cooperative Stop allows
in-flight completion. Confirm actual current-evidence snapshot/Skill/event and
unchanged tables outside the explicit command/publication write set. Retain normal
scheduler AI workflow and exact DB/Redis/port/config cleanup. This deterministic
extractor does not prove external-provider behavior or broad AT/zoom conformity.

### 7. Wrong vs correct

```javascript
// Wrong: response shape can poison cards or fabricate accepted work.
const run = await response.json(); setRuns(current => [run, ...current]);
// Correct: receipt confirms its consumed facts; GET alone supplies monitor data.
const receipt = decodeAIRunCommandReceipt(payload, kind, sourceRunId);
onAccepted(kind, receipt, sourceRunId); refreshConsole();
```

Do not infer command failure solely from missing recent records, infer accepted
causality from matching source data, or add automatic command retries during
recovery. Stronger cross-tab/exact causality guarantees require a server command
identity/idempotency contract; this UI does not invent one.

## Monitor UUID copy ownership

`AIRunIdCopy({runId})` is private to the monitor. Keep it keyed by the exact
`run.id` inside the existing keyed article. Its pending/success/failure belongs
to that card; it receives no command feedback callbacks or state setters.
Copying must preserve create/retry/Stop receipts and their inspection links,
known rejection/Settings recovery, and unconfirmed command review/storage/gates.
It does not issue API requests, refresh, acknowledge review or replay commands.

`AIRunIdCopy` uses the shared `useClipboardCopy()` mounted write lifecycle;
see page-loading.md for its signature and scoped identity contract. Monitor UUID
labels, always-visible button and exact keyed-card scope remain local. The hook
does not own command receipts or manual command-helper state.
Its mounted guard is registered in a layout effect so the first committed
visible UUID action works while passive scheduling is delayed. Layout cleanup
invalidates a removed card before obsolete callbacks; retain the private flight
and keyed identity rules described in page-loading.md.

Read the Clipboard and method getters inside try, require a callable `writeText`, preserve
its receiver and await successful completion before showing `Copied run UUID
<id>.`. Missing interface/method, noncallable method, throwing getter or rejected
write shows `Unable to copy the run UUID. Select and copy the UUID shown above.`
in a polite status named `Run UUID copy <id>`. Keep the complete selectable UUID
visible. Private browser exception text is not product copy.

A synchronous flight ref excludes pointer/Enter/Space/direct duplicates while
pending. The native button stays focusable with `aria-disabled`/`aria-busy`;
its handler enforces the guard. Settlement never moves focus. The mounted/current
flight check invalidates removed/replaced card receipts, while a retained card
may finish normally. Unmount cannot cancel a browser clipboard write: suppress
obsolete UI acknowledgement without claiming cancellation of that side effect.
Failures permit a new explicit activation; there is no timer or automatic retry.

The existing Copy accessible name remains exact. Use a scoped44px target and
`--text-sm` for UUID/status, zero-width minima and natural wrapping; do not hide
overflow or shrink enlarged text to make narrow cards fit.

Page integration regressions cover five failure modes, accepted create/retry/Stop
receipt preservation, known Settings recovery, synchronous duplicates, deliberate
later focus, explicit recovery and replaced-card late resolve/reject. Command
integration additionally preserves unconfirmed review, storage and one POST
across both copy outcomes and its later GET-only check.
`aiRunCopyOwnership.spec.js` requires the owned run-copy runner: actual production
AI GETs and two persisted terminal UUIDs, actual headless Clipboard API write/read
equality, inspection/refresh/reload/AI route return, six layouts plus narrow
forced-colors/reduced-motion, controlled missing/method/getter/rejection/held
faults and controlled monitor replacement. All44 complete table snapshots must
remain equal and copy cannot add a read or command. Record native headless-shell
binary/version before real writes; this does not establish headed/OS clipboard,
browser zoom or assistive-technology conformity. Re-run the original AI command
canary unchanged with its separate owned PG/Redis deterministic extractor.
Keep its scheduler item fixture truthful: the `failed-item` under `older-failed`
must supply `run_id: 'older-failed'` as the production serializer does. Missing
parent identity is an invalid response; do not loosen the History decoder or
remove the original visible error/retry assertions to accept that fixture.
