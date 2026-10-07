# Page Loading and Request Lifecycle

## 1. Scope / Trigger

Apply when changing JSON page reads, polling, retries, route changes, or modal
loads. Dashboard, Job Browser, Job Details, AI Enrichment, Companies, Manual Job
lookups, Settings, Scheduler, and Crawl Tasks use the shared request client.

## 2. Signatures

```javascript
apiFetchJson(url, { signal, timeoutMs = 15000, ...fetchOptions })
```

Manual Job lookup reads `GET /api/jobs/filters?include_source_classifications=false`.
The optional boolean defaults to `true`; omitting it preserves the full filter
response. `false` returns an empty `source_classifications` list without reading
Source path rows, while retaining the same observed Employment Types, locations,
regions, and hierarchy. Invalid boolean values return `422`.

AI console overview/monitor and capabilities use 8000 ms; Related Jobs uses
10000 ms. A finite positive timeout creates a deadline. `timeoutMs: null`
disables that deadline while preserving caller cancellation.

## 3. Contracts

- Deadlines cover fetch and JSON body consumption. Body-read `AbortError` must
  propagate; it cannot become a successful `null` response.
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
- Keep mutation retry/idempotency semantics separate from page reads. Changing a
  read transport does not authorize automatic retries of commands.

## 4. Validation & Error Matrix

| Condition | Required behavior |
|---|---|
| Network or JSON body hangs | Deadline aborts; show error and finish loading |
| Caller leaves page or closes modal | Abort; ignore late state changes |
| React StrictMode starts a replacement read | Old response cannot overwrite new data |
| Companies query changes during a slow search | Search stays usable; previous query cannot replace current results |
| Poll period expires before response | Keep one request in that stream |
| Board mutation succeeds during a poll | Refresh again once after the poll settles |
| Same run poll is requested twice | Share the current flight |
| New run replaces old run | Abort old run; preserve new run state |

## 5. Good / Base / Bad Cases

- Good: Skills remain visible while overview times out; Retry overview recovers.
- Base: slow cancelling Crawl list/detail each have one request, then continue
  polling after settlement.
- Bad: `Promise.race` displays timeout while the fetch keeps running.
- Bad: version checks ignore old responses while fixed intervals accumulate work.

## 6. Tests Required

- Shared client: caller plus timeout signals, disabled internal timeout, body
  timeout, truthful timeout error, and no business error for caller cancellation.
- Deferred page reads: timeout releases loading; StrictMode/new query discards
  late data; cleanup aborts the actual signal passed to fetch.
- Deferred polling: advance multiple cancellation ticks and assert one pending
  read per stream; settle it and assert a subsequent tick starts a new read.
- Browser: desktop/narrow navigation, detail close, timeout/retry, and query races.
  Isolated fixtures must intercept all `/api/` requests and use no live writes.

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
