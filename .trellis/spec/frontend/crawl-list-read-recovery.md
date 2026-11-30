# Crawl list snapshot and read recovery

## Scope and authority

CrawlTasksPage owns GET /api/crawl-jobs/tasks list acceptance. The backend list
DTO owns items, total, page, page_size and refreshed_at; normalized Task Detail,
actions, frozen workload/pacing and audit events have separate read owners.
Do not infer command success/cancellation or reconstruct Task authority from a
retained list. See crawl-task-pacing-snapshot-ui and page-loading.

## Accepted versus requested state

- A nullable listSnapshot holds accepted items, pagination, submitted filters
  and refreshedAt together. Null means no confirmed list; valid items=[]/total=0
  means a successful empty result. Never display0 tasks/Page1 of1 from defaults
  during initial pending/failure. Initialize list loading=true so the first render
  before passive effects cannot claim an empty list or an idle Refresh.
- Keep accepted rows/count/page/time through pending, failed or malformed reads.
  Preserve mounted row identity when data has not been accepted again. If current
  filter/page controls differ, explicitly name the Shown snapshot scope using
  the existing filter-option labels. Disable mismatched pagination; original
  filters remain usable and author the requested route.
- Scope freshness belongs to the list read, not selected-detail success. A last
  successful zero remains a known empty snapshot through refresh failure; say it
  contained no matching tasks rather than claiming the current query is empty.
- List read failure is a persistent alert plus separate named Task list status.
  Initial failure says Tasks unavailable/Page not loaded; explicit Refresh is
  the read recovery. Avoid a false off-list Task warning before a confirmed list.
  With stale/mismatched data, off-list wording refers to the shown snapshot.
- Validate response structure before acceptance: items array, nonnegative safe
  integer total, positive integer page/page_size, parseable refreshed_at string
  and nonempty string row IDs. Invalid response is a read failure and retains
  the accepted snapshot. Validation runs only after current-generation/signal
  acceptance, so obsolete malformed responses cannot create a fresh error.

## Request and focus ownership

- Retain synchronous hash/filter/page request invalidation and version/abort
  fences. Task/view-only routing preserves the list flight. Clamp an out-of-range
  page through the existing canonical replaceState/page reread; commit no new
  count/rows until the canonical response succeeds. Latest authored task/view
  context owns correction, including same-turn navigation.
- Manual Refresh starts one list GET and, when selected, one normalized detail
  GET. Combined list/detail pending state supplies aria-disabled/aria-busy while
  the native button stays focusable. The handler checks both pending state and
  synchronous existing controller owners before activation; repeated Enter/Space,
  real pointer or programmatic click cannot replace/abort either live read.
- No completion focus call. Keep button focus when it remains there and preserve
  deliberate Tab/select/input movement after late success/failure. Show readable
  wait appearance and retain outline. Refresh has minimum44px height and the
  original rem-adaptive native text; do not shrink the label to fit narrow layouts.
- Existing per-stream polling remains single-flight:60seconds normally/1second
  while cancelling. Command-triggered rereads and normalized Cancel/Resume/
  continuation authority retain their current contracts. Native disabled for
  unrelated commands/pagination has not been globally replaced.

## Verification

CrawlTasksPage.test.jsx deferred regressions distinguish unknown/known zero,
retain rows/count/scope after changed-filter malformed reads, reject invalid
metadata/identity, and prove one pending list/detail flight until detail settles.
Late deliberate select focus persists on both detail success and failure.
Original shrink/hash/selection/exit/cancellation/projection tests must still pass.

crawlListReadRecovery.spec.js requires explicit CRAWL_READ_API=127.0.0.1:8000.
It holds initial list GET then delivers503, recovers through unchanged real GET,
switches filters through malformed delivery/real zero, fails a known-empty refresh,
returns to real rows and checks manual single-flight/native focus before detail
settles. Real mouse delivery verifies center hit after scroll; screenshots can
move a focused control outside the viewport without blurring it. Check actual
geometry before treating raw mouse coordinates as an activation. Include native
Tab/late detail completion, selected identity, audit return, all six root-text
layouts plus narrow forced colors/reduced motion, and zero public commands.

Reuse textGeometryAssertions for distinct-line word ranges; Settings consumes
the same extraction without losing its existing action/header checks. Counts,
identity projections and response timestamps have different meanings: real list
refreshed_at naturally changes, so do not require identical whole-response bytes.
Stable shared full-row database digests/original owners prove no persisted write.
Original controlled projection/lifecycle consumers must use the mandatory list
DTO timestamp instead of accidental malformed-response fixtures.

Normalized Task Detail paragraphs use fallback wrapping in
`.crawl-tasks-detail-block > p`. Preserve complete issue codes/classes, stage and
summary text; long tokens such as infrastructure_failure must not push a320px
main beyond its boundary at200% root text. Do not hide overflow or shrink text to
make a geometry test pass. The owned `crawlReadResponsiveness.spec.js` covers this
real code/ordinary consumed-plan rendering and the list/detail/audit/GET recovery
journey on dev/loaded. The held actual PostgreSQL dispatch proof remains a backend
test; browser delivery holds are separately controlled after a real read.

Run full frontend/lint/build, applicable normalized backend API/snapshot/policy
fixtures, both dev/loaded native consumers, mounted/served source/proxy checks
and exact owned cleanup. Synthetic delivery and controlled writes are identified
separately from actual public reads. This scoped Chromium/root-text verification
does not establish full AT/browser-zoom/provider/worker reliability.

## Scenario: independent Crawl read diagnostic IDs

### 1. Scope / Trigger

Use for task list, selected normalized Task Details and audit-event GET errors.
The shared client already returns readable ApiRequestError.message/requestId;
reducing it to message alone prevents operators from copying the failed-read ID.

### 2. Signatures

```javascript
normalizeRequestError(error, fallback) -> { message, requestId }
<RequestDiagnostic key={error.requestId} requestId={error.requestId} />
<CrawlTaskDetails error={selectedTaskDetailError} ... />
```

### 3. Contracts

- List/detail/audit own separate nullable diagnostic objects. Their named alerts
  are Task list read, Task details read and Task audit events read. A supplied
  ID is selectable/copied exactly after shared trimming; absent IDs add no
  placeholder or copy control. Plain string detail callers remain compatible
  through requestErrorMessage at the render seam.
- Each successful replacement clears only its own error. Keep existing pending
  behavior: list/events clear the error when reread starts; detail keeps its prior
  error until a successful read. This is presentation, not a new request policy.
- Key the shared diagnostic by ID so new IDs reset Copied/Copy unavailable.
  Copy makes no read/mutation, leaves selection/filters/page intact and uses
  the existing44px wrapped shared presentation.
- Existing generation/abort ownership prevents obsolete list/detail/audit
  failures from publishing IDs or changing rows/loading. Selected-task and keyed
  Events transitions retain their current scope fences. Cancellation is quiet.
- Keep readable failure and retained-snapshot wording, accepted row identity,
  normal list/detail/audit GET recovery, native Refresh focus and current polling.
  No automatic command replay, inferred cancellation outcome or backend change.

### 4. Validation & Error Matrix

| Condition | Required result |
|---|---|
| Initial GET fails with ID | Named error and exact copyable ID; no false empty state |
| GET refresh fails after success | Retained list/detail/events with own error and ID |
| List succeeds, detail still fails | Clear list ID; keep current detail failure |
| New failed read has a different ID | Replace old ID and reset copy feedback |
| Successful current replacement | Clear that stream's error/ID |
| Decoder/plain failure has no ID | Readable error with no invented ID/control |
| Old failure settles after filter/task/audit exit | Ignore it; current diagnostics remain authoritative |

### 5. Good / Base / Bad Cases

- Good: list/detail fail independently; copying one ID does not reread/replay
  either stream, and a successful list refresh cannot erase the detail error.
- Base: Task not found with an ID remains readable until a different selected
  Task succeeds; an ID-free Error still renders ordinary fallback wording.
- Bad: flatten ApiRequestError to text, show the generated list-monitoring ID
  instead of the supplied failed-response ID, or keep Copied after ID replacement.

### 6. Tests Required

CrawlTasksPage.test.jsx covers independent list/detail IDs, copy/no extra requests,
replacement feedback, missing-task ID, ID-free errors, stale list/detail signals,
retained audit/retry and old audit failure after reopen. Original paging, hash,
single-flight/polling, cancellation and normalized authority tests still pass.

crawlReadDiagnosticRecovery.spec.js uses owned actual PostgreSQL/API consumed-plan
fixtures with controlled503 delivery and supplied response IDs. Both development
and built frontends run1366/760/320 at100/200% root text, including narrow forced
colors/reduced motion. Verify unknown/retained snapshots, independent recovery,
native copy44px/no reads, exact IDs/reset, page2/Source/Task/audit return/reload,
real event payload and full current-table equality. Failure status/header delivery
and clipboard are controlled; success reads/authority/state are real. This does
not establish provider/worker, AT/OSzoom or blanket accessibility reliability.

### 7. Wrong vs Correct

```javascript
// Wrong: useful failed-read metadata is discarded.
setError(failure.message);

// Correct: the read owner retains shared message and diagnostic ID together.
setError(normalizeRequestError(failure, 'Failed to load crawl tasks'));
```

## Scenario: audit refresh pending focus and status

### Scope and ownership

CrawlTaskEvents owns explicit GET audit loading/refresh/retry. Parent keys it by
selected task ID. Task Details owns progress/actions; audit refresh never executes
or confirms a task command. Retain limit100, current decoder/diagnostics, revision
and AbortController deadline/cleanup behavior.

Refresh/Retry uses the native button with aria-disabled/aria-busy during pending,
the existing crawl-tasks-refresh44px/pending/focus styles and a synchronous local
pending ref. The ref starts true for the first effect, locks before manual
revision/render and is released only by the non-aborted current finally. Removing
native disabled requires this actual handler guard; ARIA alone prevents no clicks.
Keep the button in the same DOM position and perform no completion focus call.

### Presentation and interaction contract

- Initial pending exposes a status with visible and accessible name
  Loading audit events…; no zero/empty event claim before a successful read.
- Refresh/retry with accepted data exposes Refreshing audit events. Previously
  loaded events remain visible. The accepted count/list/payloads remain mounted.
- While pending, count stays ordinary visible text so there is one current
  status region. On settlement its existing Showing N of M recorded events
  (latest100) status returns. A failed read retains snapshot and named diagnostic
  alert; a successful empty response remains the original explicit0/0 state.
- Repeated Enter/Space, pointer and programmatic activation cannot replace or
  abort the pending read. Guard before render as well as after pending appears.
- Focus stays on Refresh/Retry if the user leaves it there, through success or
  failure. Deliberate Tab/Back navigation keeps its focus; late completion cannot
  pull it back. Back/unmount aborts; an obsolete finally cannot release a newer
  request's interaction lock or clear loading.

### Verification

CrawlTaskEvents.test.jsx covers first-load named status, repeated synchronous
activation, mounted snapshot, focused success/retry-to-empty, deliberately moved
focus on success/failure and old-aborted-finally/new-pending exclusion. Keep all
existing malformed response, atomic acceptance, real empty, diagnostic, abort and
Task route tests. Pending tests assert actual ARIA plus guards; native disabled
expectations intentionally change to match the stronger focusable contract.

crawlAuditRefreshFocus.spec.js uses the owned real PostgreSQL/Crawl GET fixture,
holds successful delivery, tests native Enter/Space/center-hit pointer and explicit
programmatic duplicates, then success, deliberate Tab/late503, focused retry,
exact event payload/count, Back/page2/Source/reload and full current-table equality.
Run development and built frontends at1366/760/320px with100/200% root text;
narrow enlarged variant includes forced colors/reduced motion. Original audit
response recovery and independent diagnostic flows still run, with pending-state
assertions updated while data/lifecycle assertions remain. Invalid/503 delivery
is controlled; successful data reads and full-table snapshots are actual. No
provider/worker/AT/OSzoom/blanket accessibility claim follows from this scope.
