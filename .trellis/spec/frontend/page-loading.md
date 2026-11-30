# Page Loading and Request Lifecycle

## 1. Scope / Trigger

Apply when changing JSON page reads, Blob downloads, polling, retries, route changes, or modal
loads. Dashboard, Job Browser, Job Details, AI Enrichment, Companies, Manual Job
lookups, Settings, Scheduler, and Crawl Tasks use the shared request client.

## 2. Signatures

```javascript
apiFetchJson(url, { signal, timeoutMs = 15000, ...fetchOptions })
apiFetchJsonResponse(url, options) // -> { data, requestId }
apiFetchBlob(url, { signal, timeoutMs = 15000, ...fetchOptions })
apiFetchBlobResponse(url, { signal, timeoutMs = 15000, ...fetchOptions })
watchRequestRoute(ownerRef, controller, onDeparture) // -> { isCurrent, dispose }
useClipboardCopy() // -> { state: 'idle'|'pending'|'copied'|'failed', available, copy(text) }
RequestDiagnostic({ requestId }) // absent ID -> null; private child keyed by exact ID
```

Manual Job lookup reads `GET /api/jobs/filters?include_source_classifications=false`.
The optional boolean defaults to `true`; omitting it preserves the full filter
response. `false` returns an empty `source_classifications` list without reading
Source path rows, while retaining the same observed Employment Types, locations,
regions, and hierarchy. Invalid boolean values return `422`.

ManualJobForm keeps the draft and existing selected codes when this read fails,
exposes the error through the Employment Types control, and offers an explicit
GET-only retry. The retry is disabled while its bounded request is in flight;
it never submits or replays the Manual Job command. A successful retry clears
the error and replaces the option catalog; an aborted or stale response cannot
change the current form.

AI console overview/monitor and capabilities use 8000 ms; Related Jobs uses
10000 ms. Job Browser CSV exports and OfferToday keyword CSV downloads use
60000 ms. A finite positive timeout
creates a deadline. `timeoutMs: null`
disables that deadline while preserving caller cancellation.

## 3. Contracts

### Structured API error normalization

The shared client owns the first readable error message for every JSON and Blob
request. It must preserve the existing `ApiRequestError` status, code, detail,
details, and request ID fields while accepting the backend's compatible shapes:

- `HTTPException.detail` as a string or Pydantic validation array;
- an object with `message`, `error_message`, `reason`, or `title`;
- nested `detail`, `errors`, `issues`, or `details` objects/arrays;
- a top-level response object with the same diagnostic fields.

Prefer the first non-empty human-readable diagnostic. Metadata-only objects must
fall back to the HTTP status message and must never be rendered through JavaScript
object coercion such as `[object Object]`. This normalization is presentation-only:
it does not change retry eligibility, caller cancellation, timeout ownership, or
the backend response contract.

The shared client preserves the request diagnostic ID from the `X-Request-ID`
response header (or a backend envelope) on `ApiRequestError`; timeout and
retry-exhausted transport failures retain the generated ID as well. Job Browser
read errors keep `{message, requestId}` together for results, facets, export,
and capability reads. When an ID exists, the owning alert renders it as
selectable text and offers an explicit copy action. A successful replacement
read clears the old ID. Caller cancellation remains an `AbortError` and does
not render a diagnostic alert.

AI Run History uses the same `{message,requestId}` presentation independently
for history, selected-run and selected-outcome item errors. Shared diagnostic
styles belong to `RequestDiagnostic.css`, imported by the component rather than
the lazy Browser stylesheet. Keep selectable wrapping IDs and44px copy targets;
the component selector must beat page-level generic button minimum-width rules.

`RequestDiagnostic` owns its identity internally: an unkeyed caller replacing
`requestId` must receive idle feedback even after a previous successful copy.
It returns null before Clipboard access for absent IDs. Its private keyed child
and `AIRunIdCopy` share `useClipboardCopy`; domain labels, visibility and command
receipts remain with the component. Other mounted consumers of the hook must
key their owner by the copied logical identity rather than change text in place.

The hook safely reads both Clipboard and method getters, requires callable
`writeText`, preserves its receiver and awaits completion. A synchronous flight
token excludes pointer/Enter/Space/direct duplicates before React renders again.
Its mounted/current-token check suppresses removed or replaced UI outcomes,
including an old settlement while the new identity's write remains pending.
Register and invalidate the mounted owner in `useLayoutEffect`, with only ref
assignments there. A visible committed button must accept its first action even
if passive effects are delayed; removal must reject an already saved callback
before passive cleanup. Keep the initial ref false so uncommitted render work
cannot copy. React's [layout effect contract](https://react.dev/reference/react/useLayoutEffect)
places setup before repaint and cleanup before removal; do not defer these
ownership flags to `useEffect` or put a Clipboard write in either effect.
Browser clipboard writes themselves cannot be cancelled. Keep the native pending
button focusable with `aria-disabled`/`aria-busy` and retain it while pending even
if capability discovery subsequently fails. Settlement never moves focus.

| Copy condition | Diagnostic presentation / recovery |
| --- | --- |
| Unsupported, malformed or throwing capability | Readable selectable ID; existing hidden-button behavior |
| Current write pending | `Copying…`, one write, focusable busy button |
| Current write succeeds | `Copied` in success tone, only after completion |
| Current write rejects | `Copy unavailable` and `Select and copy the diagnostic ID shown above.` in readable secondary tone; explicit retry |
| ID changes or owner is removed | Old outcome ignored; replacement has its own idle/pending state |

Keep the exact `Copy diagnostic ID` accessible name and a polite status named
`Diagnostic ID copy <id>`. Metadata/status use `--text-sm` (14px at16px root,
28px at32px root), natural wrapping and44px targets. Copy cannot issue requests,
repeat commands, change read ownership or start timers/automatic retries.
Do not mark copied merely because the interface exists or store copy state in
the page's command feedback. Await the hook's write and keep its owner keyed.

`RequestDiagnostic.test.jsx` covers absent IDs, five bad capabilities, receiver,
duplicate suppression, later focus, rejection/retry, unkeyed replacement, held
old resolve/reject while a new write is pending, independent siblings and
StrictMode removal/remount. Retain consumer and AI UUID regressions.
`useClipboardCopy.test.jsx` covers first committed actions for both consumers
and a saved callback after removal. `clipboardFirstInteraction.spec.js` holds
the installed Scheduler's passive host task after commit and two painted frames;
an independent fixture effect proves the delayed phase in both dev/build.
It uses trusted pointer/Enter/Space and actual native write/read equality. This
controlled reproduction does not establish ordinary-user frequency or the cause
of an unrelated full-test failure. Keep original page workflows separately.
`diagnosticCopyOwnership.spec.js` proves the public unkeyed interface separately
from real pages; `diagnosticCopyReadRecovery.spec.js` uses production AI reads
over owned PG with selected controlled503 delivery. Prove actual headless
Clipboard write/read equality, no copy requests, retained rows, GET recovery,
inspection/reload,44 complete unchanged table fingerprints, dev/build layouts
and narrow forced colors/motion. Root text enlargement is not browser zoom or
assistive-technology evidence; record the headless binary before native writes.

AI Settings preserves the same normalized diagnostic object independently for
initial configuration and saved-status GET failures. Key its shared diagnostic
by request ID so replacement copy feedback resets; successful GET clears it
without resetting profile drafts. Keep initial HTTP/status-refresh wording and
the existing retained-error-during-refresh behavior. Diagnostics never repeat
settings saves or provider probes; see settings-profile-readiness.md.

Settings uses its local `decodeAISettingsResponse` at initial GET, saved-status
GET and PUT acknowledgement boundaries. Reject supplied malformed nested catalog,
configuration or runtime fields before state commits; retain the last accepted
view/drafts and use the existing GET-only recovery or Save not confirmed outcome.
Compatible optional runtime metadata and catalog precedence remain supported.
This presentation decoder does not change transport retries or provider policy.

Crawl Tasks keeps normalized diagnostics independently for list, selected Task
Details and audit-event GETs. Named alerts reuse keyed RequestDiagnostic; preserve
current per-stream pending/retained-snapshot and successful-clear semantics.
Copy never rereads or replays a command. Obsolete failures cannot publish IDs;
see [Crawl list/read diagnostics](./crawl-list-read-recovery.md).

Keyword Packs keeps normalized {message,requestId} errors separately for catalog
GET, CSV GET and preview/confirmation commands. Named alerts use the keyed shared
diagnostic. Preserve supplied IDs when retaining curated timeout/stale/unknown
messages; absent IDs render no copy control. Starting or succeeding in one owner
clears only its own diagnostic. Clipboard copy has no request side effect, and
explicit catalog inspection leaves an unknown command diagnostic intact without
replaying confirmation; see [keyword review and recovery](./offertoday-keyword-review.md).

Scheduler Board already retains request IDs through controlError. Render keyed
shared diagnostics in independently named read/operation alerts and in an open
confirmation's native top layer. Copy starts no request. GET recovery clears
only its own error, preserving a coexisting operation ID and copy status. Keep
controller/version/queued-refresh/poll and command semantics intact; see
[Task Control Board](./task-control-board-ui.md) and [modal ownership](./modal-interaction.md).

Task Control Wizard preserves supplied IDs for category/Automation GET errors,
Automation review, Dispatch Plan preparation, mutation, and conflict-state reads.
Each named alert renders its existing message and keyed shared diagnostic. Keep
independent resets, draft/Source and current authority guards; copy never issues
a request or replays preparation/save/dispatch/cancellation. A failed plan
delivery can follow a committed preparation, so retry remains an explicit new
preparation. Stale save recovery remains explicit fresh review and explicit
resubmission; see [Wizard authoring](./task-control-wizard-ui.md).

Dashboard section owners normalize message/requestId rather than retaining only
a string. Independently named Operational overview, AI telemetry and Skills
error/status panels render keyed shared diagnostics. Keep the previous ID/copy
feedback while GET retry is pending, reset it on replacement and clear only the
successful owner's error. Copy starts no API request. SkillChart's error remains
a string with additive optional errorRequestId; see [Dashboard read ownership](./dashboard-telemetry-read-state.md).

- The App-level Suspense fallback is a named polite status region:
  `.app-view-loading[role="status"][aria-live="polite"]` has the accessible
  name `Loading view` and visible text `Loading view...`. Keep this region
  mounted while a lazy route is unresolved, then remove it when the destination
  commits; page-specific loading states remain owned by their pages.
- Deadlines cover fetch and JSON/Blob body consumption. Body-read `AbortError` must
  propagate; it cannot become a successful `null` response.
- The private request loop owns deadlines, cancellation, monitoring and retry
  for both transports. Blob success consumes `response.blob()`; failed Blob
  requests still parse governed JSON error envelopes. Export POSTs do not opt
  into automatic retries.
- `apiFetchBlobResponse` uses that same loop and returns `{blob, headers}` after
  the body finishes; ordinary `apiFetchBlob` callers still receive only a Blob.
  Success count metadata never bypasses body deadline/cancellation ownership.
- `apiFetchJsonResponse` returns `{data,requestId}` after the complete JSON body
  under that same loop. Prefer the successful response's `X-Request-ID`, then
  the effective sent ID (including a caller header). Plain `apiFetchJson` still
  returns its original body. Domain read decoders may reject incompatible200
  bodies with this correlation; they run after current/abort guards and outside
  transport, without an invented HTTP status or automatic retry. A JSON parse
  failure remains null for the domain boundary; body AbortError still propagates.
  Timeout retains the sent ID, while HTTP errors keep existing envelope/header
  precedence. See [Job Detail recovery](./job-detail-evidence.md).
- Job Browser owns one export controller. Starting any result request or
  unmounting aborts and invalidates it synchronously. Only the current,
  non-aborted export whose captured actual hash still matches may download or
  commit error/loading state. Draft changes and independent facet reads retain it.
- Each Browser export owns a temporary `hashchange` listener. Accepted navigation
  invalidates that controller before aborting and releasing pending state, even
  when a lazy destination suspends and retains the outgoing Browser DOM. Returning
  cannot revive the cancelled export, and its finally cannot settle a newer one.
  Remove the exact listener on abort as well as settlement, including when an
  ignored-abort transport remains pending after search/unmount cancellation.
  Recheck actual hash at success/error acceptance and finally to cover settlement
  before the hashchange event; do not depend only on route props or React cleanup.
- Browser exports and OfferToday keyword CSV downloads share
  utils/requestRouteOwnership.js. Install the controller in its ref before
  watchRequestRoute; accept success/error through its isCurrent() and call
  dispose() in finally before page-specific current-owner settlement. The
  utility owns actual-hash capture, ref invalidation before abort, departure
  callback and exact hash/abort listener cleanup. Pages retain payload, deadline,
  explicit cancellation notices and state. It creates no request or router
  transition and does not change mutation/unknown-receipt semantics.
- Export is disabled while results load, and its handler checks active search
  and export controllers to prevent duplicate or outdated requests before render.
  Successful search commits the exported scope/mode; failed search leaves the
  previous committed scope exportable unless already rejected for its row limit.
  A row-limit rejection stays visible through a failed search and blocks repeated
  export; only a successful result read clears and reevaluates it. Timeout shows an alert and restores
  Export for an explicit retry; caller cancellation stays silent.
- Job Browser page recovery belongs to the original result generation and
  controller. Keep loading and export disabled through all strictly descending
  corrections; do not commit intermediate empty rows or refresh facets/drafts.
  The shared 15-second deadline applies to each corrective HTTP read. A new
  route or unmount aborts the whole chain; late success/failure/finally cannot
  overwrite rows, display an obsolete error, or clear newer loading. Failed
  correction preserves prior successful rows/scope and restores export.
- Browser results remain mounted during pending reads. Initial counts are unknown;
  successful zero is distinct from unavailable. Label retained scope/freshness and
  requested conditions separately. Explicit retry repeats the submitted read,
  preserves later draft edits and completes original layer/session transitions;
  see [Browser result recovery](./browser-result-read-recovery.md).
- Browser result acceptance also checks the actual hash captured at request start.
  A new lazy view can suspend while React retains the outgoing Browser; cleanup
  has not run yet, so generation/abort checks alone cannot prevent its old success
  from writing #jobs over the newly accepted destination. Ignore that obsolete
  result before rows/session/hash/facet or success-action side effects.
- Internal timeout rejects with `ApiRequestError.code === 'REQUEST_TIMEOUT'`.
  Caller cancellation remains `AbortError` and does not log a business failure.
- Each replaceable request has a caller-owned `AbortController`. Abort on
  replacement or effect cleanup. Only the current request identity/version,
  whose caller signal is not aborted, may commit success, failure, or loading.
- Timeout uses an internal signal; it must reach the page's error handling and
  release loading. Treating timeout as silent caller cancellation leaves no
  useful retry feedback.
- Section reads are independent. Preserve successful Dashboard data if another
  section fails; retry that section independently.
- Polls for the same stream do not overlap. Scheduler attempts every 30 seconds,
  or one second while cancelling. Crawl list/detail attempt every 60 seconds,
  or one second while cancelling. Skip ticks while a read is in progress.
- Wizard conflict cancellation uses a private flight flag in its current effect.
  Check abort/flight before each GET and abort again after its awaited result;
  cleanup invalidates queued callbacks as well as late results. Release the
  flight in finally. Accepted nonterminal reads clear the previous read error,
  keep cancelling, and cannot prepare fresh authority. Only current cancelled
  acknowledgement may do so; see the Wizard conflict ownership scenario.
- Manual recovery health/reuse observations share separate current promises and
  controllers across initial/manual/2s polling callers. Task/helper/capability
  replacement disposes their private state owner and aborts actual signals.
  Reuse observation retains its POST contract and no automatic retry; it cannot
  clear an explicit action's pending state. Commands/copy have a synchronous
  guard and ignore disposed callbacks; dispatched commands are not rolled back.
  See [Crawl recovery](./crawl-recovery-presentation.md) for exact ownership,
  StrictMode, deadline, duplicate and parent-refresh contracts.
- A Scheduler action during a Board read queues one refresh after that read
  settles. A new Source/unmount aborts the current read and discards its queue.
- Company run polling shares one flight for a run ID. Switching run IDs aborts
  the old flight; its late response/finally cannot overwrite or clear the new one.
  Routine metadata polling also waits for current visible item reads to settle,
  preventing each two-second status replacement from aborting slow items. Pending
  visibility resume waits for that same item owner once, then refreshes immediately;
  hide/new run/terminal/unmount disposes it. Explicit replacement retains its
  existing cancellation semantics; see Company run outcomes.
- Company list reads retain the last successful rows/query/status/page while
  pending or failed. Initial unknown counts differ from successful zero. Show
  retained and requested criteria separately; mismatched pagination is disabled.
  Explicit GET-only recovery and inside-dialog pending/stale feedback preserve
  native detail ownership; see [Company list recovery](./company-list-read-recovery.md).
- Company item outcomes also belong to their run ID. Clear the item projection
  synchronously on a new ID, before its item request resolves. Late old item
  success/failure cannot commit or clear the current projection. Same-ID polling
  keeps its existing outcomes while refreshing. Do not infer new retry membership
  from failed items in the older run.
- Company retry uses the shared bounded JSON client for one explicit POST.
  Surface the backend readiness/capability reason, release the action state,
  retain the rejected source run and permit a later explicit retry. Do not opt
  into automatic command retries.
- Keep mutation retry/idempotency semantics separate from page reads. Changing a
  read transport does not authorize automatic retries of commands.
- AI and Company run commands share private useRunCommandRecovery for synchronous
  mounted/current operation exclusion, finite delivery, minimal session descriptor,
  known rejection versus unconfirmed outcome, explicit review and acknowledgement.
  Domain adapters own endpoints/receipt identities/fresh GET review and presentation.
  Company retry may acknowledge an existing active/source ID; AI retry requires a
  new ID. Never impose one domain's identity rule on the other or insert raw POST
  data into read-owned cards. Accepted callbacks may await exact GET recovery;
  failed GET remains separate from confirmed receipt. See company-run-outcomes.md
  and ai-enrichment-console.md for their executable contracts.
- Keyword catalog reads, CSV review/confirmation feedback and CSV downloads
  own separate state/controllers. Successful rows/filter survive a failed GET;
  initial unavailable data must never render as successful empty. Accepted
  confirmation remains accepted through a failed refresh, which retries by GET
  alone. Unknown receipts retain proposals, invalidate old token/read/download
  ownership and expose explicit catalog inspection; see
  [keyword review and recovery](./offertoday-keyword-review.md).
- Crawl list acceptance keeps successful items/count/page/filters/time together;
  initial unknown differs from successful zero and malformed reads preserve the
  prior snapshot. Explicit Refresh is focusable/guarded through separate list
  and detail reads; see [Crawl list recovery](./crawl-list-read-recovery.md).
- Crawl Tasks recovers when the requested page exceeds the latest
  `max(1, ceil(total / page_size))`: replace the current hash with the canonical
  page, preserve selected task/detail-or-events view and filters, and refetch
  before accepting list rows. Keep loading until that request settles. Do not
  add a broken page to history or show a false empty state during correction.
  A selected task outside the final page continues loading directly.
- Crawl filter/page navigation and `hashchange` invalidate the old list request
  synchronously (version increment and abort), before React renders/cleans up
  effects. Leaving Crawl Tasks also invalidates it. Task/view-only navigation
  retains the current list flight and correction uses the latest task/view.
- Update the route-context ref synchronously in both navigation handlers as
  well as render. A retained list may settle after a task/view-only hash change
  but before React commits it; correction must use that just-authored context.

## 4. Validation & Error Matrix

| Condition | Required behavior |
|---|---|
| Network or JSON body hangs | Deadline aborts; show error and finish loading |
| CSV headers, Blob body, or JSON error body hangs | 60-second export deadline aborts; show retryable alert |
| Known search count exceeds server CSV cap | Disable Export; explain cap and offer keyboard filter recovery without applying draft |
| Data grows after search and export returns limit422 | Retain rows/scope, expose actual count/cap and block blind retry until a successful result read |
| CSV completes with absent/invalid count header | Say CSV prepared; download requested, with no guessed row count |
| New results requested during export | Abort export; ignore its late completion and keep export disabled until search settles |
| New export starts after an old one was cancelled | Old finally cannot clear the new export loading state |
| Browser navigation suspends before destination commit | Cancel the outgoing CSV; suppress late download/error/limit feedback while its DOM remains mounted |
| Browser export settles after hash changes but before notification | Reject obsolete feedback and invalidate its controller; returning cannot revive it |
| Caller leaves page or closes modal | Abort; ignore late state changes |
| Job Browser page becomes out of range while results shrink | Refetch last valid page under the same generation/controller; keep loading/export ownership |
| Job Browser correction hangs or fails | Show actionable error, retain prior successful rows/scope and restore export |
| Job Browser correction is superseded | Ignore late rows/error/finally; preserve newer loading |
| React StrictMode starts a replacement read | Old response cannot overwrite new data |
| Companies query changes during a slow search | Search stays usable; previous query cannot replace current results |
| Poll period expires before response | Keep one request in that stream |
| Board mutation succeeds during a poll | Refresh again once after the poll settles |
| Same run poll is requested twice | Share the current flight |
| New run replaces old run | Abort old run; preserve new run state |
| Company retry returns a new ID while its items are slow | Discard old failed items immediately; show only the new run's own outcomes when read |
| Old Company item success/failure arrives after retry ID changes | Ignore it; retain the current run's projection |
| Company retry receives actionable 409 | Display actual reason, retain source review, reenable explicit retry; one POST per click |
| Crawl total shrinks below the requested page | Replace hash/page and fetch the latest last page; retain detail/filter context |
| Crawl total becomes zero on page > 1 | Canonical page 1; remove page parameter and show true empty state after refetch |
| Superseded Crawl response arrives with a smaller total | Ignore it; never redirect the newer route |

## 5. Good / Base / Bad Cases

- Good: Skills remain visible while overview times out; Retry overview recovers.
- Base: slow cancelling Crawl list/detail each have one request, then continue
  polling after settlement.
- Bad: `Promise.race` displays timeout while the fetch keeps running.
- Bad: version checks ignore old responses while fixed intervals accumulate work.

## 6. Tests Required

- Shared client: caller plus timeout signals, disabled internal timeout, body
  timeout, truthful timeout error, and no business error for caller cancellation.
- Request diagnostics: response-header, timeout, and transport IDs survive to
  read-error owners; Job Browser renders/copies them and clears them after a
  successful retry.
- Blob client: success, structured error metadata, POST single attempt, header/
  Blob/error-body deadline, and silent caller cancellation.
- Job Browser export: timeout/retry, success/failure of applying scope,
  unmount cancellation, superseded response, and preserved newer export flight.
  Cover actual-hash changes before notification for headers/body/error/limit,
  changed Jobs criteria, persistent cancellation on return and exact listener
  cleanup. `e2e/browserExportNavigation.spec.js` holds an actual owned PostgreSQL
  CSV response and the lazy Add Job module, tests pending outgoing-DOM cancellation,
  obsolete success/controlled failure, existing Manual dirty refusal/explicit
  return, fresh exact CSV/detail/reload and unchanged full-row snapshots. Run
  dev/build at1366/760/320 with100/200% root text; narrow200 includes forced colors
  and reduced motion. Browser abort does not prove that server read work stopped.
- Export feedback: authoritative search cap, limit-rejection recovery without
  implicit apply, actual metadata count/fallback, and prepared status. Real
  `jobExportFeedback.spec.js` additionally covers guarded PG/Redis/model/API
  downloads and exact CSV parsing, including quoted embedded newlines.
- Job Browser recovery: repeated strict descent, genuine-zero normalization
  without extra read, applied lexical/semantic/hybrid mode/scope, unchanged
  drafts/facets, export disabled until settlement, unavailable/changed-result
  errors, deadline, actual route replacement and unmount cancellation. Search
  actions are disabled while loading; test cancellation through reachable UI.
- `e2e/collectedJobWorkflow.spec.js` additionally uses the guarded real
  PostgreSQL/Redis/model canary in `collected_job_smoke_api.py` for desktop/narrow
  pagination/CSV and existing ranked repair. Only corrective-response delivery
  is delayed by the browser; data comes from public live test endpoints.
- `e2e/jobExportWorkflow.spec.js` exercises real CSV download contents, timeout/
  retry, unapplied drafts, scope/mode commits and cancelled obsolete downloads at
  desktop/narrow widths. All API traffic is intercepted; no live writes.
- `e2e/jobCsvRecoveryMatrix.spec.js` consolidates lexical export recovery on one
  named actual PostgreSQL20000-Job fixture. Dev/build ×1366/760/320 ×100/200% root
  text verifies18823 retained Jobs/10000cap preflight, compatible optional-cap
  omission followed by real422, retained rejection through failed search, true
  zero,2003-row canonical Skill CSV despite later drafts, held actual successful
  delivery for60s client timeout, transient503/explicit retry, no overlap and
  new-search/route cancellation before a fresh successful export. Only declared
  response delivery/metadata is controlled. Parse every downloaded row and
  supplied count, quoted Unicode/newlines; compare actual independent public
  CSV plus literal saved facts. Keep44-table read parity, exact DB/output/port
  cleanup and failed pilot records. Virtual clock/delayed delivery do not measure
  server latency, stop server work, or establish ranked-provider/native-AT proof.
- `e2e/rankedCsvRecoveryMatrix.spec.js` adds nonempty Meaning/Combined to one
  actual20000-Job fixture. A configured loopback retrieval URL calls real public
  gateway and internal HTTP handlers with separate request Sessions. Only the
  query encoder is controlled; production pgvector/reranker/export execute.
  Of2500 vectors,2400 carry current Description contract (2258 retained/142
  deleted),100 are legacy and17500 Jobs have no vectors. Assert1000 ranked rows,
  semantic1000/hybrid2000 candidates, complete ten100-row HTTP pages and exact
  saved identities/order in every whole-set CSV. Native page2 retains later
  Keyword/text drafts while export keeps applied mode. Future-date intersection
  yields real zero/header-only CSV; failed delivery preserves prior ranked set
  and exact explicit retry. Actual CSV delivery gates cover client timeout,
  no-overlap, transient503/retry, new-results/route cancellation and fresh export
  after mode-preserving reload. Use the tracked route owner, release/drain gates
  before removal, preserve44-table digests and exact owned resource cleanup.
  Parse actual downloaded bytes/count/filename and literal saved Unicode/quoted/
  multiline Company/AI facts plus independently derived legacyIDs/URLs/Skills.
  This verifies mechanics and recovery at dev/build1366/760/320 with100/200%
  root text, not configured model relevance, OS download persistence, actual AT,
  native zoom, server cancellation or production performance. Oversized lexical
  preflight/authoritative422 remains the separate consolidated matrix above;
  nonempty ranked1000-result bounds cannot legitimately exceed the CSV10000cap.
- Deferred page reads: timeout releases loading; StrictMode/new query discards
  late data; cleanup aborts the actual signal passed to fetch.
- Deferred polling: advance multiple cancellation ticks and assert one pending
  read per stream; settle it and assert a subsequent tick starts a new read.
- Companies tests cover deferred retry items, same-ID refresh, late old item
  completion, actionable rejected POST and explicit recovery. The existing
  Company database/API browser canary verifies saved-output preservation and
  actual replacement without external provider calls; see the backend Company
  enrichment-run contract for that isolated flow.
- Browser: desktop/narrow navigation, detail close, timeout/retry, and query races.
  Isolated fixtures must intercept all `/api/` requests and use no live writes.
- Live canary relays reuse `e2e/liveCanaryRoutes.js`: `route.fetch` the actual
  owned API response with `maxRetries: 0`, then `route.fulfill({ response })` at
  the original browser URL. Preserve method, body, headers, status and bytes.
  Match absolute HTTP `/api/` paths so Vite's `/src/api/client.js` is not relayed.
  Avoid cross-URL `route.continue` for these flows: the locally verified Chromium
  adapter returned an empty POST body to tracing, whose response-body fallback
  issued `Network.loadNetworkResource` and an extra GET to the export endpoint.
  A page request listener cannot observe that tracing-side GET. Do not add a
  product GET export alias to silence a test observer's request.
- A route callback that awaits real API/body or a delivery gate may outlive the
  native browser request after cancellation. For navigation use the test-only
  tracked route fixture in `e2e/routeLifecycle.js`: register callbacks through
  `routes.route`, release gates in finally, and let the owner drain callbacks
  before removing interception. `unrouteAll(wait)` alone was insufficient in the
  installed runtime: client empty-list updates let server removeHandler continue
  another active route before its fulfillment. The two-real-response regression
  catches that exact teardown race. Keep errors visible and product caller abort
  unchanged; networkidle and arbitrary delays do not prove callback completion.
- `csvDownloadOwnership.spec.js` uses the guarded actual evidence API at
  `VITE_PROXY_TARGET`, real CSV downloads at1366/760, API-side method counters,
  exact read-only row snapshots and actual Manual POST/body/idempotency receipts.
  It owns tracing with `test.use({ trace: 'off' })` plus explicit context
  start/stop; flush tracing before checking counters. This enables a regression
  that fails with the original relay even though the page reports only one POST.
  Keep existing full-flow runner trace retention at `retain-on-failure`; a forced
  `trace: 'on'` experiment hung during archive teardown locally despite completed
  body assertions. That interrupted experiment is not a passing test result.
- Crawl component tests cover shrinking totals, empty totals, audit view/history
  preservation, and late-response races. `e2e/scheduler/crawlWorkflow.spec.js`
  verifies desktop/narrow correction, reload, filters, and retained audit events.

## 7. Wrong vs Correct

```javascript
// Wrong: unbounded JSON read without lifecycle ownership.
const payload = await fetch(url).then(response => response.json());

// Correct: bound the read and retain ownership of cancellation.
const payload = await apiFetchJson(url, { signal: controller.signal });
if (!controller.signal.aborted && currentController === controller) {
  commit(payload);
}
```
