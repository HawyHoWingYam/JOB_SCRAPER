# Page Loading and Request Lifecycle

## 1. Scope / Trigger

Apply when changing JSON page reads, Blob downloads, polling, retries, route changes, or modal
loads. Dashboard, Job Browser, Job Details, AI Enrichment, Companies, Manual Job
lookups, Settings, Scheduler, and Crawl Tasks use the shared request client.

## 2. Signatures

```javascript
apiFetchJson(url, { signal, timeoutMs = 15000, ...fetchOptions })
apiFetchBlob(url, { signal, timeoutMs = 15000, ...fetchOptions })
apiFetchBlobResponse(url, { signal, timeoutMs = 15000, ...fetchOptions })
```

Manual Job lookup reads `GET /api/jobs/filters?include_source_classifications=false`.
The optional boolean defaults to `true`; omitting it preserves the full filter
response. `false` returns an empty `source_classifications` list without reading
Source path rows, while retaining the same observed Employment Types, locations,
regions, and hierarchy. Invalid boolean values return `422`.

AI console overview/monitor and capabilities use 8000 ms; Related Jobs uses
10000 ms. Job Browser CSV exports use 60000 ms. A finite positive timeout
creates a deadline. `timeoutMs: null`
disables that deadline while preserving caller cancellation.

## 3. Contracts

- Deadlines cover fetch and JSON/Blob body consumption. Body-read `AbortError` must
  propagate; it cannot become a successful `null` response.
- The private request loop owns deadlines, cancellation, monitoring and retry
  for both transports. Blob success consumes `response.blob()`; failed Blob
  requests still parse governed JSON error envelopes. Export POSTs do not opt
  into automatic retries.
- `apiFetchBlobResponse` uses that same loop and returns `{blob, headers}` after
  the body finishes; ordinary `apiFetchBlob` callers still receive only a Blob.
  Success count metadata never bypasses body deadline/cancellation ownership.
- Job Browser owns one export controller. Starting any result request or
  unmounting aborts and invalidates it synchronously. Only the current,
  non-aborted export may download or commit error/loading state. Draft changes
  and independent facet reads retain it.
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
- A Scheduler action during a Board read queues one refresh after that read
  settles. A new Source/unmount aborts the current read and discards its queue.
- Company run polling shares one flight for a run ID. Switching run IDs aborts
  the old flight; its late response/finally cannot overwrite or clear the new one.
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
- Blob client: success, structured error metadata, POST single attempt, header/
  Blob/error-body deadline, and silent caller cancellation.
- Job Browser export: timeout/retry, success/failure of applying scope,
  unmount cancellation, superseded response, and preserved newer export flight.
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
